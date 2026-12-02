/**
 * Server-side plan activation.
 *
 * Replaces the browser-side activation that used to live in
 * src/pages/SuccessPage.js (paid plans) and src/pages/Pricing.js
 * (activateGiftPlan). Everything here runs with the Admin SDK, so it is not
 * subject to firestore.rules; once this is live the rules can be switched to
 * phase 2 (allowClientSideActivation() == false).
 *
 * Trust model
 * -----------
 * customers/{uid}/payments/{paymentId} is written only by the Stripe webhook
 * (functions/stripe.js, which replaced the firestore-stripe-payments
 * extension; clients have read-only access), so the uid in the path,
 * `status`, `amount_received`, `currency` and `created` are Stripe's.
 *
 * Checkouts are created server-side by createCheckout: it prices the plan from
 * admin-controlled data (products/{id}/prices, coupons, the customer's own
 * server-written purchases), creates the Stripe Checkout, writes the
 * checkout_sessions doc with its url, and saves that price as a quote in
 * checkoutQuotes/{checkoutSessionId} (no client access). activatePayment then
 * checks the payment against the quote, so a price raise, coupon change or plan
 * deactivation while the customer is on the Checkout page doesn't matter.
 *
 * Payments without a quote (checkouts the browser created itself, before
 * createCheckout existed) are re-priced from today's data instead. Their
 * metadata was written by the customer, so plan / coupon codes in it are only
 * claims, and the payment is activated only if Stripe actually received at
 * least that amount in CAD.
 */

const CURRENCY = "cad";
// Pricing.js rounds the charge to cents; allow one cent of slack.
const AMOUNT_TOLERANCE_CENTS = 1;
const MAX_METADATA_ID_LENGTH = 200;
// Stripe's minimum charge in CAD.
const MIN_CHARGE_CENTS = 50;
const DEFAULT_SITE_URL = "https://guestpov.ca";

/** An expected, non-retryable activation failure. */
class ActivationError extends Error {
  /**
   * @param {string} code machine-readable reason
   * @param {string} message human-readable detail
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * @param {*} value
 * @return {string} trimmed string, or "" when not a usable string
 */
function cleanString(value) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, MAX_METADATA_ID_LENGTH);
}

/**
 * A string usable as a Firestore document id, or "".
 * @param {*} value
 * @return {string}
 */
function cleanDocId(value) {
  const id = cleanString(value);
  if (!id || id.includes("/") || id === "." || id === "..") return "";
  if (/^__.*__$/.test(id)) return "";
  return id;
}

/**
 * @param {*} ts Firestore Timestamp, Date or null
 * @return {number|null} epoch millis
 */
function toMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (ts instanceof Date) return ts.getTime();
  return null;
}

/**
 * Same price Pricing.js shows: the plan's first price document.
 * @param {FirebaseFirestore.Transaction} tx
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} planId
 * @return {Promise<{planName: string, unitAmount: number}>}
 */
async function loadPlan(tx, db, planId) {
  const productRef = db.collection("products").doc(planId);
  const [productSnap, pricesSnap] = await Promise.all([
    tx.get(productRef),
    tx.get(productRef.collection("prices")),
  ]);
  if (!productSnap.exists || productSnap.get("active") !== true) {
    throw new ActivationError("unknown-plan", `No active product ${planId}`);
  }
  const firstPrice = pricesSnap.docs[0];
  const unitAmount = firstPrice ? Number(firstPrice.get("unit_amount")) : NaN;
  if (!Number.isFinite(unitAmount) || unitAmount < 0) {
    throw new ActivationError("no-price", `Product ${planId} has no price`);
  }
  return {planName: productSnap.get("name") || planId, unitAmount};
}

/**
 * @param {FirebaseFirestore.Transaction} tx
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} code
 * @return {Promise<FirebaseFirestore.QueryDocumentSnapshot|null>}
 */
async function findCoupon(tx, db, code) {
  if (!code) return null;
  const snap = await tx.get(
    db.collection("coupons").where("code", "==", code).limit(1),
  );
  return snap.empty ? null : snap.docs[0];
}

/**
 * @param {FirebaseFirestore.Transaction} tx
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} code
 * @return {Promise<FirebaseFirestore.QueryDocumentSnapshot|null>}
 */
