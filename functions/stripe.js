/**
 * Our own Stripe integration. Replaces the firestore-stripe-payments Firebase
 * extension (invertase@0.3.12), which is stuck on the decommissioned nodejs20
 * runtime and can no longer be reconfigured or updated.
 *
 * It writes the same Firestore documents, in the same shapes, as the
 * extension did, so activatePlanOnPayment, the website (Pricing.js,
 * PlanContext.js, SuccessPage.js) and the admin panel keep working unchanged:
 *
 * - customers/{uid}                       {email, stripeId, stripeLink, phone?}
 * - customers/{uid}/payments/{pi}         the PaymentIntent (+ prices, items)
 * - products/{productId}                  product fields + stripe_metadata_*
 * - products/{productId}/prices/{priceId} price fields + stripe_metadata_*
 *
 * Only what GuestPov uses is ported: one-time Checkout (mode "payment"),
 * payment records and catalog sync. Not ported: subscriptions, invoices,
 * tax-rate sync, the customer portal, mobile checkout, Eventarc events,
 * stripeRole claims, creating a Stripe customer for every new Auth user
 * (customers are now created at checkout, so anonymous guests no longer get
 * one) and deleting Stripe customers when users are deleted.
 *
 * Differences on purpose:
 * - A failed event answers 500, so Stripe retries it (the extension answered
 *   200 and the event was lost).
 * - Products, prices and payments are re-read from Stripe before writing, so a
 *   late or out-of-order delivery can't overwrite newer data.
 */

// The API version the extension pinned. Keeping it keeps the stored
// PaymentIntent / product / price shapes identical.
const STRIPE_API_VERSION = "2022-11-15";

const PRODUCT_EVENTS = new Set(["product.created", "product.updated"]);
const PRICE_EVENTS = new Set(["price.created", "price.updated"]);
const CHECKOUT_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
]);
const PAYMENT_INTENT_EVENTS = new Set([
  "payment_intent.processing",
  "payment_intent.succeeded",
  "payment_intent.canceled",
  "payment_intent.payment_failed",
]);

/**
 * @param {string} secretKey
 * @return {object}
 */
function createStripeClient(secretKey) {
  const Stripe = require("stripe");
  return new Stripe(secretKey, {
    apiVersion: STRIPE_API_VERSION,
    appInfo: {name: "GuestPov functions"},
  });
}

/**
 * Firestore can't store `undefined`; Stripe objects are plain JSON anyway.
 * @param {object} value
 * @return {object}
 */
function plain(value) {
  const copy = JSON.parse(JSON.stringify(value));
  if (copy && typeof copy === "object") delete copy.lastResponse;
  return copy;
}

/**
 * `stripe_metadata_<key>` fields, as the extension flattened them.
 * @param {object} metadata
 * @return {object}
 */
function prefixMetadata(metadata) {
  const out = {};
  for (const [key, value] of Object.entries(metadata || {})) {
    out[`stripe_metadata_${key}`] = value;
  }
  return out;
}

/**
 * @param {object} product Stripe Product
 * @return {object} products/{id} document
 */
function productRecord(product) {
  const metadata = product.metadata || {};
  // eslint-disable-next-line no-unused-vars
  const {firebaseRole, ...rawMetadata} = metadata;
  return {
    active: product.active,
    name: product.name,
    description: product.description == null ? null : product.description,
    role: firebaseRole == null ? null : firebaseRole,
    images: product.images || [],
    metadata,
    tax_code: product.tax_code == null ? null : product.tax_code,
    ...prefixMetadata(rawMetadata),
  };
}

/**
 * @param {*} value
 * @return {*} value, or null when undefined
 */
const orNull = (value) => (value === undefined ? null : value);

/**
 * @param {object} price Stripe Price
 * @return {object} products/{productId}/prices/{id} document
 */
