// Emulator tests for functions/stripe.js (the replacement for the
// firestore-stripe-payments extension).
//
//   cd functions && npm test
//
// Stripe itself is faked; webhook signatures are real (stripe-node signs and
// verifies them locally). Uses its own emulator project so it can run in
// parallel with activation.test.js.

const {after, beforeEach, describe, it} = require("node:test");
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const {activatePayment, createCheckout} = require("../activation");
const {
  createStripeClient,
  handleWebhookRequest,
  stripeCheckoutStarter,
  syncCatalog,
} = require("../stripe");

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run via `npm test` (needs the Firestore emulator)");
}

const PROJECT = "demo-guestcam-stripe";
const app = admin.initializeApp({projectId: PROJECT}, "stripe-tests");
const db = app.firestore();

const NOW = new Date("2026-11-23T12:00:00Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const WEBHOOK_SECRET = "whsec_test_secret";
const signer = createStripeClient("sk_test_dummy");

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
const copy = (value) => JSON.parse(JSON.stringify(value));

/** A fake Stripe API holding `state`, with real webhook signing. */
function fakeStripe(state) {
  const find = (map, id) => {
    if (map[id]) return copy(map[id]);
    const err = new Error(`No such object: '${id}'`);
    err.code = "resource_missing";
    err.statusCode = 404;
    throw err;
  };
  return {
    webhooks: signer.webhooks,
    products: {
      retrieve: async (id) => find(state.products, id),
      // Stripe's list() is auto-paginating with `for await`.
      list: () => copy(Object.values(state.products)),
    },
    prices: {
      list: () => copy(Object.values(state.prices)),
      retrieve: async (id, params) => {
        state.priceRetrieves.push({id, params});
        return find(state.prices, id);
      },
    },
    paymentIntents: {retrieve: async (id) => find(state.paymentIntents, id)},
    customers: {
      create: async (params, options) => {
        state.customerCreates.push({params, options});
        return {id: "cus_new", email: params.email || null, livemode: true};
      },
    },
    checkout: {
      sessions: {
        create: async (params, options) => {
          state.sessionCreates.push({params, options});
          return {id: "cs_live_A", url: "https://checkout.stripe.com/c/pay/cs_live_A"};
        },
        listLineItems: async (id) => ({data: copy(state.lineItems[id] || [])}),
      },
    },
  };
}

let state;
let stripe;
const fakeAuth = {
  getUser: async (uid) => ({uid, email: `${uid}@example.test`}),
};

/** Sends a signed webhook request, like Stripe does. */
function deliver(type, object, {secret = WEBHOOK_SECRET, method = "POST"} = {}) {
  const payload = JSON.stringify({
    id: `evt_${type}_${object.id}`,
    object: "event",
    api_version: "2022-11-15",
    created: NOW_S,
    type,
    data: {object},
  });
  const signature = signer.webhooks.generateTestHeaderString({payload, secret});
  return handleWebhookRequest(
    {db, stripe, webhookSecret: WEBHOOK_SECRET},
    {method, rawBody: Buffer.from(payload), signature},
  );
}

const product = (over = {}) => ({
  id: "prod_basic",
  object: "product",
  active: true,
  name: "Basic",
  description: "For small events",
  images: [],
  tax_code: null,
  metadata: {feature_Gallery: "Unlimited photos", NoOfGuests_end: "50", firebaseRole: "basic"},
  ...over,
});
const price = (over = {}) => ({
  id: "price_basic",
  object: "price",
  active: true,
  billing_scheme: "per_unit",
  currency: "cad",
  nickname: null,
  product: "prod_basic",
  recurring: null,
  tax_behavior: "exclusive",
  tiers_mode: null,
  transform_quantity: null,
  type: "one_time",
  unit_amount: 4900,
  metadata: {},
  ...over,
});

beforeEach(async () => {
  await clear();
  state = {
    products: {},
    prices: {},
    paymentIntents: {},
    lineItems: {},
    customerCreates: [],
    sessionCreates: [],
    priceRetrieves: [],
  };
  stripe = fakeStripe(state);
});

describe("webhook request handling", () => {
  it("rejects a bad signature, other methods; ignores unrelated events", async () => {
    const bad = await deliver("product.created", product(), {secret: "whsec_wrong"});
    assert.equal(bad.status, 400);
    assert.equal((await deliver("product.created", product(), {method: "GET"})).status, 405);

    const other = await deliver("invoice.paid", {id: "in_1", object: "invoice"});
    assert.equal(other.status, 200);
    assert.equal(other.result.action, "ignored");
    assert.equal((await db.collection("products").get()).size, 0);
  });
});

describe("product and price sync (same docs as the extension)", () => {
  it("writes the product as Stripe has it now, with stripe_metadata_* fields", async () => {
    state.products.prod_basic = product({name: "Basic (renamed)"});
    // The event payload is older than what Stripe returns now.
    const res = await deliver("product.updated", product());
    assert.equal(res.status, 200);
    assert.deepEqual(await get("products/prod_basic"), {
      active: true,
      name: "Basic (renamed)",
      description: "For small events",
      role: "basic",
      images: [],
      metadata: {feature_Gallery: "Unlimited photos", NoOfGuests_end: "50", firebaseRole: "basic"},
      tax_code: null,
      stripe_metadata_feature_Gallery: "Unlimited photos",
      stripe_metadata_NoOfGuests_end: "50",
    });
  });

  it("merges into existing product docs (keeps fields it doesn't own)", async () => {
    await db.doc("products/prod_basic").set({name: "Old", adminNote: "keep"});
    state.products.prod_basic = product();
    await deliver("product.created", product());
    const doc = await get("products/prod_basic");
    assert.equal(doc.name, "Basic");
    assert.equal(doc.adminNote, "keep");
  });

  it("writes prices under their product", async () => {
    state.prices.price_basic = price({metadata: {note: "launch"}});
    const res = await deliver("price.created", price());
    assert.equal(res.status, 200);
    assert.deepEqual(await get("products/prod_basic/prices/price_basic"), {
      active: true,
      billing_scheme: "per_unit",
      tiers_mode: null,
      tiers: null,
      currency: "cad",
      description: null,
      type: "one_time",
      unit_amount: 4900,
      recurring: null,
      interval: null,
      interval_count: null,
      trial_period_days: null,
      transform_quantity: null,
      tax_behavior: "exclusive",
      metadata: {note: "launch"},
      product: "prod_basic",
      stripe_metadata_note: "launch",
    });
    assert.equal(state.priceRetrieves[0].params, undefined);
  });

  it("expands tiers for tiered prices", async () => {
    state.prices.price_t = price({id: "price_t", billing_scheme: "tiered", tiers: [{up_to: 5}]});
    await deliver("price.updated", price({id: "price_t", billing_scheme: "tiered"}));
    assert.deepEqual(state.priceRetrieves[0].params, {expand: ["tiers"]});
    assert.deepEqual((await get("products/prod_basic/prices/price_t")).tiers, [{up_to: 5}]);
  });

  it("deletes products and prices; skips updates for objects Stripe no longer has", async () => {
    await db.doc("products/prod_basic").set({name: "Basic"});
    await db.doc("products/prod_basic/prices/price_basic").set({unit_amount: 4900});

    assert.equal((await deliver("price.deleted", price())).status, 200);
    assert.equal(await get("products/prod_basic/prices/price_basic"), undefined);
    assert.equal((await deliver("product.deleted", product())).status, 200);
    assert.equal(await get("products/prod_basic"), undefined);

    const late = await deliver("product.updated", product({id: "prod_gone"}));
    assert.equal(late.status, 200);
    assert.equal(late.result.reason, "deleted");
    assert.equal(await get("products/prod_gone"), undefined);
  });
});

describe("customers and checkout sessions", () => {
  beforeEach(async () => {
    await Promise.all([
      db.doc("users/alice").set({role: "owner", planId: null, subscriptionStatus: null}),
      db.doc("products/basic").set({active: true, name: "Basic"}),
      db.doc("products/basic/prices/p1").set({unit_amount: 4900, currency: "cad"}),
    ]);
  });

  const start = () => stripeCheckoutStarter({db, stripe, auth: fakeAuth});
  const checkout = (uid, data) =>
    createCheckout(db, uid, data, NOW, "https://guestpov.ca", start());

  it("creates the Stripe customer once, like the extension's customer record", async () => {
    await checkout("alice", {planId: "basic"});
    assert.equal(state.customerCreates.length, 1);
    assert.deepEqual(state.customerCreates[0].params, {
      metadata: {firebaseUID: "alice"},
      email: "alice@example.test",
    });
    assert.deepEqual(state.customerCreates[0].options, {idempotencyKey: "customer-alice"});
    assert.deepEqual(await get("customers/alice"), {
      email: "alice@example.test",
      stripeId: "cus_new",
      stripeLink: "https://dashboard.stripe.com/customers/cus_new",
    });

    await checkout("alice", {planId: "basic"});
    assert.equal(state.customerCreates.length, 1); // reused
    assert.equal(state.sessionCreates[1].params.customer, "cus_new");
  });

  it("reuses a customer the extension created earlier", async () => {
    await db.doc("customers/alice").set({stripeId: "cus_old", email: "a@x.test"});
    await checkout("alice", {planId: "basic"});
    assert.equal(state.customerCreates.length, 0);
    assert.equal(state.sessionCreates[0].params.customer, "cus_old");
  });

  it("creates the Checkout with the extension's parameters", async () => {
    const res = await checkout("alice", {planId: "basic", affiliateCode: "friend"});
    const {params, options} = state.sessionCreates[0];
    assert.deepEqual(options, {idempotencyKey: res.sessionId});
    assert.deepEqual(params, {
      customer: "cus_new",
      mode: "payment",
      line_items: [{
        price_data: {currency: "cad", product_data: {name: "Basic"}, unit_amount: 4900},
        quantity: 1,
      }],
      success_url: `https://guestpov.ca/success?session_id=${res.sessionId}`,
      cancel_url: "https://guestpov.ca/cancel",
      billing_address_collection: "required",
      customer_update: {name: "auto", address: "auto", shipping: "auto"},
      automatic_tax: {enabled: true},
      payment_intent_data: {
        metadata: {
          checkoutSessionId: res.sessionId,
          userId: "alice",
          planId: "basic",
          planName: "Basic",
          chargedAmount: "49.00",
          couponCode: "",
          affiliateCode: "FRIEND",
          referralDiscount: "",
          upgrade: "false",
          oldPlanId: "",
        },
      },
      allow_promotion_codes: false,
      locale: "auto",
    });
    const session = await get(`customers/alice/checkout_sessions/${res.sessionId}`);
    assert.equal(session.url, "https://checkout.stripe.com/c/pay/cs_live_A");
    assert.equal(session.sessionId, "cs_live_A");
  });
});

describe("payments: webhook → customers/{uid}/payments → activation", () => {
  beforeEach(async () => {
    await Promise.all([
      db.doc("users/alice").set({role: "owner", planId: null, subscriptionStatus: null}),
      db.doc("products/basic").set({active: true, name: "Basic"}),
      db.doc("products/basic/prices/p1").set({unit_amount: 4900, currency: "cad"}),
    ]);
  });

  const paymentIntent = (metadata, over = {}) => ({
    id: "pi_live_1",
    object: "payment_intent",
    amount: 5145,
    amount_received: 5145,
    currency: "cad",
    created: NOW_S - 60,
    customer: "cus_new",
    status: "succeeded",
    latest_charge: "ch_1",
    metadata,
    ...over,
  });

  it("end to end: checkout, Stripe charges with tax, webhook writes the payment, plan activates", async () => {
    const {sessionId} = await createCheckout(
      db, "alice", {planId: "basic"}, NOW, "https://guestpov.ca",
      stripeCheckoutStarter({db, stripe, auth: fakeAuth}),
    );
    const metadata = state.sessionCreates[0].params.payment_intent_data.metadata;

    // What Stripe would have after the customer pays (5% tax on top).
    state.paymentIntents.pi_live_1 = paymentIntent(metadata);
    state.lineItems.cs_live_A = [{
      id: "li_1", object: "item", amount_total: 5145, currency: "cad",
      description: "Basic", quantity: 1,
      price: {id: "price_adhoc", object: "price", product: "prod_adhoc", unit_amount: 4900},
    }];
    const res = await deliver("checkout.session.completed", {
      id: "cs_live_A", object: "checkout.session", mode: "payment",
      payment_intent: "pi_live_1", customer: "cus_new",
    });
    assert.equal(res.status, 200);
    assert.equal(res.result.uid, "alice");

    const doc = await get("customers/alice/payments/pi_live_1");
    assert.equal(doc.status, "succeeded");
    assert.equal(doc.amount_received, 5145);
    assert.equal(doc.currency, "cad");
    assert.equal(doc.created, NOW_S - 60);
    assert.equal(doc.metadata.checkoutSessionId, sessionId);
    assert.equal(doc.items[0].price.id, "price_adhoc");
    assert.equal(doc.prices[0].path, "products/prod_adhoc/prices/price_adhoc");

    // What activatePlanOnPayment does with that write.
    const activation = await activatePayment(db, admin, "alice", "pi_live_1", doc, NOW);
    assert.equal(activation.status, "activated");
    assert.equal(activation.source, "quote");
    const user = await get("users/alice");
    assert.equal(user.planId, "basic");
    assert.equal(user.subscriptionStatus, "active");

    // payment_intent.succeeded for the same payment merges into the same doc.
    assert.equal((await deliver("payment_intent.succeeded", paymentIntent(metadata))).status, 200);
    const again = await get("customers/alice/payments/pi_live_1");
    assert.equal(again.items.length, 1);
    assert.equal(again.status, "succeeded");
  });

  it("writes the payment as Stripe has it now, not as the (late) event says", async () => {
    await db.doc("customers/alice").set({stripeId: "cus_new"});
    state.paymentIntents.pi_live_1 = paymentIntent({});
    const res = await deliver("payment_intent.processing", paymentIntent({}, {status: "processing"}));
    assert.equal(res.status, 200);
    assert.equal((await get("customers/alice/payments/pi_live_1")).status, "succeeded");
  });

  it("an unknown customer answers 500 so Stripe retries; nothing is written", async () => {
    state.paymentIntents.pi_live_1 = paymentIntent({}, {customer: "cus_unknown"});
    const res = await deliver("payment_intent.succeeded", paymentIntent({}));
    assert.equal(res.status, 500);
    assert.match(res.error.message, /found 0/);
    assert.equal((await db.collectionGroup("payments").get()).size, 0);
  });

  it("a Stripe API failure answers 500 too", async () => {
    await db.doc("customers/alice").set({stripeId: "cus_new"});
    const res = await deliver("payment_intent.succeeded", paymentIntent({})); // not in state
    assert.equal(res.status, 500);
  });

  it("skips subscription checkouts", async () => {
    const res = await deliver("checkout.session.completed", {
      id: "cs_sub", object: "checkout.session", mode: "subscription", subscription: "sub_1",
    });
    assert.equal(res.status, 200);
    assert.equal(res.result.action, "skipped");
  });
});

describe("sync replaces Stripe-owned fields (deleted metadata keys disappear)", () => {
  it("a metadata key removed in Stripe is removed here; other fields stay", async () => {
    await db.doc("products/prod_basic").set({
      name: "Old", adminNote: "keep",
      metadata: {"Main Gallery  ": "1", "feature_12 Months upload": "1"},
      "stripe_metadata_Main Gallery  ": "1",
      "stripe_metadata_feature_12 Months upload": "1",
    });
    state.products.prod_basic = product({metadata: {albums: "2", feature_1: "Main Gallery + 2 Albums"}});
    assert.equal((await deliver("product.updated", product())).status, 200);
    const doc = await get("products/prod_basic");
    assert.deepEqual(doc.metadata, {albums: "2", feature_1: "Main Gallery + 2 Albums"});
    assert.equal(doc.stripe_metadata_albums, "2");
    assert.equal(doc["stripe_metadata_Main Gallery  "], undefined);
    assert.equal(doc["stripe_metadata_feature_12 Months upload"], undefined);
    assert.equal(doc.adminNote, "keep");
    assert.equal(doc.name, "Basic");
  });

  it("metadata keys with dots are written as plain keys", async () => {
    state.products.prod_basic = product({metadata: {"v1.2": "yes", feature_1: "A"}});
    assert.equal((await deliver("product.updated", product())).status, 200);
    const doc = await get("products/prod_basic");
    assert.deepEqual(doc.metadata, {"v1.2": "yes", feature_1: "A"});
    assert.equal(doc["stripe_metadata_v1.2"], "yes");
  });

  it("price metadata is replaced the same way", async () => {
    await db.doc("products/prod_basic/prices/price_basic").set({
      unit_amount: 100, metadata: {old: "x"}, stripe_metadata_old: "x",
    });
    state.prices.price_basic = price({metadata: {}});
    await deliver("price.updated", price());
    const doc = await get("products/prod_basic/prices/price_basic");
    assert.deepEqual(doc.metadata, {});
    assert.equal(doc.stripe_metadata_old, undefined);
    assert.equal(doc.unit_amount, 4900);
  });

  it("syncCatalog re-reads every product and price from Stripe", async () => {
    await db.doc("products/prod_basic").set({metadata: {stale: "1"}, stripe_metadata_stale: "1"});
    await db.doc("products/demo").set({name: "Free Demo", active: true, note: "edited"}); // not from Stripe: kept
    state.products.prod_basic = product({metadata: {albums: "0"}});
    state.products.prod_max = product({id: "prod_max", name: "Max", metadata: {albums: "5"}});
    state.prices.price_basic = price();
    state.prices.price_max = price({id: "price_max", product: "prod_max", unit_amount: 16500});
    const res = await syncCatalog(db, stripe);
    assert.deepEqual(res, {products: 2, prices: 2, demoEvents: 0});
    assert.deepEqual((await get("products/prod_basic")).metadata, {albums: "0"});
    assert.equal((await get("products/prod_basic")).stripe_metadata_stale, undefined);
    assert.equal((await get("products/prod_max")).name, "Max");
    assert.equal((await get("products/prod_max/prices/price_max")).unit_amount, 16500);
    assert.equal((await get("products/demo")).note, "edited");
    assert.equal((await get("products/demo")).metadata.limit_photos, "10");
  });

  it("syncCatalog brings demo events up to the current demo limits", async () => {
    state.products.prod_basic = product();
    await db.doc("events/old_demo").set({adminId: "a", demoLimits: {photos: 3, videos: 1, messages: 1}});
    await db.doc("events/new_demo").set({adminId: "b", demoLimits: {photos: 10, videos: 2, messages: 2}});
    await db.doc("events/paid").set({adminId: "c", eventName: "Paid"});
    const res = await syncCatalog(db, stripe);
    assert.equal(res.demoEvents, 1);
    assert.deepEqual((await get("events/old_demo")).demoLimits, {photos: 10, videos: 2, messages: 2});
    assert.equal((await get("events/paid")).demoLimits, undefined);
  });

  it("syncCatalog creates the Free Demo plan record if it's missing", async () => {
    state.products.prod_basic = product();
    await syncCatalog(db, stripe);
    const demo = await get("products/demo");
    assert.equal(demo.name, "Free Demo");
    assert.equal(demo.active, true);
    assert.equal(demo.metadata.limit_photos, "10");
  });
});