async function findActiveAffiliate(tx, db, code) {
  if (!code) return null;
  const snap = await tx.get(
    db
      .collection("affiliates")
      .where("code", "==", code.toUpperCase())
      .where("active", "==", true)
      .limit(1),
  );
  return snap.empty ? null : snap.docs[0];
}

/**
 * @param {FirebaseFirestore.QueryDocumentSnapshot} affiliateDoc
 * @param {number} saleAmount dollars
 * @param {string} note
 * @param {Date} createdAt
 * @return {object} affiliateSales document
 */
function affiliateSale(affiliateDoc, saleAmount, note, createdAt) {
  const affiliate = affiliateDoc.data();
  const commissionRate = Number(affiliate.commissionRate) || 0;
  return {
    affiliateId: affiliateDoc.id,
    affiliateCode: affiliate.code,
    affiliateName: affiliate.name || "",
    saleAmount,
    commissionRate,
    commissionAmount: Math.round(saleAmount * commissionRate) / 100,
    note,
    status: "unpaid",
    payoutId: null,
    createdAt,
  };
}

/**
 * Why a coupon gives no percentage discount at `asOfMs`, or null if it does.
 * @param {FirebaseFirestore.QueryDocumentSnapshot|null} couponDoc
 * @param {number} asOfMs
 * @return {string|null}
 */
function couponProblem(couponDoc, asOfMs) {
  if (!couponDoc) return "Invalid coupon";
  const coupon = couponDoc.data();
  if (coupon.active !== true) return "Coupon disabled";
  if (coupon.type !== "percentage") {
    return "This coupon can't be used at checkout";
  }
  const expires = toMillis(coupon.expiresAt);
  if (expires !== null && expires <= asOfMs) return "Coupon expired";
  const value = Number(coupon.value);
  if (!Number.isFinite(value) || value <= 0 || value > 100) {
    return "Invalid coupon";
  }
  return null;
}

/**
 * The customer discount an affiliate's referral code gives (affiliates/{id}
 * .customerDiscount, a percentage set in the admin panel), or 0.
 * @param {FirebaseFirestore.QueryDocumentSnapshot|null} affiliateDoc
 * @return {number}
 */
function referralDiscountPercent(affiliateDoc) {
  if (!affiliateDoc) return 0;
  const value = Number(affiliateDoc.get("customerDiscount"));
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : 0;
}

/**
 * The amount to charge for `planId`, the way Pricing.js shows it: the plan's
 * first price, minus the bigger of a valid percentage coupon and the referral
 * code's customer discount (they don't stack), minus the customer's latest
 * purchase price as upgrade credit.
 *
 * @param {FirebaseFirestore.Transaction} tx
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {object} opts {planId, couponCode, affiliateCode, asOf: Date}
 * @return {Promise<object>} pricing details (see return statement)
 */
async function priceCheckout(tx, db, uid, opts) {
  const plan = await loadPlan(tx, db, opts.planId);
  const couponDoc = await findCoupon(tx, db, opts.couponCode);
  const affiliateDoc = await findActiveAffiliate(tx, db, opts.affiliateCode);
  const latestPurchase = await tx.get(
    db
      .collection("customers")
      .doc(uid)
      .collection("purchases")
      .orderBy("purchasedAt", "desc")
      .limit(1),
  );

  const problem = opts.couponCode ?
    couponProblem(couponDoc, opts.asOf.getTime()) :
    null;
  const couponPercent =
    opts.couponCode && !problem ? Number(couponDoc.get("value")) : 0;
  const referralPercent = referralDiscountPercent(affiliateDoc);
  // The bigger discount wins; a coupon wins a tie (so its use is counted).
  const useCoupon = couponPercent > 0 && couponPercent >= referralPercent;
  const discountPercent = useCoupon ? couponPercent : referralPercent;
  const discountSource = discountPercent > 0 ?
    (useCoupon ? "coupon" : "referral") :
    null;
  const originalPrice = plan.unitAmount / 100;
  const discountedPrice =
    originalPrice - (originalPrice * discountPercent) / 100;
  const previous = latestPurchase.empty ? null : latestPurchase.docs[0];
  const currentPlanPrice = previous ?
    parseFloat(previous.get("price") || 0) || 0 :
    0;
  const amountCents = Math.round(
    Number(Math.max(0, discountedPrice - currentPlanPrice).toFixed(2)) * 100,
  );
  return {
    planName: plan.planName,
    unitAmount: plan.unitAmount,
    couponDoc: useCoupon ? couponDoc : null,
    couponProblem: problem,
    discountPercent,
    discountSource,
    referralPercent: discountSource === "referral" ? referralPercent : 0,
    discountedPrice,
    previousPlanId: previous ? previous.get("planId") || null : null,
    currentPlanPrice,
    amountCents,
  };
}

