/**
 * Site-admin actions for the admin panel (horizon-ui-chakra-main):
 * editing and deleting customers. Changing a login email or deleting an
 * account needs the Admin SDK, so these run server-side. Only users whose
 * users/{uid}.role is "siteAdmin" may call them (same test as the Firestore
 * rules' isSiteAdmin()).
 *
 * Plan fields are deliberately not editable here: a plan only comes from a
 * Stripe payment or a gift coupon.
 */

const MAX_NAME_LENGTH = 100;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Media collections whose docs carry an eventId.
const MEDIA_COLLECTIONS = ["gallery", "videos", "guestbook"];

/** An expected admin-action failure with a callable error code. */
class AdminError extends Error {
  /**
   * @param {string} code functions.https.HttpsError code
   * @param {string} message shown in the admin panel
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * @param {*} value
 * @return {string} a usable document id, or ""
 */
function cleanUid(value) {
  if (typeof value !== "string") return "";
  const id = value.trim();
  if (!id || id.length > 128 || id.includes("/")) return "";
  return id;
}

/**
 * Storage folders that hold one event's files (see storage.rules and
 * processVideo in index.js).
 * @param {string} eventId
 * @return {string[]}
 */
function eventStoragePrefixes(eventId) {
  return [
    `gallery/${eventId}/`,
    `videos/${eventId}/`,
    `guestbook/${eventId}/`,
    `thumbnails/${eventId}/`,
    `previews/${eventId}/`,
  ];
}

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} callerUid
 */
async function assertSiteAdmin(db, callerUid) {
  if (!callerUid) {
    throw new AdminError("unauthenticated", "Sign in first.");
  }
  const snap = await db.collection("users").doc(callerUid).get();
  if (!snap.exists || snap.get("role") !== "siteAdmin") {
    throw new AdminError(
      "permission-denied",
      "Only the site admin can do this.",
    );
  }
}

/**
 * Events owned by a user (adminId, or createdBy.id on older events).
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @return {Promise<FirebaseFirestore.QueryDocumentSnapshot[]>}
 */
async function eventsOwnedBy(db, uid) {
  const [byAdmin, byCreator] = await Promise.all([
    db.collection("events").where("adminId", "==", uid).get(),
    db.collection("events").where("createdBy.id", "==", uid).get(),
  ]);
  const byId = new Map();
  [...byAdmin.docs, ...byCreator.docs].forEach((d) => byId.set(d.id, d));
  return [...byId.values()];
}

/**
 * Edit a customer's name and/or email, in Firebase Auth (their login) and in
 * users/{uid}. A name change is also copied to createdBy.displayName on their
 * events, which is what the site and admin panel show as the host.
 *
 * @param {object} deps {db, auth}
 * @param {string} callerUid
 * @param {object} data {uid, displayName?, email?}
 * @return {Promise<object>} {uid, displayName, email, changed}
 */
async function adminUpdateUser({db, auth}, callerUid, data) {
  await assertSiteAdmin(db, callerUid);

  const uid = cleanUid(data && data.uid);
  if (!uid) throw new AdminError("invalid-argument", "Missing user.");

  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  if (!snap.exists) throw new AdminError("not-found", "User not found.");
  const current = snap.data();

  const update = {};
  if (data.displayName !== undefined) {
    const name = typeof data.displayName === "string" ?
      data.displayName.trim().slice(0, MAX_NAME_LENGTH) : "";
    if (!name) throw new AdminError("invalid-argument", "Name can't be empty.");
    if (name !== current.displayName) update.displayName = name;
  }
  if (data.email !== undefined) {
    const email = typeof data.email === "string" ?
      data.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email)) {
      throw new AdminError("invalid-argument", "Enter a valid email address.");
    }
    if (email !== (current.email || "").toLowerCase()) update.email = email;
  }

  const changed = Object.keys(update);
  if (changed.length === 0) {
    return {
      uid,
      displayName: current.displayName || "",
      email: current.email || "",
      changed,
    };
  }

  // The login first: if the email is taken, nothing else changes.
  try {
    await auth.updateUser(uid, update);
  } catch (err) {
    if (err && err.code === "auth/email-already-exists") {
      throw new AdminError(
        "already-exists",
        "Another account already uses this email.",
      );
    }
    if (err && err.code === "auth/invalid-email") {
      throw new AdminError("invalid-argument", "Enter a valid email address.");
    }
    // A users doc without a login (old or test data): update the doc only.
    if (!(err && err.code === "auth/user-not-found")) throw err;
  }

  const batch = db.batch();
  batch.update(userRef, {...update, updatedByAdminAt: new Date()});
  if (update.displayName) {
    const events = await eventsOwnedBy(db, uid);
    events.forEach((e) =>
      batch.update(e.ref, {"createdBy.displayName": update.displayName}),
    );
  }
  await batch.commit();

  return {
    uid,
    displayName: update.displayName || current.displayName || "",
    email: update.email || current.email || "",
    changed,
  };
}

/**
 * Delete a customer: their login (Firebase Auth) and users/{uid}. Purchases,
 * payments and affiliate sales are kept for the revenue records, and the
 * Stripe customer is kept so refunds still work.
 *
 * With deleteContent, their events are deleted too, with every photo, video
 * and guestbook message (Firestore docs and Storage files) and their event
 * images. Safe to run again if it stops part-way.
 *
 * @param {object} deps {db, auth, deleteStoragePrefix(prefix)}
 * @param {string} callerUid
 * @param {object} data {uid, deleteContent?}
 * @return {Promise<object>} what was deleted
 */
async function adminDeleteUser({db, auth, deleteStoragePrefix}, callerUid,
    data) {
  await assertSiteAdmin(db, callerUid);

  const uid = cleanUid(data && data.uid);
  if (!uid) throw new AdminError("invalid-argument", "Missing user.");
  if (uid === callerUid) {
    throw new AdminError(
      "failed-precondition",
      "You can't delete your own account.",
    );
  }

  const userRef = db.collection("users").doc(uid);
  const snap = await userRef.get();
  if (snap.exists && snap.get("role") === "siteAdmin") {
    throw new AdminError(
      "failed-precondition",
      "Site admin accounts can't be deleted here.",
    );
  }

  const result = {
    uid,
    loginDeleted: false,
    eventsDeleted: 0,
    mediaDocsDeleted: 0,
  };

  if (data.deleteContent === true) {
    const events = await eventsOwnedBy(db, uid);
    for (const event of events) {
      for (const name of MEDIA_COLLECTIONS) {
        const docs = await db
          .collection(name)
          .where("eventId", "==", event.id)
          .get();
        result.mediaDocsDeleted += await deleteDocs(db, docs.docs);
      }
      for (const prefix of eventStoragePrefixes(event.id)) {
        await deleteStoragePrefix(prefix);
      }
      await event.ref.delete();
      result.eventsDeleted++;
    }
    await deleteStoragePrefix(`featureImages/${uid}/`);
  }

  try {
    await auth.deleteUser(uid);
    result.loginDeleted = true;
  } catch (err) {
    if (!(err && err.code === "auth/user-not-found")) throw err;
  }

  // Last, so a retry can still find the user if anything above failed.
  await userRef.delete();
  return result;
}

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {FirebaseFirestore.QueryDocumentSnapshot[]} docs
 * @return {Promise<number>} how many were deleted
 */
async function deleteDocs(db, docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return docs.length;
}

module.exports = {
  AdminError,
  adminDeleteUser,
  adminUpdateUser,
  eventStoragePrefixes,
};
