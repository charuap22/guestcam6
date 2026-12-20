// Emulator tests for functions/demo.js (Free Demo plan and its limits).
//
//   cd functions && npm test

const {after, beforeEach, describe, it} = require("node:test");
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const {
  DEMO_PRODUCT,
  activateDemoPlan,
  clearDemoOnUpgrade,
  demoLimitsFrom,
  enforceDemoLimit,
  setDemoLimits,
} = require("../demo");
const {createEvent, getEventAllowance} = require("../events");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run via `npm test` (needs the Firestore emulator)");
}

const PROJECT = "demo-guestcam-demo";
const app = admin.initializeApp({projectId: PROJECT}, "demo-tests");
const db = app.firestore();
const NOW = new Date("2026-12-03T12:00:00Z");
const BUCKET = "b.appspot.com";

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
const fileUrl = (path) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`;
const rejectsWith = (promise, code, message) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.code, code);
    if (message) assert.match(err.message, message);
    return true;
  });

let deletedFiles;
const deps = () => ({
  db,
  bucketName: BUCKET,
  deleteStorageFile: async (path) => {
    deletedFiles.push(path);
  },
});

beforeEach(async () => {
  await clear();
  deletedFiles = [];
  await Promise.all([
    db.doc("users/dana").set({displayName: "Dana", planId: null}),
    db.doc("users/paid").set({displayName: "Pat", planId: "lite"}),
    db.doc("products/lite").set({name: "Lite", active: true, metadata: {albums: "0"}}),
  ]);
});

describe("activateDemoPlan", () => {
  it("starts the Free Demo: plan fields, a $0 'demo' purchase, and the demo product", async () => {
    assert.deepEqual(await activateDemoPlan(db, "dana", NOW), {planId: "demo", planName: "Free Demo"});
    const user = await get("users/dana");
    assert.equal(user.planId, "demo");
    assert.equal(user.subscriptionStatus, "active");
    assert.equal(user.demo, true);
    assert.equal(user.price, 0);
    assert.equal(user.subscriptionEndDate, null);
    const purchase = await get("customers/dana/purchases/demo");
    assert.equal(purchase.status, "demo");
    assert.equal(purchase.price, 0);
    const product = await get("products/demo");
    assert.equal(product.name, "Free Demo");
    assert.deepEqual(demoLimitsFrom(product), {photos: 10, videos: 2, messages: 2});
  });

  it("only once per account, never over a real plan", async () => {
    await activateDemoPlan(db, "dana", NOW);
    await rejectsWith(activateDemoPlan(db, "dana", NOW), "failed-precondition", /already on the free demo/);
    await rejectsWith(activateDemoPlan(db, "paid", NOW), "failed-precondition", /already have a plan/);
    // Someone who used the demo and later had their plan removed can't restart it.
    await db.doc("users/dana").update({planId: null});
    await rejectsWith(activateDemoPlan(db, "dana", NOW), "failed-precondition", /only be used once/);
    await rejectsWith(activateDemoPlan(db, "ghost", NOW), "failed-precondition");
  });

  it("keeps an admin-edited demo product (limits, name) as it is", async () => {
    await db.doc("products/demo").set({name: "Try it", active: true, metadata: {limit_photos: "5", albums: "0"}});
    await activateDemoPlan(db, "dana", NOW);
    assert.equal((await get("users/dana")).planName, "Try it");
    assert.deepEqual(demoLimitsFrom(await get("products/demo")), {photos: 5, videos: 2, messages: 2});
  });
});

describe("demo events and upload limits", () => {
  const coverUrl = fileUrl("featureImages/dana/c.jpg");
  const newEvent = () => createEvent(db, "dana", {
    eventName: "Trying", dateOfEvent: "2027-01-01", featureImage: coverUrl,
  }, NOW);

  it("a demo customer gets 1 event, carrying the demo limits", async () => {
    await activateDemoPlan(db, "dana", NOW);
    const {eventId} = await newEvent();
    assert.deepEqual((await get(`events/${eventId}`)).demoLimits, {photos: 10, videos: 2, messages: 2});
    assert.equal((await getEventAllowance(db, "dana")).canCreate, false);
    await rejectsWith(newEvent(), "resource-exhausted");
  });

  it("the 11th photo, 3rd video and 3rd message are removed (with their files); earlier ones stay", async () => {
    await activateDemoPlan(db, "dana", NOW);
    const {eventId} = await newEvent();
    const add = async (name, id, data) => {
      await db.doc(`${name}/${id}`).set({eventId, ...data});
      return enforceDemoLimit(deps(), name, await db.doc(`${name}/${id}`).get());
    };
    for (let i = 1; i <= 10; i++) {
      assert.equal((await add("gallery", `p${i}`, {url: fileUrl(`guestbook/${eventId}/images/${i}.jpg`)})).status, "within");
    }
    const eleventh = await add("gallery", "p11", {url: fileUrl(`guestbook/${eventId}/images/11.jpg`)});
    assert.equal(eleventh.status, "removed");
    assert.equal(await get("gallery/p11"), undefined);
    assert.ok(await get("gallery/p10"));
    assert.deepEqual(deletedFiles, [`guestbook/${eventId}/images/11.jpg`]);

    for (const v of ["a", "b"]) {
      assert.equal((await add("videos", `v${v}`, {url: fileUrl(`guestbook/${eventId}/videos/${v}.mov`)})).status, "within");
    }
    assert.equal((await add("videos", "v2", {
      url: fileUrl(`guestbook/${eventId}/videos/c.mov`),
      thumbUrl: fileUrl(`thumbnails/${eventId}/c.jpg`),
    })).status, "removed");
    assert.equal(await get("videos/v2"), undefined);

    assert.equal((await add("guestbook", "m1", {type: "text", content: "Hi"})).status, "within");
    assert.equal((await add("guestbook", "m1b", {type: "text", content: "Hello"})).status, "within");
    assert.equal((await add("guestbook", "m2", {type: "text", content: "Again"})).status, "removed");
    assert.equal(await get("guestbook/m2"), undefined);
  });

  it("a guestbook message the host deleted frees the slot", async () => {
    await activateDemoPlan(db, "dana", NOW);
    const {eventId} = await newEvent();
    await db.doc("guestbook/m1").set({eventId, type: "text", content: "Hi", deleted: true});
    await db.doc("guestbook/m2").set({eventId, type: "text", content: "Again"});
    const res = await enforceDemoLimit(deps(), "guestbook", await db.doc("guestbook/m2").get());
    assert.equal(res.status, "within");
    assert.ok(await get("guestbook/m2"));
  });

  it("events without demoLimits are never touched", async () => {
    await db.doc("events/normal").set({adminId: "paid", eventName: "Paid"});
    for (let i = 1; i <= 5; i++) {
      await db.doc(`gallery/n${i}`).set({eventId: "normal", url: "x"});
      const res = await enforceDemoLimit(deps(), "gallery", await db.doc(`gallery/n${i}`).get());
      assert.equal(res.status, "not-demo");
    }
    assert.equal((await db.collection("gallery").get()).size, 5);
  });

  it("upgrading from the demo lifts the limits on their events", async () => {
    await activateDemoPlan(db, "dana", NOW);
    const {eventId} = await newEvent();
    const before = await get("users/dana");
    // The demo event never closes...
    const demoEvent = await get(`events/${eventId}`);
    assert.equal(demoEvent.uploadsCloseAt, null);
    assert.equal(demoEvent.siteCloses, null);
    await db.doc("products/lite").set({
      name: "Lite", metadata: {upload_months: "12", download_months: "24"},
    }, {merge: true});
    await db.doc("users/dana").update({planId: "lite", planName: "Lite"});
    const after = await get("users/dana");
    const upgradedAt = new Date("2027-01-15T00:00:00Z");
    assert.equal(await clearDemoOnUpgrade(db, "dana", before, after, upgradedAt), 1);
    const upgraded = await get(`events/${eventId}`);
    assert.equal(upgraded.demoLimits, undefined);
    // ...until the upgrade: then the new plan's windows, from that day.
    assert.equal(upgraded.uploadsCloseAt.toDate().toISOString(), "2028-01-15T00:00:00.000Z");
    assert.equal(upgraded.siteCloses.toDate().toISOString(), "2029-01-15T00:00:00.000Z");
    assert.equal((await get("users/dana")).demo, false);
    // Other user-doc changes do nothing.
    assert.equal(await clearDemoOnUpgrade(db, "dana", after, {...after, displayName: "D"}), -1);
    assert.equal(await clearDemoOnUpgrade(db, "dana", before, before), -1);
  });
});

describe("admin: setDemoLimits", () => {
  it("saves the limits and pricing line, and updates every demo event", async () => {
    await db.doc("products/demo").set({...DEMO_PRODUCT, note: "kept"});
    await db.doc("events/d1").set({adminId: "a", demoLimits: {photos: 3, videos: 1, messages: 1}});
    await db.doc("events/d2").set({adminId: "b", demoLimits: {photos: 20, videos: 1, messages: 5}});
    await db.doc("events/paid").set({adminId: "c", eventName: "Paid"});
    const res = await setDemoLimits(db, {photos: 20, videos: 1, messages: 5});
    assert.deepEqual(res, {limits: {photos: 20, videos: 1, messages: 5}, demoEvents: 1});
    const product = await get("products/demo");
    assert.deepEqual(demoLimitsFrom(product), {photos: 20, videos: 1, messages: 5});
    assert.equal(product.metadata.feature_2, "Up to 20 photos, 1 video and 5 guestbook messages");
    assert.equal(product.metadata.feature_1, DEMO_PRODUCT.metadata.feature_1);
    assert.equal(product.note, "kept");
    assert.deepEqual((await get("events/d1")).demoLimits, {photos: 20, videos: 1, messages: 5});
    assert.equal((await get("events/paid")).demoLimits, undefined);
  });

  it("creates products/demo when missing", async () => {
    await setDemoLimits(db, {photos: 4, videos: 0, messages: 1});
    const product = await get("products/demo");
    assert.equal(product.name, "Free Demo");
    assert.equal(product.metadata.feature_2, "Up to 4 photos, 0 videos and 1 guestbook message");
  });

  it("rejects anything but whole numbers from 0 to 1000", async () => {
    for (const bad of [{photos: -1, videos: 1, messages: 1}, {photos: 2.5, videos: 1, messages: 1},
      {photos: 1, videos: "x", messages: 1}, {photos: 1, videos: 1}, {photos: 1001, videos: 1, messages: 1}]) {
      await rejectsWith(setDemoLimits(db, bad), "invalid-argument");
    }
    assert.equal(await get("products/demo"), undefined);
  });
});
