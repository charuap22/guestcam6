// Emulator tests for functions/admin.js (admin panel: edit / delete users).
//
//   cd functions && npm test
//
// Firestore is the emulator; Firebase Auth and Storage are faked.

const {after, beforeEach, describe, it} = require("node:test");
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const {adminDeleteUser, adminUpdateUser} = require("../admin");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run via `npm test` (needs the Firestore emulator)");
}

const PROJECT = "demo-guestcam-admin";
const app = admin.initializeApp({projectId: PROJECT}, "admin-tests");
const db = app.firestore();

after(() => app.delete());

async function clear() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const res = await fetch(
    `http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
    {method: "DELETE"},
  );
  if (!res.ok) throw new Error(`clear failed: ${res.status}`);
}

const get = async (path) => (await db.doc(path).get()).data();

let authCalls;
let deletedPrefixes;
let authUsers;
const fakeAuth = {
  updateUser: async (uid, update) => {
    authCalls.push(["update", uid, update]);
    if (!authUsers.has(uid)) {
      const err = new Error("no user");
      err.code = "auth/user-not-found";
      throw err;
    }
    if (update.email === "taken@example.test") {
      const err = new Error("taken");
      err.code = "auth/email-already-exists";
      throw err;
    }
  },
  deleteUser: async (uid) => {
    authCalls.push(["delete", uid]);
    if (!authUsers.delete(uid)) {
      const err = new Error("no user");
      err.code = "auth/user-not-found";
      throw err;
    }
  },
};
const deps = () => ({
  db,
  auth: fakeAuth,
  deleteStoragePrefix: async (prefix) => {
    deletedPrefixes.push(prefix);
  },
});

beforeEach(async () => {
  await clear();
  authCalls = [];
  deletedPrefixes = [];
  authUsers = new Set(["boss", "ann", "guest"]);
  const put = (path, data) => db.doc(path).set(data);
  await Promise.all([
    put("users/boss", {role: "siteAdmin", displayName: "Boss", email: "boss@example.test"}),
    put("users/ann", {role: "owner", displayName: "Ann", email: "ann@example.test", planId: "lite"}),
    put("users/guest", {role: "owner", displayName: "Gus", email: "gus@example.test"}),
    put("events/e1", {adminId: "ann", createdBy: {id: "ann", displayName: "Ann"}, eventName: "Wedding"}),
    put("events/e2", {createdBy: {id: "ann", displayName: "Ann"}, eventName: "Old event"}),
    put("events/other", {adminId: "guest", createdBy: {id: "guest", displayName: "Gus"}}),
    put("gallery/g1", {eventId: "e1", url: "x"}),
    put("gallery/g2", {eventId: "e2", url: "x"}),
    put("videos/v1", {eventId: "e1", url: "x"}),
    put("guestbook/m1", {eventId: "e1", type: "text", content: "Hi"}),
    put("gallery/keep", {eventId: "other", url: "x"}),
    put("customers/ann/purchases/p1", {planId: "lite", price: 75}),
  ]);
});

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    return true;
  });

describe("adminUpdateUser", () => {
  it("only the site admin may call it", async () => {
    await rejectsWith(adminUpdateUser(deps(), "", {uid: "ann", displayName: "X"}), "unauthenticated");
    await rejectsWith(adminUpdateUser(deps(), "guest", {uid: "ann", displayName: "X"}), "permission-denied");
    assert.equal((await get("users/ann")).displayName, "Ann");
  });

  it("changes name and email in the login and the users doc, and the host name on their events", async () => {
    const res = await adminUpdateUser(deps(), "boss", {
      uid: "ann", displayName: "  Ann Smith ", email: "Ann.Smith@Example.test",
    });
    assert.deepEqual(res.changed.sort(), ["displayName", "email"]);
    assert.deepEqual(authCalls, [["update", "ann", {displayName: "Ann Smith", email: "ann.smith@example.test"}]]);
    const user = await get("users/ann");
    assert.equal(user.displayName, "Ann Smith");
    assert.equal(user.email, "ann.smith@example.test");
    assert.equal(user.planId, "lite"); // plan untouched
    assert.equal((await get("events/e1")).createdBy.displayName, "Ann Smith");
    assert.equal((await get("events/e2")).createdBy.displayName, "Ann Smith");
    assert.equal((await get("events/other")).createdBy.displayName, "Gus");
  });

  it("nothing changes when the values are the same", async () => {
    const res = await adminUpdateUser(deps(), "boss", {uid: "ann", displayName: "Ann", email: "ann@example.test"});
    assert.deepEqual(res.changed, []);
    assert.equal(authCalls.length, 0);
  });

  it("rejects bad input and taken emails without changing anything", async () => {
    await rejectsWith(adminUpdateUser(deps(), "boss", {uid: "ann", displayName: "  "}), "invalid-argument");
    await rejectsWith(adminUpdateUser(deps(), "boss", {uid: "ann", email: "nope"}), "invalid-argument");
    await rejectsWith(adminUpdateUser(deps(), "boss", {uid: "nobody", displayName: "X"}), "not-found");
    await rejectsWith(adminUpdateUser(deps(), "boss", {uid: "ann", email: "taken@example.test"}), "already-exists");
    assert.equal((await get("users/ann")).email, "ann@example.test");
  });

  it("a users doc without a login is still updated", async () => {
    authUsers.delete("ann");
    await adminUpdateUser(deps(), "boss", {uid: "ann", displayName: "Ann B"});
    assert.equal((await get("users/ann")).displayName, "Ann B");
  });
});

describe("adminDeleteUser", () => {
  it("only the site admin may call it; never itself or another site admin", async () => {
    await rejectsWith(adminDeleteUser(deps(), "guest", {uid: "ann"}), "permission-denied");
    await rejectsWith(adminDeleteUser(deps(), "boss", {uid: "boss"}), "failed-precondition");
    await db.doc("users/ann").update({role: "siteAdmin"});
    await rejectsWith(adminDeleteUser(deps(), "boss", {uid: "ann"}), "failed-precondition");
    assert.ok(await get("users/ann"));
    assert.equal(authCalls.length, 0);
  });

  it("by default deletes the login and profile only; events, media and purchases stay", async () => {
    const res = await adminDeleteUser(deps(), "boss", {uid: "ann"});
    assert.deepEqual(res, {uid: "ann", loginDeleted: true, eventsDeleted: 0, mediaDocsDeleted: 0});
    assert.equal(await get("users/ann"), undefined);
    assert.ok(await get("events/e1"));
    assert.ok(await get("gallery/g1"));
    assert.ok(await get("customers/ann/purchases/p1"));
    assert.deepEqual(deletedPrefixes, []);
  });

  it("with deleteContent also deletes their events, media docs and files", async () => {
    const res = await adminDeleteUser(deps(), "boss", {uid: "ann", deleteContent: true});
    assert.equal(res.eventsDeleted, 2);
    assert.equal(res.mediaDocsDeleted, 4);
    for (const path of ["events/e1", "events/e2", "gallery/g1", "gallery/g2", "videos/v1", "guestbook/m1", "users/ann"]) {
      assert.equal(await get(path), undefined, path);
    }
    // Other people's things and the purchase records stay.
    assert.ok(await get("events/other"));
    assert.ok(await get("gallery/keep"));
    assert.ok(await get("customers/ann/purchases/p1"));
    assert.ok(deletedPrefixes.includes("gallery/e1/"));
    assert.ok(deletedPrefixes.includes("guestbook/e2/"));
    assert.ok(deletedPrefixes.includes("featureImages/ann/"));
    assert.ok(!deletedPrefixes.some((p) => p.includes("other")));
  });

  it("can be run again after the login is already gone", async () => {
    authUsers.delete("ann");
    const res = await adminDeleteUser(deps(), "boss", {uid: "ann"});
    assert.equal(res.loginDeleted, false);
    assert.equal(await get("users/ann"), undefined);
  });
});
