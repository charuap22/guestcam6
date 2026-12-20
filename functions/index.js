const functions = require("firebase-functions");
const admin = require("firebase-admin");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");
const path = require("path");
const os = require("os");
const fs = require("fs");

const {
  ActivationError,
  activatePayment,
  createCheckout,
  becameSucceeded,
  redeemGiftCoupon,
} = require("./activation");
const {
  createStripeClient,
  handleWebhookRequest,
  stripeCheckoutStarter,
  syncCatalog,
} = require("./stripe");
const {
  AdminError,
  adminDeleteEventContent,
  adminDeleteMedia,
  adminDeleteUser,
  adminUpdateUser,
  adminUserEmails,
  assertSiteAdmin,
  cleanupDeletedEvent,
} = require("./admin");
const {EventError, createEvent, getEventAllowance} = require("./events");
const {
  DemoError,
  activateDemoPlan,
  clearDemoOnUpgrade,
  enforceDemoLimit,
  setDemoLimits,
} = require("./demo");

/**
 * The signed-in customer's uid for event callables (no anonymous guests).
 * @param {object} context callable context
 * @return {string}
 */
function customerUid(context) {
  const auth = context.auth;
  if (!auth || auth.token.firebase.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Create an account or sign in first.",
    );
  }
  return auth.uid;
}

/**
 * @param {Error} err
 * @param {string} name
 * @return {Error} an HttpsError for the client
 */
function toEventHttpsError(err, name) {
  if (err instanceof EventError) {
    return new functions.https.HttpsError(err.code, err.message);
  }
  if (err instanceof functions.https.HttpsError) return err;
  functions.logger.error(`${name} failed`, err);
  return new functions.https.HttpsError(
    "internal",
    "Something went wrong. Please try again.",
  );
}

/**
 * Website Create Event: creates an event if the customer's package allows
 * another (1 Main Gallery + the plan's `albums`).
 */
exports.createEvent = functions.https.onCall(async (data, context) => {
  try {
    const uid = customerUid(context);
    const result = await createEvent(admin.firestore(), uid, data || {});
    functions.logger.info("Event created", {uid, ...result});
    return result;
  } catch (err) {
    throw toEventHttpsError(err, "createEvent");
  }
});

/** Pricing page "Try free demo": start the Free Demo plan (once). */
exports.activateDemoPlan = functions.https.onCall(async (data, context) => {
  try {
    const uid = customerUid(context);
    const result = await activateDemoPlan(admin.firestore(), uid);
    functions.logger.info("Free demo started", {uid});
    return result;
  } catch (err) {
    if (err instanceof DemoError) {
      throw new functions.https.HttpsError(err.code, err.message);
    }
    throw toEventHttpsError(err, "activateDemoPlan");
  }
});

/**
 * Free Demo limits: a photo / video / guestbook message added past the
 * demo event's limit is removed again (the website already blocks it; this
 * catches anything that slips past).
 * @param {string} name collection
 * @return {functions.CloudFunction}
 */
function demoLimitTrigger(name) {
  return functions.firestore
    .document(`${name}/{docId}`)
    .onCreate(async (snap) => {
      const bucket = admin.storage().bucket();
      const result = await enforceDemoLimit(
        {
          db: admin.firestore(),
          bucketName: bucket.name,
          deleteStorageFile: (path) =>
            bucket.file(path).delete({ignoreNotFound: true}),
        },
        name,
        snap,
      );
      if (result.status === "removed") {
        functions.logger.info("Demo limit: upload removed", {
          collection: name,
          id: snap.id,
          eventId: snap.get("eventId"),
          ...result,
        });
      }
    });
}
exports.enforceDemoPhotos = demoLimitTrigger("gallery");
exports.enforceDemoVideos = demoLimitTrigger("videos");
exports.enforceDemoMessages = demoLimitTrigger("guestbook");

/** Leaving the Free Demo for a real plan lifts the limits on their events. */
exports.clearDemoOnUpgrade = functions.firestore
  .document("users/{uid}")
  .onUpdate(async (change, context) => {
    const updated = await clearDemoOnUpgrade(
      admin.firestore(),
      context.params.uid,
      change.before.data(),
      change.after.data(),
    );
    if (updated >= 0) {
      functions.logger.info("Demo ended: limits lifted", {
        uid: context.params.uid,
        events: updated,
      });
    }
  });

/** Website: how many events the customer's package allows and has used. */
exports.getEventAllowance = functions.https.onCall(async (data, context) => {
  try {
    return await getEventAllowance(admin.firestore(), customerUid(context));
  } catch (err) {
    throw toEventHttpsError(err, "getEventAllowance");
  }
});

