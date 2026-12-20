import { test } from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { createDesignPaymentHandlers, isPaidDesignPurchase } from './designPayments.js';

// Ovi testovi provjeravaju plaćeni način; besplatni ima svoj test na kraju
process.env.PLUS_FREE = 'false';

const accountId = '507f1f77bcf86cd799439011';
const priceId = 'price_test_design';
const now = 1766120000000;
const webhookSecret = 'whsec_local_test_only';
const webhookSdk = new Stripe('sk_test_local_only').webhooks;

function fixtureSession(attempt, overrides = {}) {
  return {
    id: 'cs_test_design', mode: 'payment', status: 'open', payment_status: 'unpaid',
    currency: 'eur', amount_total: 599, livemode: false, client_reference_id: accountId,
    metadata: { product: 'transitly-minimal-design', accountId, attemptId: attempt.id },
    line_items: { data: [{ quantity: 1, price: { id: priceId } }], has_more: false },
    url: 'https://checkout.stripe.com/c/pay/cs_test_design', ...overrides
  };
}

function getField(record, key) {
  return key.split('.').reduce((value, part) => value?.[part], record);
}

function matches(record, query) {
  return Object.entries(query).every(([key, value]) => {
    if (key === '$or') return value.some(item => matches(record, item));
    const actual = getField(record, key);
    if (value?.$in) return value.$in.includes(actual);
    return value === null ? actual == null : actual === value;
  });
}

function setField(record, key, value) {
  const segments = key.split('.');
  const last = segments.pop();
  const target = segments.reduce((parent, part) => parent[part], record);
  target[last] = structuredClone(value);
}

function harness({ interrupted = false, beforeStore = null } = {}) {
  const record = { _id: accountId, email: 'preview@example.test', emailVerified: true, premiumDesignPurchasedAt: null, premiumDesignCheckoutAttempt: null };
  const writes = [];
  const sessions = new Map();
  const requests = [];
  const users = {
    findById(id) { return { select() { return this; }, async lean() { return id === record._id ? structuredClone(record) : null; } }; },
    async updateOne(query, update) {
      if (!matches(record, query)) return { matchedCount: 0 };
      for (const [key, value] of Object.entries(update.$set)) setField(record, key, value);
      writes.push(structuredClone(update.$set));
      return { matchedCount: 1 };
    }
  };
  const stripe = {
    prices: { async retrieve() { return { id: priceId, active: true, type: 'one_time', currency: 'eur', unit_amount: 599, livemode: false }; } },
    checkout: { sessions: {
      async retrieve(id) { return structuredClone(sessions.get(id)); },
      async create(params, options) {
        assert.ok(record.premiumDesignCheckoutAttempt, 'attempt must be saved before Stripe is called');
        const prior = requests.find(request => request.key === options.idempotencyKey);
        requests.push({ params: structuredClone(params), key: options.idempotencyKey });
        if (prior) {
          assert.deepEqual(params, prior.params);
          return structuredClone(sessions.get(prior.sessionId));
        }
        const id = 'cs_test_' + requests.length;
        const session = fixtureSession(record.premiumDesignCheckoutAttempt, { id });
        requests.at(-1).sessionId = id;
        sessions.set(id, session);
        if (beforeStore) await beforeStore(session);
        if (interrupted) { interrupted = false; throw new Error('simulated timeout'); }
        return structuredClone(session);
      }
    } },
    webhooks: webhookSdk
  };
  const config = { stripe, priceId, origin: 'http://localhost:4328', webhookSecret, liveMode: false };
  const handlers = createDesignPaymentHandlers({ getConfig: () => config, users, authEnabled: () => true, now: () => now });
  return { record, writes, sessions, requests, handlers };
}

