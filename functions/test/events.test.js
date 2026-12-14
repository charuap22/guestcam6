// Emulator tests for functions/events.js (event limits per package).
//
//   cd functions && npm test

const {after, beforeEach, describe, it} = require("node:test");
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const {albumsAllowed, createEvent, getEventAllowance} = require("../events");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run via `npm test` (needs the Firestore emulator)");
}

const PROJECT = "demo-guestcam-events";
const app = admin.initializeApp({projectId: PROJECT}, "events-tests");
const db = app.firestore();
const NOW = new Date("2026-12-02T12:00:00Z");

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
const cover = (uid) =>
  "https://firebasestorage.googleapis.com/v0/b/b.appspot.com/o/" +
  encodeURIComponent(`featureImages/${uid}/1_cover.jpg`) + "?alt=media&token=t";
const form = (uid, over = {}) => ({
  eventName: "Our Day",
  eventPageHeader: "Welcome",
  welcomeMessage: "Hi all",
  category: "Wedding",
  location: "Toronto",
  dateOfEvent: "2027-06-01",
  featureImage: cover(uid),
  sharePictures: true,
  shareGuestbook: true,
  ...over,
});
const rejectsWith = (promise, code, message) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    if (message) assert.match(err.message, message);
    return true;
  });

beforeEach(async () => {
  await clear();
  const put = (path, data) => db.doc(path).set(data);
  await Promise.all([
    put("products/lite", {name: "Lite", active: true, metadata: {albums: "0"}}),
    put("products/flex", {name: "Flex", active: true, metadata: {albums: "2"}}),
    put("products/old", {name: "Old", active: true, metadata: {}}),
    put("users/lena", {displayName: "Lena", planId: "lite", price: 75, photoURL: "p.jpg"}),
    put("users/finn", {displayName: "Finn", planId: "flex", price: 125}),
    put("users/olga", {displayName: "Olga", planId: "old"}),
    put("users/nora", {displayName: "Nora", planId: null}),
  ]);
});

describe("albumsAllowed", () => {
  it("reads metadata.albums; anything invalid is 0", () => {
    assert.equal(albumsAllowed({metadata: {albums: "5"}}), 5);
    assert.equal(albumsAllowed({metadata: {albums: "2.7"}}), 2);
    assert.equal(albumsAllowed({metadata: {albums: "-1"}}), 0);
    assert.equal(albumsAllowed({metadata: {albums: "lots"}}), 0);
    assert.equal(albumsAllowed({metadata: {}}), 0);
    assert.equal(albumsAllowed(undefined), 0);
  });
});

