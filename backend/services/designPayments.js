import Stripe from 'stripe';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import User from '../models/User.js';
import { isNativeAppOrigin } from '../config/origins.js';
import { isAuthenticationEnabled } from '../config/runtimeSettings.js';

const amount = 599;
// Plus (i novi dizajn) besplatni su svima dok se na poslužitelju ne postavi PLUS_FREE=false
export const plusFree = () => process.env.PLUS_FREE !== 'false';
const product = 'transitly-minimal-design';
const retryWindow = 23 * 60 * 60 * 1000;
const expand = ['line_items', 'payment_intent'];
const userFields = 'email emailVerified +premiumDesignPurchasedAt +premiumDesignCheckoutAttempt';

function paymentConfiguration() {
  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_DESIGN_PRICE_ID, APP_BASE_URL, NODE_ENV } = process.env;
  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET || !STRIPE_DESIGN_PRICE_ID?.startsWith('price_') || !APP_BASE_URL) return null;
  const liveMode = /^(sk|rk)_live_/.test(STRIPE_SECRET_KEY);
  const testMode = /^(sk|rk)_test_/.test(STRIPE_SECRET_KEY);
  if (NODE_ENV === 'development' ? !testMode : !liveMode) return null;
  try {
    const base = new URL(APP_BASE_URL);
    const loopback = NODE_ENV === 'development' && base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname);
    if ((!loopback && base.protocol !== 'https:') || base.username || base.password) return null;
    return {
      stripe: new Stripe(STRIPE_SECRET_KEY), webhookSecret: STRIPE_WEBHOOK_SECRET,
      priceId: STRIPE_DESIGN_PRICE_ID, origin: base.origin, liveMode
    };
  } catch { return null; }
}

function validPrice(price, config) {
  return price.id === config.priceId && price.active === true && price.type === 'one_time' &&
    price.currency === 'eur' && price.unit_amount === amount && price.livemode === config.liveMode;
}

function matchesAttempt(session, accountId, attempt) {
  const items = session?.line_items;
  const item = items?.data?.[0];
  return session?.mode === 'payment' && session.currency === 'eur' && session.amount_total === amount &&
    session.metadata?.product === product && session.metadata?.accountId === accountId &&
    session.metadata?.attemptId === attempt.id && session.client_reference_id === accountId &&
    mongoose.isObjectIdOrHexString(accountId) && session.livemode === attempt.liveMode &&
    (!attempt.sessionId || attempt.sessionId === session.id) &&
    items?.data?.length === 1 && !items.has_more && item?.quantity === 1 && item.price?.id === attempt.priceId;
}

export function isPaidDesignPurchase(session, attempt) {
  return Boolean(attempt && matchesAttempt(session, session?.client_reference_id, attempt) && session.payment_status === 'paid');
}

function sessionStatus(session) {
  if (session.payment_status === 'paid') return 'paid';
  if (session.status === 'expired') return 'expired';
  if (session.status === 'complete') {
    return ['canceled', 'requires_payment_method'].includes(session.payment_intent?.status) ? 'failed' : 'processing';
  }
  return 'open';
}

function checkoutParameters(accountId, attempt) {
  return {
    mode: 'payment', ui_mode: 'hosted_page', allowed_payment_method_types: ['card'],
    customer_email: attempt.email, client_reference_id: accountId,
    metadata: { product, accountId, attemptId: attempt.id },
    line_items: [{ price: attempt.priceId, quantity: 1 }],
    success_url: attempt.origin + '/?design-purchase=complete',
    cancel_url: attempt.origin + '/?design-purchase=cancelled',
    expand
  };
}