/**
 * Create a Stripe checkout for the signed-in customer at a server-computed
 * price, and save that price as a quote the payment is later checked against.
 *
 * The quote is saved first; then `startCheckout` creates the Stripe Checkout
 * Session (functions/stripe.js), and only then is
 * customers/{uid}/checkout_sessions/{id} written, already carrying the Stripe
 * `url` that Pricing.js redirects to. (This used to be done by the Stripe
 * extension's trigger on that doc.)
 *
 * @param {FirebaseFirestore.Firestore} db Admin SDK Firestore
 * @param {string} uid caller uid (from the callable's auth context)
 * @param {object} data {planId, couponCode, affiliateCode}
 * @param {Date=} now defaults to the current time
 * @param {string=} siteUrl origin for the success / cancel URLs
 * @param {function(object): Promise<{id: string, url: string}>} startCheckout
 *     creates the Stripe Checkout Session for {uid, sessionId, session}
 * @return {Promise<object>} {sessionId, url, amount, planName}
 */
async function createCheckout(db, uid, data, now, siteUrl, startCheckout) {
  now = now || new Date();
  siteUrl = siteUrl || DEFAULT_SITE_URL;
  if (typeof startCheckout !== "function") {
    throw new Error("createCheckout needs a startCheckout function");
  }
  const planId = cleanDocId(data && data.planId);
  const couponCode = cleanString(data && data.couponCode).toUpperCase();
  const affiliateCode = cleanString(data && data.affiliateCode).toUpperCase();
  if (!planId) throw new ActivationError("invalid-argument", "Missing plan");

  const sessionRef = db
    .collection("customers")
    .doc(uid)
    .collection("checkout_sessions")
    .doc();
  const sessionId = sessionRef.id;
  const quoteRef = db.collection("checkoutQuotes").doc(sessionId);

  const quoted = await db.runTransaction(async (tx) => {
    const price = await priceCheckout(tx, db, uid, {
      planId,
      couponCode,
      affiliateCode,
      asOf: now,
    }).catch((err) => {
      if (err instanceof ActivationError) {
        throw new ActivationError("not-found", "This plan is not available");
      }
      throw err;
    });

    if (price.couponProblem) {
      throw new ActivationError("failed-precondition", price.couponProblem);
    }
    if (price.previousPlanId === planId) {
      throw new ActivationError(
        "failed-precondition",
        "You are already subscribed to this plan.",
      );
    }
    const downgrade = price.discountedPrice < price.currentPlanPrice;
    if (price.previousPlanId && downgrade) {
      throw new ActivationError(
        "failed-precondition",
        "Downgrades are not supported.",
      );
    }
    if (price.amountCents < MIN_CHARGE_CENTS) {
      throw new ActivationError(
        "failed-precondition",
        "This amount is too small to charge. Please contact support.",
      );
    }

    const upgrade = Boolean(price.previousPlanId);
    const couponId = price.couponDoc ? price.couponDoc.id : null;
    const appliedCode = price.couponDoc ? price.couponDoc.get("code") : "";

    tx.set(quoteRef, {
      uid,
      checkoutSessionId: sessionId,
      planId,
      planName: price.planName,
      unitAmount: price.unitAmount,
      discountPercent: price.discountPercent,
      discountSource: price.discountSource,
      referralDiscountPercent: price.referralPercent,
      couponId,
      couponCode: appliedCode || null,
      upgradeCreditCents: Math.round(price.currentPlanPrice * 100),
      previousPlanId: price.previousPlanId,
      amountCents: price.amountCents,
      currency: CURRENCY,
      affiliateCode: affiliateCode || null,
      createdAt: now,
      paymentId: null,
    });

    const session = {
      sessionId,
      mode: "payment",
      automatic_tax: {enabled: true},
      success_url: `${siteUrl}/success?session_id=${sessionId}`,
      cancel_url: `${siteUrl}/cancel`,
      createdAt: now,
      line_items: [
        {
          price_data: {
            currency: CURRENCY,
            product_data: {
              name: upgrade ?
                `Upgrade to ${price.planName}` :
                `${price.planName}`,
            },
            unit_amount: price.amountCents,
          },
          quantity: 1,
        },
      ],
      // Copied by Stripe onto the payment. Informational: activatePayment
      // uses only checkoutSessionId, to find the quote.
      metadata: {
        checkoutSessionId: sessionId,
        userId: uid,
        planId,
        planName: price.planName,
        chargedAmount: (price.amountCents / 100).toFixed(2),
        couponCode: appliedCode,
        affiliateCode,
        referralDiscount: price.referralPercent ?
          String(price.referralPercent) :
          "",
        upgrade: upgrade ? "true" : "false",
        oldPlanId: price.previousPlanId || "",
      },
    };

    return {
      session,
      amount: price.amountCents / 100,
      planName: price.planName,
    };
  });

  let stripeSession;
  try {
    stripeSession = await startCheckout({
      uid,
      sessionId,
      session: quoted.session,
    });
  } catch (err) {
    // No Checkout exists, so the quote can never be paid; don't keep it.
    await quoteRef.delete().catch(() => {});
    throw err;
  }

  // Same fields the extension added: client, the Stripe session id (cs_…)
  // in `sessionId`, url and created. The doc id stays our own session id
  // (the one in success_url and metadata.checkoutSessionId).
  await sessionRef.set({
    ...quoted.session,
    client: "web",
    sessionId: stripeSession.id,
    url: stripeSession.url,
    created: now,
  });

  return {
    sessionId,
    url: stripeSession.url,
    amount: quoted.amount,
    planName: quoted.planName,
  };
}