admin.initializeApp();

// Secret Manager secrets (firebase functions:secrets:set …). They are only
// available inside functions that list them in runWith({secrets}).
const STRIPE_SECRET_KEY = "STRIPE_SECRET_KEY";
const STRIPE_WEBHOOK_SECRET = "STRIPE_WEBHOOK_SECRET";

let stripeClient = null;
/** @return {object} */
function stripe() {
  if (!stripeClient) {
    stripeClient = createStripeClient(process.env[STRIPE_SECRET_KEY]);
  }
  return stripeClient;
}
ffmpeg.setFfmpegPath(ffmpegPath);

// Retried events older than this are dropped instead of retried forever.
const MAX_EVENT_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * Activates a paid plan when the Stripe extension records a succeeded
 * payment. Replaces the browser-side transaction in SuccessPage.js.
 * Idempotent (keyed on the payment id), so retries are safe.
 */
exports.activatePlanOnPayment = functions
  .runWith({failurePolicy: true})
  .firestore.document("customers/{uid}/payments/{paymentId}")
  .onWrite(async (change, context) => {
    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;
    if (!becameSucceeded(before, after)) return;

    const age = Date.now() - Date.parse(context.timestamp);
    if (age > MAX_EVENT_AGE_MS) {
      functions.logger.error("Dropping stale payment event", {
        paymentId: context.params.paymentId,
        age,
      });
      return;
    }

    const {uid, paymentId} = context.params;
    const result = await activatePayment(
      admin.firestore(),
      admin,
      uid,
      paymentId,
      after,
    );
    const log = result.status === "rejected" ?
      functions.logger.error :
      functions.logger.info;
    log("Plan activation", {uid, paymentId, ...result});
  });

/**
 * Starts a Stripe checkout at a server-computed price and saves it as a quote
 * (checkoutQuotes/{sessionId}) that activatePlanOnPayment checks the payment
 * against. Creates the Stripe Checkout Session itself and writes
 * customers/{uid}/checkout_sessions/{sessionId} with its `url`, which
 * Pricing.js redirects to. Returns {sessionId, url, amount, planName}.
 */
exports.createCheckout = functions
  .runWith({secrets: [STRIPE_SECRET_KEY]})
  .https.onCall(async (data, context) => {
  if (!context.auth ||
      context.auth.token.firebase.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Create an account or sign in to purchase.",
    );
  }
  try {
    const db = admin.firestore();
    return await createCheckout(
      db,
      context.auth.uid,
      data || {},
      undefined,
      undefined,
      stripeCheckoutStarter({db, stripe: stripe(), auth: admin.auth()}),
    );
  } catch (err) {
    if (err instanceof ActivationError) {
      throw new functions.https.HttpsError(err.code, err.message);
    }
    functions.logger.error("Checkout creation failed", err);
    throw new functions.https.HttpsError(
      "internal",
      "Could not start checkout.",
    );
  }
});

/**
 * Stripe webhook endpoint. Replaces the extension's handleWebhookEvents:
 * writes customers/{uid}/payments (which activatePlanOnPayment reacts to) and
 * keeps products/{id} and products/{id}/prices in sync with Stripe.
 * Answers 500 when an event fails, so Stripe retries it.
 */
exports.stripeWebhook = functions
  .runWith({secrets: [STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET]})
  .https.onRequest(async (req, res) => {
    const out = await handleWebhookRequest(
      {
        db: admin.firestore(),
        stripe: stripe(),
        webhookSecret: process.env[STRIPE_WEBHOOK_SECRET],
      },
      {
        method: req.method,
        rawBody: req.rawBody,
        signature: req.get("stripe-signature"),
      },
    );
    const details = {
      eventId: out.event ? out.event.id : null,
      type: out.event ? out.event.type : null,
      ...(out.result || {}),
    };
    if (out.status === 500) {
      functions.logger.error("Stripe event failed", {
        ...details,
        error: out.error ? out.error.message : null,
      });
    } else if (out.status === 400) {
      functions.logger.warn("Stripe webhook: bad signature", {
        error: out.error ? out.error.message : null,
      });
    } else if (out.status === 200) {
      functions.logger.info("Stripe event", details);
    }
    res.status(out.status).json(out.body);
  });

/**
 * Runs an admin action and turns its errors into callable errors.
 * @param {string} name for the log
 * @param {function(): Promise<object>} action
 * @return {Promise<object>}
 */
async function runAdminAction(name, action) {
  try {
    return await action();
  } catch (err) {
    if (err instanceof AdminError) {
      throw new functions.https.HttpsError(err.code, err.message);
    }
    functions.logger.error(`${name} failed`, err);
    throw new functions.https.HttpsError(
      "internal",
      "Something went wrong. Please try again.",
    );
  }
}