describe("createEvent", () => {
  it("first event is the Main Gallery, with server-set owner, plan and dates", async () => {
    const res = await createEvent(db, "lena", form("lena"), NOW);
    assert.deepEqual({...res, eventId: "x"}, {eventId: "x", used: 1, allowed: 1, isMainGallery: true});
    const event = await get(`events/${res.eventId}`);
    assert.equal(event.adminId, "lena");
    assert.deepEqual(event.createdBy, {displayName: "Lena", photoUrl: "p.jpg", id: "lena"});
    assert.equal(event.plan, "Lite");
    assert.equal(event.amount, 75);
    assert.equal(event.isMainGallery, true);
    assert.equal(event.siteStatus, "Live");
    assert.equal(event.isPublic, true);
    // Lite has no months in its metadata here: 12 months each.
    assert.equal(event.uploadsCloseAt.toDate().toISOString(), "2027-12-02T12:00:00.000Z");
    assert.equal(event.siteCloses.toDate().toISOString(), "2027-12-02T12:00:00.000Z");
    assert.equal(event.dateOfEvent.toDate().toISOString().slice(0, 10), "2027-06-01");
    assert.equal((await get("users/lena")).eventId, res.eventId);
  });

  it("upload and download windows follow the plan's Stripe months", async () => {
    await db.doc("products/flex").update({
      "metadata.upload_months": "6",
      "metadata.download_months": "18",
    });
    const res = await createEvent(db, "finn", form("finn"), NOW);
    const event = await get(`events/${res.eventId}`);
    assert.equal(event.uploadsCloseAt.toDate().toISOString(), "2027-06-02T12:00:00.000Z");
    assert.equal(event.siteCloses.toDate().toISOString(), "2028-06-02T12:00:00.000Z");
    // Changing the months in Stripe changes the next event.
    await db.doc("products/flex").update({"metadata.upload_months": "3"});
    const next = await createEvent(db, "finn", form("finn"), NOW);
    assert.equal(
      (await get(`events/${next.eventId}`)).uploadsCloseAt.toDate().toISOString(),
      "2027-03-02T12:00:00.000Z",
    );
  });

  it("Lite allows 1 event; a second is refused with an upgrade message", async () => {
    await createEvent(db, "lena", form("lena"), NOW);
    await rejectsWith(createEvent(db, "lena", form("lena"), NOW), "resource-exhausted", /Lite plan includes 1 event.*Upgrade/);
  });

  it("Flex allows the Main Gallery + 2 albums", async () => {
    const first = await createEvent(db, "finn", form("finn"), NOW);
    const second = await createEvent(db, "finn", form("finn", {eventName: "Album 1"}), NOW);
    const third = await createEvent(db, "finn", form("finn", {eventName: "Album 2"}), NOW);
    assert.equal(first.isMainGallery, true);
    assert.equal(second.isMainGallery, false);
    assert.equal(third.used, 3);
    assert.equal(third.allowed, 3);
    await rejectsWith(createEvent(db, "finn", form("finn"), NOW), "resource-exhausted", /3 events \(Main Gallery \+ 2 albums\)/);
    // users.eventId keeps pointing at the Main Gallery.
    assert.equal((await get("users/finn")).eventId, first.eventId);
  });

  it("deleting or archiving an event frees its place", async () => {
    const first = await createEvent(db, "lena", form("lena"), NOW);
    await rejectsWith(createEvent(db, "lena", form("lena"), NOW), "resource-exhausted");
    await db.doc(`events/${first.eventId}`).delete();
    const second = await createEvent(db, "lena", form("lena"), NOW);
    assert.equal(second.used, 1);
    // The first event is gone, so this one becomes the Main Gallery.
    assert.equal(second.isMainGallery, true);
    await db.doc(`events/${second.eventId}`).update({deleted: true}); // archived
    const third = await createEvent(db, "lena", form("lena"), NOW);
    assert.equal(third.used, 1);
    // The counter still records every event ever created.
    assert.equal((await get("users/lena")).eventsCreated, 3);
  });

  it("only current events count, whatever the old counter says", async () => {
    await db.doc("events/old1").set({adminId: "finn", eventName: "Old 1"});
    await db.doc("events/old2").set({adminId: "finn", eventName: "Old 2", deleted: true});
    await db.doc("users/finn").update({eventsCreated: 5});
    const res = await createEvent(db, "finn", form("finn"), NOW);
    assert.equal(res.used, 2);
    assert.equal(res.isMainGallery, false);
    assert.equal((await get("users/finn")).eventsCreated, 6);
    await createEvent(db, "finn", form("finn"), NOW);
    await rejectsWith(createEvent(db, "finn", form("finn"), NOW), "resource-exhausted");
  });

  it("concurrent creates can't both take the last slot", async () => {
    const results = await Promise.allSettled([
      createEvent(db, "lena", form("lena"), NOW),
      createEvent(db, "lena", form("lena"), NOW),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const events = await db.collection("events").where("adminId", "==", "lena").get();
    assert.equal(events.size, 1);
  });

  it("a plan without albums metadata allows 1 event (the old rule)", async () => {
    await createEvent(db, "olga", form("olga"), NOW);
    await rejectsWith(createEvent(db, "olga", form("olga"), NOW), "resource-exhausted");
  });

  it("no plan, missing account or bad input are refused", async () => {
    await rejectsWith(createEvent(db, "nora", form("nora"), NOW), "failed-precondition", /Choose a plan/);
    await rejectsWith(createEvent(db, "ghost", form("ghost"), NOW), "failed-precondition");
    await rejectsWith(createEvent(db, "lena", form("lena", {eventName: "  "}), NOW), "invalid-argument");
    await rejectsWith(createEvent(db, "lena", form("lena", {dateOfEvent: "nope"}), NOW), "invalid-argument");
    // Someone else's image, or not one of ours.
    await rejectsWith(createEvent(db, "lena", form("lena", {featureImage: cover("finn")}), NOW), "invalid-argument");
    await rejectsWith(createEvent(db, "lena", form("lena", {featureImage: "https://evil.test/x.jpg"}), NOW), "invalid-argument");
    assert.equal((await db.collection("events").get()).size, 0);
  });

  it("client-sent owner/plan/status fields are ignored", async () => {
    const res = await createEvent(db, "lena", form("lena", {
      adminId: "finn", plan: "Max", amount: 999, siteStatus: "Closed",
      siteCloses: "2099-01-01", createdBy: {id: "finn"},
    }), NOW);
    const event = await get(`events/${res.eventId}`);
    assert.equal(event.adminId, "lena");
    assert.equal(event.plan, "Lite");
    assert.equal(event.amount, 75);
    assert.equal(event.siteStatus, "Live");
    assert.equal(event.createdBy.id, "lena");
  });
});

describe("getEventAllowance", () => {
  it("reports plan, allowed, used and the events", async () => {
    assert.deepEqual(await getEventAllowance(db, "finn"), {
      planId: "flex", planName: "Flex", allowed: 3, used: 0, canCreate: true, events: [],
    });
    const first = await createEvent(db, "finn", form("finn"), NOW);
    const a = await getEventAllowance(db, "finn");
    assert.equal(a.used, 1);
    assert.equal(a.canCreate, true);
    assert.deepEqual(a.events, [{id: first.eventId, eventName: "Our Day", isMainGallery: true}]);
    const none = await getEventAllowance(db, "nora");
    assert.equal(none.allowed, 0);
    assert.equal(none.canCreate, false);
  });
});
