/**
 * Creating events, limited by the customer's package.
 *
 * A package allows 1 Main Gallery + `albums` more events, where `albums` is
 * the Stripe product metadata of the customer's current plan
 * (products/{planId}.metadata.albums; Lite 0, Flex 2, Max 5). Without a valid
 * `albums` value a plan allows 1 event, which was the old rule.
 *
 * Only the customer's current events count: deleting (or archiving) one
 * frees its place for a new event. Upgrading raises the limit.
 * users/{uid}.eventsCreated still records how many were ever created, for
 * reference only.
 *
 * Events are created only here (the Firestore rules refuse client creates),
 * so the limit can't be bypassed from the browser.
 */

const {DEMO_PLAN_ID, demoLimitsFrom} = require("./demo");
const {eventWindows} = require("./windows");

const LIMITS = {
  eventName: 120,
  eventPageHeader: 200,
  welcomeMessage: 3000,
  category: 60,
  location: 200,
};

/** An expected failure with a callable error code. */
class EventError extends Error {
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
 * Extra albums a plan allows, from its Stripe metadata (0 when unset).
 * @param {object|undefined} productData
 * @return {number}
 */
function albumsAllowed(productData) {
  const value = Number(((productData || {}).metadata || {}).albums);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

/**
 * The customer's event allowance. `get` is tx.get inside a transaction or a
 * plain read outside one.
 *
 * @param {function} get (refOrQuery) => Promise<snapshot>
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @return {Promise<object>} {planId, planName, allowed, used, events, user}
 */
async function readAllowance(get, db, uid) {
  const [userSnap, eventsSnap] = await Promise.all([
    get(db.collection("users").doc(uid)),
    get(db.collection("events").where("adminId", "==", uid)),
  ]);
  const user = userSnap.exists ? userSnap.data() : null;
  // Every event ever created (server-kept counter), for the record only.
  const created = Math.max(
    eventsSnap.size,
    Number(user && user.eventsCreated) || 0,
  );
  // Current events (not deleted or archived): these use up the package.
  const events = eventsSnap.docs
    .filter((d) => d.get("deleted") !== true)
    .map((d) => ({
      id: d.id,
      eventName: d.get("eventName") || "",
      isMainGallery: d.get("isMainGallery") === true,
    }));

  const planId = user && typeof user.planId === "string" ? user.planId : "";
  let product = null;
  if (planId && !planId.includes("/")) {
    const productSnap = await get(db.collection("products").doc(planId));
    product = productSnap.exists ? productSnap.data() : null;
  }
  return {
    planId: product ? planId : null,
    planName: product ? product.name || user.planName || "" : null,
    allowed: product ? 1 + albumsAllowed(product) : 0,
    used: events.length,
    created,
    events,
    user,
    product,
  };
}

/**
 * @param {*} value
 * @param {number} max
 * @return {string}
 */
function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * The object path inside a Firebase Storage download URL, or "".
 * @param {string} url
 * @return {string}
 */
function storagePath(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" ||
        parsed.hostname !== "firebasestorage.googleapis.com") {
      return "";
    }
    const match = parsed.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/);
    return match ? decodeURIComponent(match[1]) : "";
  } catch (err) {
    return "";
  }
}

/**
 * The customer's allowance, for the Create Event page.
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @return {Promise<object>} {planId, planName, allowed, used, canCreate,
 *     events}
 */
async function getEventAllowance(db, uid) {
  const a = await readAllowance((ref) => ref.get(), db, uid);
  return {
    planId: a.planId,
    planName: a.planName,
    allowed: a.allowed,
    used: a.used,
    canCreate: a.allowed > a.used,
    events: a.events,
  };
}

/**
 * Create an event for the signed-in customer if their package allows another.
 * The cover image is uploaded by the browser first (featureImages/{uid}/...)
 * and passed as its download URL.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {object} data form fields (see CreateEvent.js)
 * @param {Date=} now
 * @return {Promise<object>} {eventId, used, allowed, isMainGallery}
 */
async function createEvent(db, uid, data, now) {
  now = now || new Date();
  data = data || {};

  const fields = {};
  Object.entries(LIMITS).forEach(([key, max]) => {
    fields[key] = text(data[key], max);
  });
  if (!fields.eventName) {
    throw new EventError("invalid-argument", "Please enter an event name.");
  }
  const dateOfEvent = new Date(data.dateOfEvent);
  if (!data.dateOfEvent || Number.isNaN(dateOfEvent.getTime())) {
    throw new EventError("invalid-argument", "Please choose the event date.");
  }
  const featureImage = typeof data.featureImage === "string" ?
    data.featureImage : "";
  if (!storagePath(featureImage).startsWith(`featureImages/${uid}/`)) {
    throw new EventError("invalid-argument", "Please upload an event image.");
  }

  const eventRef = db.collection("events").doc();
  const userRef = db.collection("users").doc(uid);

  return db.runTransaction(async (tx) => {
    const a = await readAllowance((ref) => tx.get(ref), db, uid);
    if (!a.user) {
      throw new EventError("failed-precondition", "Account not found.");
    }
    if (a.allowed === 0) {
      throw new EventError(
        "failed-precondition",
        "Choose a plan to create an event.",
      );
    }
    if (a.used >= a.allowed) {
      throw new EventError(
        "resource-exhausted",
        `Your ${a.planName || "current"} plan includes ${a.allowed} ` +
        `event${a.allowed === 1 ? "" : "s"} (Main Gallery` +
        `${a.allowed > 1 ? ` + ${a.allowed - 1} albums` : ""}). ` +
        "Upgrade your plan to add more.",
      );
    }

    const isMainGallery = a.events.length === 0;
    const isDemo = a.planId === DEMO_PLAN_ID;
    // Upload / download windows from the plan's Stripe metadata (see
    // windows.js). The Free Demo never closes: null dates.
    const {uploadsCloseAt, siteCloses} = isDemo ?
      {uploadsCloseAt: null, siteCloses: null} :
      eventWindows(a.product, now);
    tx.set(eventRef, {
      ...fields,
      dateOfEvent,
      featureImage,
      shareGuestbook: data.shareGuestbook !== false,
      sharePictures: data.sharePictures !== false,
      uploadsCloseAt,
      siteCloses,
      siteStatus: "Live",
      guestList: [],
      guestBook: [],
      isPublic: true,
      isMainGallery,
      createdBy: {
        displayName: a.user.displayName || "",
        photoUrl: a.user.photoURL || null,
        id: uid,
      },
      adminId: uid,
      plan: a.planName || "No Plan",
      amount: Number(a.user.price) || 0,
      createdAt: now,
      // Free Demo: upload limits travel with the event (see demo.js).
      ...(isDemo ?
        {demoLimits: demoLimitsFrom(a.product)} :
        {}),
    });
    // Writing the user doc makes concurrent creates for the same customer
    // conflict, so two tabs can't both use the last slot.
    tx.update(userRef, {
      eventsCreated: a.created + 1,
      // users.eventId points at the Main Gallery (a new one if the old one
      // was deleted).
      eventId: isMainGallery ? eventRef.id : a.user.eventId || eventRef.id,
      lastEventCreatedAt: now,
    });
    return {
      eventId: eventRef.id,
      used: a.used + 1,
      allowed: a.allowed,
      isMainGallery,
    };
  });
}

module.exports = {
  EventError,
  albumsAllowed,
  createEvent,
  getEventAllowance,
};