/**
 * Admin panel: edit a customer's name / email (login and users doc).
 * Site admin only (checked inside).
 */
exports.adminUpdateUser = functions.https.onCall((data, context) =>
  runAdminAction("adminUpdateUser", async () => {
    const result = await adminUpdateUser(
      {db: admin.firestore(), auth: admin.auth()},
      context.auth && context.auth.uid,
      data || {},
    );
    functions.logger.info("Admin updated user", {
      by: context.auth.uid,
      ...result,
    });
    return result;
  }),
);

/**
 * Admin panel: login emails by uid (older users docs have none).
 * Site admin only (checked inside).
 */
exports.adminUserEmails = functions.https.onCall((data, context) =>
  runAdminAction("adminUserEmails", () =>
    adminUserEmails(
      {db: admin.firestore(), auth: admin.auth()},
      context.auth && context.auth.uid,
    ),
  ),
);

/**
 * Admin panel: delete a customer (login + users doc), optionally with their
 * events and all event media. Purchases are kept. Site admin only.
 */
exports.adminDeleteUser = functions
  .runWith({timeoutSeconds: 540, memory: "512MB"})
  .https.onCall((data, context) =>
    runAdminAction("adminDeleteUser", async () => {
      const bucket = admin.storage().bucket();
      const result = await adminDeleteUser(
        {
          db: admin.firestore(),
          auth: admin.auth(),
          deleteStoragePrefix: (prefix) =>
            bucket.deleteFiles({prefix, force: true}),
        },
        context.auth && context.auth.uid,
        data || {},
      );
      functions.logger.info("Admin deleted user", {
        by: context.auth.uid,
        deleteContent: data && data.deleteContent === true,
        ...result,
      });
      return result;
    }),
  );

/**
 * Admin panel: delete one photo, video or guestbook message and its file(s).
 * Site admin only.
 */
exports.adminDeleteMedia = functions.https.onCall((data, context) =>
  runAdminAction("adminDeleteMedia", async () => {
    const bucket = admin.storage().bucket();
    const result = await adminDeleteMedia(
      {
        db: admin.firestore(),
        bucketName: bucket.name,
        deleteStorageFile: (path) =>
          bucket.file(path).delete({ignoreNotFound: true}),
      },
      context.auth && context.auth.uid,
      data || {},
    );
    functions.logger.info("Admin deleted media", {
      by: context.auth.uid,
      ...result,
    });
    return result;
  }),
);

/**
 * Admin panel: delete all photos, videos and guestbook messages of an event
 * (e.g. after it expired) to free storage. The event stays. Site admin only.
 */
exports.adminDeleteEventContent = functions
  .runWith({timeoutSeconds: 540, memory: "512MB"})
  .https.onCall((data, context) =>
    runAdminAction("adminDeleteEventContent", async () => {
      const bucket = admin.storage().bucket();
      const result = await adminDeleteEventContent(
        {
          db: admin.firestore(),
          deleteStoragePrefix: (prefix) =>
            bucket.deleteFiles({prefix, force: true}),
        },
        context.auth && context.auth.uid,
        data || {},
      );
      functions.logger.info("Admin deleted event content", {
        by: context.auth.uid,
        ...result,
      });
      return result;
    }),
  );

/**
 * When an event is deleted (by its host on the website, or by an admin),
 * delete its photos, videos and guestbook messages with their files, and its
 * cover image, so nothing is left behind in storage.
 */
exports.cleanupDeletedEvent = functions
  .runWith({timeoutSeconds: 540, memory: "512MB"})
  .firestore.document("events/{eventId}")
  .onDelete(async (snap, context) => {
    const bucket = admin.storage().bucket();
    const result = await cleanupDeletedEvent(
      {
        db: admin.firestore(),
        bucketName: bucket.name,
        deleteStoragePrefix: (prefix) =>
          bucket.deleteFiles({prefix, force: true}),
        deleteStorageFile: (path) =>
          bucket.file(path).delete({ignoreNotFound: true}),
      },
      context.params.eventId,
      snap.data() || {},
    );
    functions.logger.info("Cleaned up deleted event", result);
  });

/**
 * Admin panel (Plans → "Sync from Stripe"): re-read every product and price
 * from Stripe into products/{id} and products/{id}/prices. Site admin only.
 */
/**
 * Admin panel: set the Free Demo's photo / video / guestbook limits.
 * Site admin only. Applies to products/demo and every demo event.
 */