/**
 * Whether a write to customers/{uid}/payments/{id} is the payment becoming
 * succeeded. Later writes to an already-succeeded payment (the extension
 * re-syncs it on refunds and other Stripe events) must not activate it again:
 * payments made before this function existed were activated by the browser
 * and have no paymentActivations record to dedupe against.
 *
 * @param {object|null} before payment data before the write
 * @param {object|null} after payment data after the write
 * @return {boolean}
 */
function becameSucceeded(before, after) {
  if (!after || after.status !== "succeeded") return false;
  return !before || before.status !== "succeeded";
}

/**
 * Activate the plan paid for by a succeeded Stripe payment. Idempotent: the
 * outcome is recorded in paymentActivations/{paymentId} inside the same
 * transaction, and a payment that already has a record is skipped.
 *
 * @param {FirebaseFirestore.Firestore} db Admin SDK Firestore
 * @param {object} admin firebase-admin namespace (for FieldValue/Timestamp)
 * @param {string} uid customer uid, from the payment document path
 * @param {string} paymentId payment document id (Stripe PaymentIntent id)
 * @param {object} payment payment document data
 * @param {Date=} now defaults to the current time
 * @return {Promise<object>} {status, reason}
 */
async function activatePayment(db, admin, uid, paymentId, payment, now) {
  now = now || new Date();
  if (!payment || payment.status !== "succeeded") {
    return {status: "ignored", reason: "not-succeeded"};
  }

  const metadata = payment.metadata || {};
  const checkoutSessionId = cleanDocId(metadata.checkoutSessionId);

  const activationRef = db.collection("paymentActivations").doc(paymentId);
  const userRef = db.collection("users").doc(uid);
  const customerRef = db.collection("customers").doc(uid);
  const purchaseRef = customerRef.collection("purchases").doc(paymentId);
  const saleRef = db.collection("affiliateSales").doc(`sale_${paymentId}`);
  const sessionRef = checkoutSessionId ?
    customerRef.collection("checkout_sessions").doc(checkoutSessionId) :
    null;
  const quoteRef = checkoutSessionId ?
    db.collection("checkoutQuotes").doc(checkoutSessionId) :
    null;

  const amountReceived = Number(
    payment.amount_received != null ? payment.amount_received : payment.amount,
  );
  const currency = cleanString(payment.currency).toLowerCase();
  // Stripe's own creation time for the payment (seconds).
  const paidAt = Number(payment.created) > 0 ?
    new Date(Number(payment.created) * 1000) :
    now;

  return db.runTransaction(async (tx) => {
    // ── reads ───────────────────────────────────────────────
    const activationSnap = await tx.get(activationRef);
    if (activationSnap.exists) {
      return {status: "duplicate", reason: activationSnap.get("status")};
    }
    const quoteSnap = quoteRef ? await tx.get(quoteRef) : null;
    const quote = quoteSnap && quoteSnap.exists ? quoteSnap.data() : null;

    // What is being activated. From the quote when there is one, otherwise
    // from the (customer-written) metadata of a browser-created checkout.
    const order = quote ?
      {
        source: "quote",
        planId: cleanDocId(quote.planId),
        couponCode: quote.couponCode || "",
        affiliateCode: cleanString(quote.affiliateCode),
      } :
      {
        source: "repriced",
        planId: cleanDocId(metadata.planId),
        couponCode: cleanString(metadata.couponCode).toUpperCase(),
        affiliateCode: cleanString(metadata.affiliateCode),
      };

    const record = (status, extra) => {
      tx.set(activationRef, {
        uid,
        paymentId,
        status,
        source: order.source,
        planId: order.planId || null,
        couponCode: order.couponCode || null,
        affiliateCode: order.affiliateCode || null,
        checkoutSessionId: checkoutSessionId || null,
        amountReceived: Number.isFinite(amountReceived) ? amountReceived : null,
        currency: currency || null,
        processedAt: now,
        ...extra,
      });
    };

    try {
      if (quote && quote.uid !== uid) {
        throw new ActivationError("quote-mismatch", "Quote is for another uid");
      }
      if (quote && quote.paymentId && quote.paymentId !== paymentId) {
        throw new ActivationError(
          "quote-used",
          `Quote already used by ${quote.paymentId}`,
        );
      }
      if (!order.planId) {
        throw new ActivationError("no-plan", "Payment has no planId");
      }
      if (currency !== CURRENCY) {
        throw new ActivationError(
          "wrong-currency",
          `Expected ${CURRENCY}, got ${currency || "none"}`,
        );
      }
      if (!Number.isFinite(amountReceived) || amountReceived < 0) {
        throw new ActivationError("no-amount", "Payment has no amount");
      }

      // `expected` = {planName, amountCents, couponRef, previousPlanId}
      let expected;
      if (quote) {
        // Honour the quoted price even if the plan, its price or the coupon
        // changed since the checkout was created.
        const couponSnap = quote.couponId ?
          await tx.get(db.collection("coupons").doc(quote.couponId)) :
          null;
        expected = {
          planName: quote.planName || order.planId,
          amountCents: Number(quote.amountCents),
          couponRef: couponSnap && couponSnap.exists ? couponSnap.ref : null,
          appliedCode: quote.couponCode || null,
          previousPlanId: quote.previousPlanId || null,
        };
        if (!Number.isFinite(expected.amountCents)) {
          throw new ActivationError("bad-quote", "Quote has no amount");
        }
      } else {
        // A percentage coupon only counts if it was valid when Stripe created
        // the payment.
        const price = await priceCheckout(tx, db, uid, {
          planId: order.planId,
          couponCode: order.couponCode,
          affiliateCode: order.affiliateCode,
          asOf: paidAt,
        });
        expected = {
          planName: price.planName,
          amountCents: price.amountCents,
          couponRef: price.couponDoc ? price.couponDoc.ref : null,
          appliedCode: price.couponDoc ? price.couponDoc.get("code") : null,
          previousPlanId: price.previousPlanId,
        };
      }
      const affiliateDoc = await findActiveAffiliate(
        tx,
        db,
        order.affiliateCode,
      );
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      if (amountReceived + AMOUNT_TOLERANCE_CENTS < expected.amountCents) {
        throw new ActivationError(
          "underpaid",
          `Received ${amountReceived} ${currency}, ` +
            `expected ${expected.amountCents}`,
        );
      }

      // ── writes ──────────────────────────────────────────────
      // `price` keeps its old meaning (pre-tax amount charged, in dollars):
      // the admin dashboard sums it as revenue and Pricing.js uses it as the
      // upgrade credit. amount_received may also include tax, so it is stored
      // separately as amountPaid.
      const price = expected.amountCents / 100;
      const subscriptionEndDate = new Date(now);
      subscriptionEndDate.setFullYear(subscriptionEndDate.getFullYear() + 1);

      tx.set(
        userRef,
        {
          planId: order.planId,
          planName: expected.planName,
          price,
          subscribedOn: now,
          subscriptionEndDate,
          subscriptionStatus: "active",
        },
        {merge: true},
      );

      tx.set(purchaseRef, {
        planId: order.planId,
        planName: expected.planName,
        price,
        amountPaid: amountReceived / 100,
        currency,
        purchasedAt: now,
        subscriptionEndDate,
        previousPlanId: expected.previousPlanId,
        status: "active",
        couponCode: expected.appliedCode,
        paymentId,
        checkoutSessionId: checkoutSessionId || null,
      });

      if (expected.couponRef) {
        tx.update(expected.couponRef, {
          usedCount: admin.firestore.FieldValue.increment(1),
        });
      }

      if (affiliateDoc) {
        tx.set(
          saleRef,
          affiliateSale(affiliateDoc, price, expected.planName, now),
        );
      }

      if (sessionSnap && sessionSnap.exists) {
        tx.update(sessionRef, {
          processed: true,
          processedAt: now,
          paymentId,
        });
      }

      if (quote) {
        tx.update(quoteRef, {paymentId, usedAt: now});
      }

      record("activated", {
        expectedAmount: expected.amountCents,
        price,
        purchaseId: paymentId,
      });
      return {status: "activated", source: order.source};
    } catch (err) {
      if (!(err instanceof ActivationError)) throw err; // retried
      record("rejected", {reason: err.code, detail: err.message});
      return {status: "rejected", reason: err.code, source: order.source};
    }
  });
}

