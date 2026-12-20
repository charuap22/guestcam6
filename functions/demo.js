/**
 * The Free Demo plan: free, never expires, one event with up to 10 photos,
 * 2 videos and 2 guestbook messages, so a customer can try GuestPov and then
 * upgrade to any package.
 *
 * It isn't a Stripe product: products/demo is written here (Stripe sync only
 * touches Stripe's own product ids). Its limits are in its metadata
 * (limit_photos / limit_videos / limit_messages) and are copied onto each
 * demo event as `demoLimits` when the event is created. Uploads past a limit
 * are removed by enforceDemoLimit; upgrading removes `demoLimits`.
 *
 * The site admin changes the limits in the admin panel (Plans page, Free
 * Demo box) through setDemoLimits; DEFAULT_LIMITS only seeds products/demo.
 */

const {deleteMediaDoc} = require("./admin");

const DEMO_PLAN_ID = "demo";
const DEFAULT_LIMITS = {photos: 10, videos: 2, messages: 2};
const DEMO_PRODUCT = {
  name: "Free Demo",
  description: "Try GuestPov free",
  active: true,
  isDemo: true,
  images: [],
  metadata: {
    albums: "0",
    limit_photos: String(DEFAULT_LIMITS.photos),
    limit_videos: String(DEFAULT_LIMITS.videos),
    limit_messages: String(DEFAULT_LIMITS.messages),
    feature_1: "1 event (Main Gallery)",
    feature_2: "Up to 10 photos, 2 videos and 2 guestbook messages",
    feature_3: "Free, never expires",
    feature_4: "Upgrade to any package any time",
  },
};
// Which demoLimits key applies to each media collection.
const LIMIT_KEYS = {gallery: "photos", videos: "videos", guestbook: "messages"};