function response() {
  return { code: 200, body: undefined, status(code) { this.code = code; return this; }, sendStatus(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

async function checkout(h) {
  const res = response();
  await h.handlers.createDesignCheckout({ session: { userId: accountId }, get: () => 'http://localhost:4328' }, res);
  return res;
}

async function webhook(h, session, type = 'checkout.session.completed', signature = null) {
  const payload = JSON.stringify({ id: 'evt_test_design', type, data: { object: session } });
  const header = signature ?? webhookSdk.generateTestHeaderString({ payload, secret: webhookSecret });
  const res = response();
  await h.handlers.stripeDesignWebhook({ body: Buffer.from(payload), get: () => header }, res, error => { throw error; });
  return res;
}

test('paid purchase requires matching account, attempt, price, amount, currency and mode', () => {
  const attempt = { id: 'attempt1', liveMode: false, priceId, sessionId: 'cs_test_design' };
  const paid = fixtureSession(attempt, { payment_status: 'paid', status: 'complete' });
  assert.equal(isPaidDesignPurchase(paid, attempt), true);
  for (const change of [
    { mode: 'subscription' }, { payment_status: 'unpaid' }, { amount_total: 1 }, { currency: 'usd' }, { livemode: true },
    { metadata: { ...paid.metadata, attemptId: 'different' } },
    { metadata: { ...paid.metadata, accountId: '507f1f77bcf86cd799439012' } },
    { line_items: { data: [{ quantity: 2, price: { id: priceId } }] } },
    { line_items: { data: [{ quantity: 1, price: { id: 'price_wrong' } }] } },
    { id: 'cs_test_other' }
  ]) assert.equal(isPaidDesignPurchase({ ...paid, ...change }, attempt), false);
});

test('retry after an unknown creation result uses the same durable attempt and price', async () => {
  const h = harness({ interrupted: true });
  await assert.rejects(checkout(h), /simulated timeout/);
  const attempt = structuredClone(h.record.premiumDesignCheckoutAttempt);
  assert.equal(attempt.sessionId, null);
  const result = await checkout(h);
  assert.match(result.body.url, /^https:\/\/checkout.stripe.com/);
  assert.equal(h.record.premiumDesignCheckoutAttempt.id, attempt.id);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[0].key, h.requests[1].key);
  assert.deepEqual(h.requests[1].params.line_items, [{ price: priceId, quantity: 1 }]);
  assert.deepEqual(h.requests[1].params.allowed_payment_method_types, ['card']);
  assert.deepEqual(JSON.parse(attempt.requestJson), h.requests[1].params);
  assert.equal(h.sessions.size, 1);
});

test('paid webhook unlocks once, duplicate webhook and newer checkout request do not charge again', async () => {
  const h = harness();
  await checkout(h);
  const session = h.sessions.get(h.record.premiumDesignCheckoutAttempt.sessionId);
  assert.equal((await webhook(h, session)).code, 200);
  assert.equal(h.record.premiumDesignPurchasedAt, null);
  session.payment_status = 'paid';
  session.status = 'complete';
  assert.equal((await webhook(h, session)).code, 200);
  const purchasedAt = h.record.premiumDesignPurchasedAt;
  assert.ok(purchasedAt);
  assert.equal((await webhook(h, session)).code, 200);
  assert.equal(h.record.premiumDesignPurchasedAt, purchasedAt);
  assert.deepEqual((await checkout(h)).body, { unlocked: true });
  assert.equal(h.requests.length, 1);
});

test('webhook before checkout save attaches session and returns unlocked rather than another checkout', async () => {
  let h;
  h = harness({ beforeStore: async session => {
    session.payment_status = 'paid';
    session.status = 'complete';
    assert.equal(h.record.premiumDesignCheckoutAttempt.sessionId, null);
    assert.equal((await webhook(h, session)).code, 200);
  } });
  assert.deepEqual((await checkout(h)).body, { unlocked: true });
  assert.equal(h.record.premiumDesignPaymentId, h.record.premiumDesignCheckoutAttempt.sessionId);
});

test('old expired webhook cannot change the active replacement attempt and invalid signatures are rejected', async () => {
  const h = harness();
  await checkout(h);
  const old = h.sessions.get(h.record.premiumDesignCheckoutAttempt.sessionId);
  old.status = 'expired';
  assert.equal((await webhook(h, old, 'checkout.session.expired')).code, 200);
  await checkout(h);
  const active = h.record.premiumDesignCheckoutAttempt.id;
  assert.notEqual(active, old.metadata.attemptId);
  assert.equal((await webhook(h, old, 'checkout.session.expired')).code, 200);
  assert.equal(h.record.premiumDesignCheckoutAttempt.id, active);
  const current = h.sessions.get(h.record.premiumDesignCheckoutAttempt.sessionId);
  current.payment_status = 'paid';
  assert.equal((await webhook(h, current, 'checkout.session.completed', 'invalid')).code, 400);
  assert.equal(h.record.premiumDesignPurchasedAt, null);
});

test('MongoDB persists the reserved attempt and exactly one entitlement', { skip: !process.env.TEST_MONGODB_URI && 'set TEST_MONGODB_URI to a local test server' }, async () => {
  const { default: mongoose } = await import('mongoose');
  const { default: User } = await import('../models/User.js');
  const { randomUUID } = await import('node:crypto');
  const dbName = 'transitly_design_test_' + randomUUID().replaceAll('-', '');
  await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName });
  try {
    await User.create({ _id: accountId, email: 'preview@example.test', passwordHash: 'local-test-only', emailVerified: true });
    const h = harness();
    const sessions = new Map();
    const requests = new Map();
    const stripe = {
      prices: { async retrieve() { return { id: priceId, active: true, type: 'one_time', currency: 'eur', unit_amount: 599, livemode: false }; } },
      checkout: { sessions: {
        async retrieve(id) { return structuredClone(sessions.get(id)); },
        async create(params, options) {
          const saved = await User.findById(accountId).select('+premiumDesignCheckoutAttempt').lean();
          assert.equal(saved.premiumDesignCheckoutAttempt.id, params.metadata.attemptId);
          if (!requests.has(options.idempotencyKey)) {
            const session = fixtureSession(saved.premiumDesignCheckoutAttempt);
            sessions.set(session.id, session);
            requests.set(options.idempotencyKey, session);
          }
          return structuredClone(requests.get(options.idempotencyKey));
        }
      } },
      webhooks: webhookSdk
    };
    h.handlers = createDesignPaymentHandlers({
      getConfig: () => ({ stripe, priceId, origin: 'http://localhost:4328', webhookSecret, liveMode: false }),
      authEnabled: () => true, now: () => now
    });
    const [first, second] = await Promise.all([checkout(h), checkout(h)]);
    assert.equal(first.body.url, second.body.url);
    assert.equal(requests.size, 1);
    const session = sessions.get('cs_test_design');
    session.payment_status = 'paid';
    session.status = 'complete';
    await Promise.all([webhook(h, session), webhook(h, session)]);
    const paid = await User.findById(accountId).select('+premiumDesignPurchasedAt +premiumDesignPaymentId +premiumDesignCheckoutAttempt').lean();
    assert.equal(paid.premiumDesignPurchasedAt.getTime(), now);
    assert.equal(paid.premiumDesignPaymentId, session.id);
    assert.equal(paid.premiumDesignCheckoutAttempt.status, 'paid');
    assert.deepEqual((await checkout(h)).body, { unlocked: true });
    assert.equal(requests.size, 1);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('while Plus is free everyone is unlocked and no checkout can start', async () => {
  process.env.PLUS_FREE = '';
  try {
    const handlers = createDesignPaymentHandlers({ getConfig: () => { throw new Error('Stripe must not be used'); }, users: {}, authEnabled: () => true });
    const access = response();
    await handlers.designAccess({ session: {}, get: () => undefined, query: {} }, access);
    assert.deepEqual(access.body, { unlocked: true, free: true, checkoutEnabled: false, checkoutStatus: null });
    const purchase = response();
    await handlers.createDesignCheckout({ session: { userId: accountId }, get: () => 'http://localhost:4328' }, purchase);
    assert.equal(purchase.code, 503);
  } finally { process.env.PLUS_FREE = 'false'; }
});