/**
 * Redeem a 100% "free_plan" gift coupon for the signed-in user.
 *
 * @param {FirebaseFirestore.Firestore} db Admin SDK Firestore
 * @param {object} admin firebase-admin namespace
 * @param {string} uid caller uid (from the callable's auth context)
 * @param {object} data {code, planId, affiliateCode}
 * @param {Date=} now defaults to the current time
 * @return {Promise<{planId: string, planName: string}>}
 */
async function redeemGiftCoupon(db, admin, uid, data, now) {
  now = now || new Date();
  const code = cleanString(data && data.code).toUpperCase();
  const planId = cleanDocId(data && data.planId);
  const affiliateCode = cleanString(data && data.affiliateCode);
  if (!code) throw new ActivationError("invalid-argument", "Missing coupon");
  if (!planId) throw new ActivationError("invalid-argument", "Missing plan");

  return db.runTransaction(async (tx) => {
    const couponDoc = await findCoupon(tx, db, code);
    if (!couponDoc) {
      throw new ActivationError("not-found", "Invalid coupon");
    }
    const coupon = couponDoc.data();
    if (coupon.active !== true) {
      throw new ActivationError("failed-precondition", "Coupon disabled");
    }
    if (coupon.type !== "free_plan") {
      throw new ActivationError(
        "failed-precondition",
        "This coupon is not a gift package",
      );
    }
    const expires = toMillis(coupon.expiresAt);
    if (expires !== null && expires <= now.getTime()) {
      throw new ActivationError("failed-precondition", "Coupon expired");
    }

    const plan = await loadPlan(tx, db, planId).catch((err) => {
      if (err instanceof ActivationError) {
        throw new ActivationError("not-found", "Unknown plan");
      }
      throw err;
    });

    // One redemption of a given gift coupon per customer.
    const purchaseRef = db
      .collection("customers")
      .doc(uid)
      .collection("purchases")
      .doc(`gift_${couponDoc.id}`);
    const existing = await tx.get(purchaseRef);
    if (existing.exists) {
      throw new ActivationError(
        "already-exists",
        "You have already redeemed this coupon",
      );
    }
    const affiliateDoc = await findActiveAffiliate(tx, db, affiliateCode);

    tx.set(
      db.collection("users").doc(uid),
      {
        planId,
        planName: plan.planName,
        price: 0,
        subscribedOn: now,
        subscriptionStatus: "active",
        gift: true,
      },
      {merge: true},
    );
    tx.set(purchaseRef, {
      planId,
      planName: plan.planName,
      price: 0,
      purchasedAt: now,
      status: "gift",
      gift: true,
      couponCode: coupon.code,
    });
    tx.update(couponDoc.ref, {
      usedCount: admin.firestore.FieldValue.increment(1),
    });
    if (affiliateDoc) {
      tx.set(
        db.collection("affiliateSales").doc(`sale_gift_${uid}_${couponDoc.id}`),
        affiliateSale(affiliateDoc, 0, `${plan.planName} (gift coupon)`, now),
      );
    }
    return {planId, planName: plan.planName};
  });
}

module.exports = {
  ActivationError,
  activatePayment,
  createCheckout,
  becameSucceeded,
  redeemGiftCoupon,
};