exports.adminSetDemoLimits = functions.https.onCall((data, context) =>
  runAdminAction("adminSetDemoLimits", async () => {
    const db = admin.firestore();
    await assertSiteAdmin(db, context.auth && context.auth.uid);
    try {
      const result = await setDemoLimits(db, data);
      functions.logger.info("Admin set demo limits", {
        by: context.auth.uid,
        ...result,
      });
      return result;
    } catch (err) {
      if (err instanceof DemoError) {
        throw new functions.https.HttpsError(err.code, err.message);
      }
      throw err;
    }
  }),
);

exports.adminSyncStripeCatalog = functions
  .runWith({secrets: [STRIPE_SECRET_KEY], timeoutSeconds: 120})
  .https.onCall((data, context) =>
    runAdminAction("adminSyncStripeCatalog", async () => {
      const db = admin.firestore();
      await assertSiteAdmin(db, context.auth && context.auth.uid);
      const result = await syncCatalog(db, stripe());
      functions.logger.info("Admin synced Stripe catalog", {
        by: context.auth.uid,
        ...result,
      });
      return result;
    }),
  );

/**
 * Redeems a 100% gift ("free_plan") coupon for the signed-in user.
 * Replaces activateGiftPlan's client writes in Pricing.js.
 */
exports.redeemGiftCoupon = functions.https.onCall(async (data, context) => {
  if (!context.auth ||
      context.auth.token.firebase.sign_in_provider === "anonymous") {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Create an account or sign in to redeem a coupon.",
    );
  }
  try {
    return await redeemGiftCoupon(
      admin.firestore(),
      admin,
      context.auth.uid,
      data || {},
    );
  } catch (err) {
    if (err instanceof ActivationError) {
      throw new functions.https.HttpsError(err.code, err.message);
    }
    functions.logger.error("Gift redemption failed", err);
    throw new functions.https.HttpsError("internal", "Could not redeem.");
  }
});
exports.processVideo = functions
  .runWith({ memory: "1GB", timeoutSeconds: 540 })
  .storage.object()
  .onFinalize(async (object) => {
    if (!object.contentType?.startsWith("video/")) return;

    const filePath = object.name;

    // ✅ ONLY original uploads
    if (!filePath.startsWith("guestbook/")) return;
    if (!filePath.includes("/videos/")) return;

    // ❌ prevent recursion
    if (filePath.includes("/thumbnails/") || filePath.includes("/previews/")) {
      return;
    }

    const parts = filePath.split("/");
    const eventId = parts[1];
    const fileName = path.basename(filePath);
    const videoId = path.parse(fileName).name;

    const bucket = admin.storage().bucket(object.bucket);

    const tempVideo = path.join(os.tmpdir(), fileName);
    const tempThumb = path.join(os.tmpdir(), `${videoId}.jpg`);
    const tempPreview = path.join(os.tmpdir(), `${videoId}-preview.mp4`);

    await bucket.file(filePath).download({ destination: tempVideo });

    // Thumbnail
    await new Promise((res, rej) => {
      ffmpeg(tempVideo)
        .screenshots({
          timestamps: ["1"],
          filename: `${videoId}.jpg`,
          folder: os.tmpdir(),
          size: "640x?", // ✅ PRESERVE ASPECT RATIO
        })
        .on("end", res)
        .on("error", rej);
    });

    // Preview
    await new Promise((res, rej) => {
      ffmpeg(tempVideo)
        .setStartTime(0)
        .setDuration(2.5)
        .outputOptions([
          "-movflags faststart",
          "-pix_fmt yuv420p",
          "-vf scale=480:-2",
          "-preset veryfast",
          "-b:v 400k",
        ])
        .save(tempPreview)
        .on("end", res)
        .on("error", rej);
    });

    const thumbPath = `thumbnails/${eventId}/${videoId}.jpg`;
    const previewPath = `previews/${eventId}/${videoId}.mp4`;

    await bucket.upload(tempThumb, { destination: thumbPath });
    await bucket.upload(tempPreview, { destination: previewPath });

    const thumbUrl = `https://firebasestorage.googleapis.com/v0/b/${
      bucket.name
    }/o/${encodeURIComponent(thumbPath)}?alt=media`;
    const previewUrl = `https://firebasestorage.googleapis.com/v0/b/${
      bucket.name
    }/o/${encodeURIComponent(previewPath)}?alt=media`;

    const snap = await admin
      .firestore()
      .collection("videos")
      .where("storagePath", "==", filePath)
      .limit(1)
      .get();

    if (!snap.empty) {
      await snap.docs[0].ref.update({
        thumbUrl,
        previewUrl,
        status: "ready",
      });
    }

    fs.unlinkSync(tempVideo);
    fs.unlinkSync(tempThumb);
    fs.unlinkSync(tempPreview);
  });