function priceRecord(price) {
  const recurring = price.recurring || null;
  return {
    active: price.active,
    billing_scheme: orNull(price.billing_scheme),
    tiers_mode: orNull(price.tiers_mode),
    tiers: orNull(price.tiers),
    currency: price.currency,
    description: orNull(price.nickname),
    type: orNull(price.type),
    unit_amount: orNull(price.unit_amount),
    recurring,
    interval: recurring ? orNull(recurring.interval) : null,
    interval_count: recurring ? orNull(recurring.interval_count) : null,
    trial_period_days: recurring ? orNull(recurring.trial_period_days) : null,
    transform_quantity: orNull(price.transform_quantity),
    tax_behavior: orNull(price.tax_behavior),
    metadata: price.metadata || {},
    product: idOf(price.product),
    ...prefixMetadata(price.metadata),
  };
}

/**
 * @param {string|object|null} value a Stripe id or an expanded object
 * @return {string|null}
 */
function idOf(value) {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * @param {object} customer Stripe Customer
 * @return {string}
 */
function customerLink(customer) {
  const mode = customer.livemode ? "" : "/test";
  return `https://dashboard.stripe.com${mode}/customers/${customer.id}`;
}

/**
 * @param {Error} err
 * @return {boolean} whether Stripe said the object doesn't exist
 */
function isMissing(err) {
  return Boolean(err) && (err.code === "resource_missing" ||
    err.statusCode === 404);
}

/**
 * The customer's Stripe customer id, creating the Stripe customer (and
 * customers/{uid}) the first time, like the extension did.
 *
 * @param {object} deps {db, stripe, auth}
 * @param {string} uid
 * @return {Promise<string>} Stripe customer id
 */
async function getOrCreateCustomer({db, stripe, auth}, uid) {
  const ref = db.collection("customers").doc(uid);
  const snap = await ref.get();
  const existing = snap.exists ? snap.get("stripeId") : null;
  if (existing) return existing;

  const user = await auth.getUser(uid);
  const params = {metadata: {firebaseUID: uid}};
  if (user.email) params.email = user.email;
  if (user.phoneNumber) params.phone = user.phoneNumber;
  // One customer per uid even if two checkouts start at once.
  const customer = await stripe.customers.create(params, {
    idempotencyKey: `customer-${uid}`,
  });

  const record = {
    email: customer.email || null,
    stripeId: customer.id,
    stripeLink: customerLink(customer),
  };
  if (user.phoneNumber) record.phone = user.phoneNumber;
  await ref.set(record, {merge: true});
  return customer.id;
}

/**
 * The Stripe Checkout parameters the extension used for our session docs
 * (mode "payment", automatic tax). Keep them: billing address collection and
 * customer_update decide which address automatic tax uses.
 *
 * @param {object} session customers/{uid}/checkout_sessions/{id} data
 * @param {string} customer Stripe customer id
 * @return {object}
 */
function checkoutSessionParams(session, customer) {
  return {
    customer,
    mode: "payment",
    line_items: session.line_items,
    success_url: session.success_url,
    cancel_url: session.cancel_url,
    billing_address_collection: "required",
    customer_update: {name: "auto", address: "auto", shipping: "auto"},
    automatic_tax: {enabled: true},
    // Stripe copies this onto the PaymentIntent; activatePlanOnPayment reads
    // metadata.checkoutSessionId from the payment.
    payment_intent_data: {metadata: session.metadata || {}},
    allow_promotion_codes: false,
    locale: "auto",
  };
}

/**
 * The startCheckout hook createCheckout calls: creates the Stripe Checkout
 * Session for a session doc that is about to be written.
 *
 * @param {object} deps {db, stripe, auth}
 * @return {function(object): Promise<{id: string, url: string}>}
 */
function stripeCheckoutStarter(deps) {
  return async ({uid, sessionId, session}) => {
    const customer = await getOrCreateCustomer(deps, uid);
    // Same idempotency key as the extension used (the doc id). While the
    // extension is still installed, its trigger on the new doc then fails with
    // an idempotency error instead of creating a second Checkout and
    // replacing `url` (it only adds an `error` field, which Pricing.js ignores
    // once `url` is there).
    const created = await deps.stripe.checkout.sessions.create(
      checkoutSessionParams(session, customer),
      {idempotencyKey: sessionId},
    );
    return {id: created.id, url: created.url};
  };
}

/**
 * Writes customers/{uid}/payments/{pi.id}. The uid comes from
 * customers where stripeId == pi.customer (customers are created by us, with
 * their stripeId, before any Checkout starts).
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {object} paymentIntent Stripe PaymentIntent
 * @param {object[]=} lineItems the Checkout Session's line items
 * @return {Promise<object>} {uid, paymentId, status}
 */
async function writePayment(db, paymentIntent, lineItems) {
  const customerId = idOf(paymentIntent.customer);
  if (!customerId) {
    throw new Error(`Payment ${paymentIntent.id} has no customer`);
  }
  const customers = await db
    .collection("customers")
    .where("stripeId", "==", customerId)
    .get();
  if (customers.size !== 1) {
    throw new Error(
      `Expected 1 customer with stripeId ${customerId}, ` +
      `found ${customers.size}`,
    );
  }
  const customerRef = customers.docs[0].ref;

  const data = plain(paymentIntent);
  if (lineItems) {
    data.prices = lineItems.map((item) =>
      db
        .collection("products")
        .doc(idOf(item.price.product))
        .collection("prices")
        .doc(item.price.id),
    );
    data.items = plain(lineItems);
  }
  await customerRef
    .collection("payments")
    .doc(paymentIntent.id)
    .set(data, {merge: true});
  return {
    uid: customerRef.id,
    paymentId: paymentIntent.id,
    status: paymentIntent.status,
  };
}

/**
 * Writes a synced product/price record. Fields Stripe owns are replaced
 * whole (so a metadata key deleted in Stripe disappears here too, unlike a
 * plain merge), stale stripe_metadata_* fields are removed, and any other
 * fields already on the doc are kept.
 *
 * @param {FirebaseFirestore.DocumentReference} ref
 * @param {object} record productRecord() / priceRecord()
 */
async function writeSynced(ref, record) {
  const {FieldPath, FieldValue} = require("firebase-admin/firestore");
  const snap = await ref.get();
  const removals = {};
  if (snap.exists) {
    Object.keys(snap.data()).forEach((key) => {
      if (key.startsWith("stripe_metadata_") && !(key in record)) {
        removals[key] = FieldValue.delete();
      }
    });
  }
  const data = {...record, ...removals};
  // FieldPath: metadata keys may contain dots, which a plain string path
  // would treat as nesting.
  await ref.set(data, {
    mergeFields: Object.keys(data).map((k) => new FieldPath(k)),
  });
}

/**
 * Re-reads every product and price from Stripe and writes them (e.g. after
 * cleaning up metadata in Stripe, or to repair missed events).
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {object} stripe
 * @return {Promise<object>} {products, prices}
 */
async function syncCatalog(db, stripe) {
  const products = db.collection("products");
  let productCount = 0;
  let priceCount = 0;
  for await (const product of stripe.products.list({limit: 100})) {
    await writeSynced(products.doc(product.id), productRecord(product));
    productCount++;
  }
  // The Free Demo plan isn't in Stripe; make sure its record exists (kept as
  // it is when it does: the admin sets its limits with setDemoLimits).
  const {DEMO_PLAN_ID, DEMO_PRODUCT} = require("./demo");
  const demoRef = products.doc(DEMO_PLAN_ID);
  if (!(await demoRef.get()).exists) await demoRef.set(DEMO_PRODUCT);

  for await (const price of stripe.prices.list({limit: 100})) {
    const full = price.billing_scheme === "tiered" ?
      await stripe.prices.retrieve(price.id, {expand: ["tiers"]}) :
      price;
    await writeSynced(
      products.doc(idOf(full.product)).collection("prices").doc(full.id),
      priceRecord(full),
    );
    priceCount++;
  }
  return {products: productCount, prices: priceCount};
}

/**
 * Applies one verified Stripe event to Firestore. Throws on failure, so the
 * webhook answers 500 and Stripe retries. Every write is idempotent.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {object} stripe
 * @param {object} event verified Stripe Event
 * @return {Promise<object>} what was done, for the log
 */
async function handleStripeEvent(db, stripe, event) {
  const type = event.type;
  const object = event.data && event.data.object;
  const products = db.collection("products");

  if (PRODUCT_EVENTS.has(type)) {
    let product;
    try {
      product = await stripe.products.retrieve(object.id);
    } catch (err) {
      if (isMissing(err)) return {action: "skipped", reason: "deleted"};
      throw err;
    }
    await writeSynced(products.doc(product.id), productRecord(product));
    return {action: "product", id: product.id};
  }

  if (type === "product.deleted") {
    await products.doc(object.id).delete();
    return {action: "product-deleted", id: object.id};
  }

  if (PRICE_EVENTS.has(type)) {
    let price;
    try {
      price = await stripe.prices.retrieve(
        object.id,
        object.billing_scheme === "tiered" ? {expand: ["tiers"]} : undefined,
      );
    } catch (err) {
      if (isMissing(err)) return {action: "skipped", reason: "deleted"};
      throw err;
    }
    const productId = idOf(price.product);
    await writeSynced(
      products.doc(productId).collection("prices").doc(price.id),
      priceRecord(price),
    );
    return {action: "price", id: price.id, productId};
  }

  if (type === "price.deleted") {
    await products
      .doc(idOf(object.product))
      .collection("prices")
      .doc(object.id)
      .delete();
    return {action: "price-deleted", id: object.id};
  }

  if (CHECKOUT_EVENTS.has(type)) {
    const paymentIntentId = idOf(object.payment_intent);
    if (object.mode !== "payment" || !paymentIntentId) {
      return {action: "skipped", reason: "not a payment checkout"};
    }
    const [paymentIntent, lineItems] = await Promise.all([
      stripe.paymentIntents.retrieve(paymentIntentId),
      stripe.checkout.sessions.listLineItems(object.id, {limit: 100}),
    ]);
    return {
      action: "payment",
      ...(await writePayment(db, paymentIntent, lineItems.data)),
    };
  }

  if (PAYMENT_INTENT_EVENTS.has(type)) {
    const paymentIntent = await stripe.paymentIntents.retrieve(object.id);
    return {action: "payment", ...(await writePayment(db, paymentIntent))};
  }

  return {action: "ignored"};
}

/**
 * The webhook endpoint minus the HTTP framework, so it can be tested.
 *
 * @param {object} deps {db, stripe, webhookSecret}
 * @param {object} req {method, rawBody, signature}
 * @return {Promise<object>} {status, body, event?, result?, error?}
 */
async function handleWebhookRequest({db, stripe, webhookSecret}, req) {
  if (req.method !== "POST") {
    return {status: 405, body: {error: "Method not allowed"}};
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.rawBody,
      req.signature,
      webhookSecret,
    );
  } catch (err) {
    return {status: 400, body: {error: "Invalid signature"}, error: err};
  }
  try {
    const result = await handleStripeEvent(db, stripe, event);
    return {status: 200, body: {received: true}, event, result};
  } catch (err) {
    return {status: 500, body: {error: "Handler failed"}, event, error: err};
  }
}

module.exports = {
  STRIPE_API_VERSION,
  checkoutSessionParams,
  createStripeClient,
  getOrCreateCustomer,
  handleStripeEvent,
  handleWebhookRequest,
  priceRecord,
  productRecord,
  stripeCheckoutStarter,
  syncCatalog,
  writePayment,
};