/** An expected failure with a callable error code. */
class DemoError extends Error {
  /**
   * @param {string} code functions.https.HttpsError code
   * @param {string} message shown to the customer
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * The demo's limits from products/demo metadata (defaults when unset).
 * @param {object|undefined} productData
 * @return {{photos: number, videos: number, messages: number}}
 */
function demoLimitsFrom(productData) {
  const metadata = (productData || {}).metadata || {};
  const read = (key, fallback) => {
    const value = Number(metadata[key]);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
  };
  return {
    photos: read("limit_photos", DEFAULT_LIMITS.photos),
    videos: read("limit_videos", DEFAULT_LIMITS.videos),
    messages: read("limit_messages", DEFAULT_LIMITS.messages),
  };
}

/**
 * Turn on the Free Demo for a signed-in customer who has no plan yet. Once
 * per account.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {Date=} now
 * @return {Promise<object>} {planId, planName}
 */
async function activateDemoPlan(db, uid, now) {
  now = now || new Date();
  const userRef = db.collection("users").doc(uid);
  const productRef = db.collection("products").doc(DEMO_PLAN_ID);
  const purchaseRef = db
    .collection("customers")
    .doc(uid)
    .collection("purchases")
    .doc(DEMO_PLAN_ID);

  return db.runTransaction(async (tx) => {
    const [userSnap, productSnap] = await Promise.all([
      tx.get(userRef),
      tx.get(productRef),
    ]);
    if (!userSnap.exists) {
      throw new DemoError("failed-precondition", "Account not found.");
    }
    const user = userSnap.data();
    if (user.planId) {
      throw new DemoError(
        "failed-precondition",
        user.planId === DEMO_PLAN_ID ?
          "You're already on the free demo." :
          "You already have a plan.",
      );
    }
    if (user.demoStartedAt) {
      throw new DemoError(
        "failed-precondition",
        "The free demo can only be used once per account.",
      );
    }
    if (productSnap.exists && productSnap.get("active") === false) {
      throw new DemoError(
        "failed-precondition",
        "The free demo isn't available right now.",
      );
    }
    if (!productSnap.exists) tx.set(productRef, DEMO_PRODUCT);
    const planName = productSnap.exists ?
      productSnap.get("name") || DEMO_PRODUCT.name :
      DEMO_PRODUCT.name;

    tx.set(
      userRef,
      {
        planId: DEMO_PLAN_ID,
        planName,
        price: 0,
        subscribedOn: now,
        subscriptionEndDate: null,
        subscriptionStatus: "active",
        demo: true,
        demoStartedAt: now,
      },
      {merge: true},
    );
    tx.set(purchaseRef, {
      planId: DEMO_PLAN_ID,
      planName,
      price: 0,
      purchasedAt: now,
      status: "demo",
      demo: true,
    });
    return {planId: DEMO_PLAN_ID, planName};
  });
}

/**
 * After a photo / video / guestbook message is added to a demo event, remove
 * it again if it goes past the demo's limit. The oldest items are kept.
 *
 * @param {object} deps {db, deleteStorageFile(path), bucketName}
 * @param {string} name "gallery" | "videos" | "guestbook"
 * @param {FirebaseFirestore.DocumentSnapshot} snap the new doc
 * @return {Promise<object>} {status, ...}
 */
async function enforceDemoLimit(deps, name, snap) {
  const {db} = deps;
  const key = LIMIT_KEYS[name];
  const eventId = snap.get("eventId");
  if (!key || typeof eventId !== "string" || !eventId ||
      eventId.includes("/")) {
    return {status: "skipped"};
  }
  const eventSnap = await db.collection("events").doc(eventId).get();
  const limits = eventSnap.exists ? eventSnap.get("demoLimits") : null;
  if (!limits || typeof limits !== "object") return {status: "not-demo"};
  const limit = Number(limits[key]);
  if (!Number.isFinite(limit)) return {status: "not-demo"};

  const all = await db.collection(name).where("eventId", "==", eventId).get();
  // Items the host deleted (guestbook messages are soft-deleted) free a slot.
  const live = all.docs.filter((d) =>
    d.get("deleted") !== true && d.get("isDeleted") !== true,
  );
  const ordered = live.sort((a, b) =>
    a.createTime.toMillis() - b.createTime.toMillis() ||
    a.id.localeCompare(b.id),
  );
  const position = ordered.findIndex((d) => d.id === snap.id);
  if (position < 0 || position < limit) return {status: "within", limit};

  const filesDeleted = await deleteMediaDoc(deps, name, snap.ref, snap.data());
  return {status: "removed", limit, filesDeleted};
}

/**
 * When a customer leaves the demo for a real plan (payment or gift coupon),
 * lift the demo limits from their events. The demo event never closed; it
 * now gets the new plan's upload / download windows, counted from today.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {object|null} before users/{uid} before the change
 * @param {object|null} after users/{uid} after the change
 * @param {Date=} now
 * @return {Promise<number>} events updated (-1 when nothing to do)
 */
async function clearDemoOnUpgrade(db, uid, before, after, now) {
  if (!before || !after) return -1;
  if (before.planId !== DEMO_PLAN_ID) return -1;
  if (!after.planId || after.planId === DEMO_PLAN_ID) return -1;

  const {FieldValue} = require("firebase-admin/firestore");
  const {eventWindows} = require("./windows");
  const [events, productSnap] = await Promise.all([
    db.collection("events").where("adminId", "==", uid).get(),
    String(after.planId).includes("/") ?
      Promise.resolve(null) :
      db.collection("products").doc(String(after.planId)).get(),
  ]);
  const product = productSnap && productSnap.exists ? productSnap.data() : null;
  const windows = eventWindows(product, now || new Date());
  const batch = db.batch();
  events.docs.forEach((d) => {
    if (d.get("demoLimits") !== undefined) {
      batch.update(d.ref, {demoLimits: FieldValue.delete(), ...windows});
    }
  });
  batch.update(db.collection("users").doc(uid), {demo: false});
  await batch.commit();
  return events.size;
}

const MAX_LIMIT = 1000;

/**
 * "Up to 10 photos, 2 videos and 2 guestbook messages" for the pricing card.
 * @param {{photos: number, videos: number, messages: number}} limits
 * @return {string}
 */
function demoLimitsText(limits) {
  const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  return `Up to ${n(limits.photos, "photo", "photos")}, ` +
    `${n(limits.videos, "video", "videos")} and ` +
    `${n(limits.messages, "guestbook message", "guestbook messages")}`;
}

/**
 * Admin panel: sets the Free Demo's limits. Writes them (and the pricing
 * line feature_2) to products/demo, creating it when missing, and onto every
 * demo event's `demoLimits`, so they apply at once. Stripe sync never
 * changes them.
 * @param {FirebaseFirestore.Firestore} db
 * @param {object} input {photos, videos, messages}: whole numbers 0..1000
 * @return {Promise<object>} {limits, demoEvents}: events changed
 */
async function setDemoLimits(db, input) {
  const limits = {};
  for (const key of ["photos", "videos", "messages"]) {
    const value = Number((input || {})[key]);
    if (!Number.isInteger(value) || value < 0 || value > MAX_LIMIT) {
      throw new DemoError(
        "invalid-argument",
        `${key} must be a whole number from 0 to ${MAX_LIMIT}.`,
      );
    }
    limits[key] = value;
  }
  const metadata = {
    limit_photos: String(limits.photos),
    limit_videos: String(limits.videos),
    limit_messages: String(limits.messages),
    feature_2: demoLimitsText(limits),
  };
  const ref = db.collection("products").doc(DEMO_PLAN_ID);
  if ((await ref.get()).exists) {
    await ref.set({metadata}, {merge: true});
  } else {
    await ref.set({...DEMO_PRODUCT,
      metadata: {...DEMO_PRODUCT.metadata, ...metadata}});
  }
  const snap = await db.collection("events")
      .where("demoLimits", "!=", null).get();
  let demoEvents = 0;
  for (const doc of snap.docs) {
    const current = doc.get("demoLimits") || {};
    if (Object.keys(limits).every((k) => current[k] === limits[k])) continue;
    await doc.ref.update({demoLimits: limits});
    demoEvents++;
  }
  return {limits, demoEvents};
}

module.exports = {
  DEMO_PLAN_ID,
  DEMO_PRODUCT,
  DemoError,
  activateDemoPlan,
  clearDemoOnUpgrade,
  demoLimitsFrom,
  demoLimitsText,
  enforceDemoLimit,
  setDemoLimits,
};