export function createDesignPaymentHandlers({ getConfig = paymentConfiguration, users = User, authEnabled = isAuthenticationEnabled, now = Date.now } = {}) {
  const readUser = id => users.findById(id).select(userFields).lean();
  const unlocked = user => Boolean(user?.emailVerified && user.premiumDesignPurchasedAt);

  async function saveSession(user, session) {
    const accountId = String(user._id);
    const attempt = user.premiumDesignCheckoutAttempt;
    if (!attempt || !matchesAttempt(session, accountId, attempt)) throw new Error('Stripe session does not match design purchase');
    const status = sessionStatus(session);
    const fields = {
      'premiumDesignCheckoutAttempt.sessionId': session.id,
      'premiumDesignCheckoutAttempt.status': status
    };
    if (status === 'paid') {
      fields.premiumDesignPurchasedAt = new Date(now());
      fields.premiumDesignPaymentId = session.id;
    }
    const allowedPrevious = {
      open: ['creating', 'open'],
      processing: ['creating', 'open', 'processing'],
      expired: ['creating', 'open', 'processing', 'expired'],
      failed: ['creating', 'open', 'processing', 'failed']
    };
    await users.updateOne({
      _id: accountId, emailVerified: true, premiumDesignPurchasedAt: null,
      'premiumDesignCheckoutAttempt.id': attempt.id,
      $or: [{ 'premiumDesignCheckoutAttempt.sessionId': null }, { 'premiumDesignCheckoutAttempt.sessionId': session.id }],
      ...(status === 'paid' ? {} : { 'premiumDesignCheckoutAttempt.status': { $in: allowedPrevious[status] } })
    }, { $set: fields });
    return readUser(accountId);
  }

  async function reserveAttempt(user, config) {
    const price = await config.stripe.prices.retrieve(config.priceId);
    if (!validPrice(price, config)) throw new Error('Invalid configured design price');
    const attempt = {
      id: randomUUID(), priceId: config.priceId, email: user.email,
      origin: config.origin, liveMode: config.liveMode, createdAt: new Date(now()),
      sessionId: null, status: 'creating'
    };
    attempt.requestJson = JSON.stringify(checkoutParameters(String(user._id), attempt));
    // Persist the exact parameters first. A concurrent caller must use the same attempt.
    await users.updateOne({
      _id: user._id, emailVerified: true, premiumDesignPurchasedAt: null,
      'premiumDesignCheckoutAttempt.id': user.premiumDesignCheckoutAttempt?.id ?? null
    }, { $set: { premiumDesignCheckoutAttempt: attempt } });
    return readUser(user._id);
  }

  async function designAccess(req, res) {
    if (plusFree()) return res.json({ unlocked: true, free: true, checkoutEnabled: false, checkoutStatus: null });
    const config = getConfig();
    const checkoutEnabled = Boolean(config && authEnabled() && !isNativeAppOrigin(req.get('origin')));
    if (!req.session?.userId) return res.json({ unlocked: false, checkoutEnabled, checkoutStatus: null });
    let user = await readUser(req.session.userId);
    const attempt = user?.premiumDesignCheckoutAttempt;
    if (!unlocked(user) && attempt?.sessionId && req.query.confirm === '1' && config?.liveMode === attempt.liveMode) {
      const session = await config.stripe.checkout.sessions.retrieve(attempt.sessionId, { expand });
      user = await saveSession(user, session);
    }
    return res.json({ unlocked: unlocked(user), checkoutEnabled, checkoutStatus: user?.premiumDesignCheckoutAttempt?.status ?? null });
  }

  async function createDesignCheckout(req, res) {
    if (plusFree()) return res.status(503).json({ error: 'Transitly Plus je trenutačno besplatan.' });
    const config = getConfig();
    if (!config || !authEnabled() || isNativeAppOrigin(req.get('origin'))) {
      return res.status(503).json({ error: 'Kupnja trenutačno nije dostupna' });
    }
    let user = await readUser(req.session.userId);
    if (!user?.emailVerified) return res.sendStatus(403);
    if (unlocked(user)) return res.json({ unlocked: true });

    let attempt = user.premiumDesignCheckoutAttempt;
    if (attempt && attempt.liveMode !== config.liveMode) return res.sendStatus(409);
    if (attempt?.sessionId) {
      const existing = await config.stripe.checkout.sessions.retrieve(attempt.sessionId, { expand });
      user = await saveSession(user, existing);
      if (unlocked(user)) return res.json({ unlocked: true });
      // If another request replaced an expired attempt, use that newer one.
      attempt = user?.premiumDesignCheckoutAttempt;
      if (attempt?.sessionId === existing.id) {
        const status = sessionStatus(existing);
        if (status === 'open' && existing.url) return res.json({ url: existing.url });
        if (status !== 'expired' && status !== 'failed') return res.status(409).json({ error: 'Plaćanje se još obrađuje.' });
      }
    }

    if (!attempt || (attempt.sessionId && ['expired', 'failed'].includes(attempt.status))) {
      user = await reserveAttempt(user, config);
      if (unlocked(user)) return res.json({ unlocked: true });
      attempt = user?.premiumDesignCheckoutAttempt;
    }
    if (!attempt || attempt.liveMode !== config.liveMode) return res.sendStatus(409);

    // Stripe can prune idempotency keys after 24 hours. Never blindly repeat an
    // unknown creation outcome after that window.
    if (!attempt.sessionId && now() - new Date(attempt.createdAt).getTime() >= retryWindow) {
      return res.status(409).json({ error: 'Prethodnu kupnju potrebno je provjeriti.' });
    }
    const session = attempt.sessionId
      ? await config.stripe.checkout.sessions.retrieve(attempt.sessionId, { expand })
      : await config.stripe.checkout.sessions.create(JSON.parse(attempt.requestJson),
        { idempotencyKey: `transitly-design-${attempt.id}` });
    const updated = await saveSession(user, session);
    if (unlocked(updated)) return res.json({ unlocked: true });
    if (updated?.premiumDesignCheckoutAttempt?.id !== attempt.id) return res.sendStatus(409);
    if (session.status === 'open' && session.url) return res.json({ url: session.url });
    return res.status(409).json({ error: 'Plaćanje se još obrađuje.' });
  }

  async function stripeDesignWebhook(req, res, next) {
    const config = getConfig();
    if (!config) return res.sendStatus(503);
    let event;
    try {
      event = config.stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), config.webhookSecret);
    } catch { return res.sendStatus(400); }
    try {
      const checkoutEvents = ['checkout.session.completed', 'checkout.session.async_payment_succeeded',
        'checkout.session.async_payment_failed', 'checkout.session.expired'];
      if (checkoutEvents.includes(event.type) && event.data.object.metadata?.product === product) {
        const session = await config.stripe.checkout.sessions.retrieve(event.data.object.id, { expand });
        if (session.livemode !== config.liveMode || !mongoose.isObjectIdOrHexString(session.client_reference_id)) return res.sendStatus(400);
        const user = await readUser(session.client_reference_id);
        if (!user) return res.sendStatus(200); // The account may have been deleted.
        const attempt = user.premiumDesignCheckoutAttempt;
        if (!attempt) return res.sendStatus(409); // Stripe must retry if the record is not ready.
        if (attempt.id !== session.metadata?.attemptId) {
          // A delayed notification from an expired/replaced checkout cannot affect the current one.
          return res.sendStatus(session.payment_status === 'paid' && !unlocked(user) ? 409 : 200);
        }
        await saveSession(user, session);
      }
      return res.sendStatus(200);
    } catch (error) { next(error); }
  }

  return { designAccess, createDesignCheckout, stripeDesignWebhook };
}

export const { designAccess, createDesignCheckout, stripeDesignWebhook } = createDesignPaymentHandlers();
