import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { sendEmailCode, sendOffer } from './email.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { sample } from '../shared/sample.js';

const hash = token => createHash('sha256').update(token).digest('hex');
const cookie = { httpOnly: true, sameSite: 'strict', path: '/api' };
const lifetime = 12 * 60 * 60 * 1000;

export function invalid(error, status = 400) {
  throw Object.assign(new Error(error), { status, clientMessage: error });
}

export function text(value, max, label, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    invalid(label + ' must contain ' + (required ? '1' : '0') + '–' + max + ' characters.');
  }
  return value.trim();
}

function sessionId(req, customer = false) {
  if (customer) {
    const value = req.get('Cookie')?.match(/(?:^|;\s*)menuCustomer=([a-f0-9]{64})(?:;|$)/)?.[1];
    return value ? hash(value) : null;
  }
  const token = req.get('Cookie')?.match(/(?:^|;\s*)menuOwner=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? hash(token) : null;
}


function phoneNumber(value) {
  const number = parsePhoneNumberFromString(text(value, 32, 'Phone number', true), {
    defaultCountry: 'IN', extract: false,
  });
  if (!number?.isValid() || number.ext) invalid('Enter a valid phone number including the country code.');
  return number.number;
}

function emailAddress(value) {
  const email = text(value, 254, 'Email', true).toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) invalid('Enter a valid email address.');
  return email;
}

function blankMenu(name, useSample) {
  // Keep the public URL stable when the owner later renames their restaurant.
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '');
  const slug = (base || 'menu') + '-' + randomBytes(5).toString('hex');
  return {
    slug, name, tagline: '', location: '', logo: '', cover: '', offer: '',
    categories: useSample ? sample.categories : ['Starters', 'Mains', 'Pizza', 'Pasta', 'Drinks', 'Desserts'],
    dishes: useSample ? sample.dishes.map(d => ({ ...d, id: randomBytes(12).toString('hex') })) : [],
  };
}

export function installAccounts(app, db, deliver = sendEmailCode, deliverOffer = sendOffer) {
  const restaurants = db.collection('restaurants');
  const sessions = db.collection('sessions');
  const attempts = new Map();

  const sendLimits = db.collection('sendLimits');
  const codes = db.collection('emailCodes');
  let indexes;

  function ensureIndexes() {
    indexes ??= (async () => {
      const current = await restaurants.indexes().catch(error => {
        if (error.code === 26) return [];
        throw error;
      });
      const emailIndex = current.find(index => index.name === 'email_1');
      if (emailIndex && !emailIndex.sparse) await restaurants.dropIndex('email_1');
      await Promise.all([
        restaurants.createIndex({ email: 1 }, { unique: true, sparse: true }),
        restaurants.createIndex({ phone: 1 }, { unique: true, sparse: true }),
        codes.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        sendLimits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    })();
    return indexes;
  }

  // Bound the number of failed authentication requests in a one-minute window.
  function limit(req, res, next) {
    const now = Date.now();
    for (const [ip, item] of attempts) if (item.until <= now) attempts.delete(ip);
    const item = attempts.get(req.ip) ?? { count: 0, until: now + 60_000 };
    if (item.count >= 12) invalid('Too many sign-in attempts. Try again in a minute.', 429);
    item.count++;
    attempts.set(req.ip, item);
    res.once('finish', () => { if (res.statusCode < 400) item.count--; });
    next();
  }

  async function signIn(req, res, slug, status) {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + lifetime);
    await sessions.insertOne({ _id: hash(token), slug, expiresAt });
    const previous = sessionId(req);
    if (previous) await sessions.deleteOne({ _id: previous });
    res.cookie('menuOwner', token, { ...cookie, secure: req.secure, maxAge: lifetime });
    res.status(status).json({ slug });
  }



  app.post('/api/email/send', limit, async (req, res) => {
    const { intent, name, sample = false } = req.body ?? {};
    const email = emailAddress(req.body?.email);
    if (!['register', 'login', 'customer'].includes(intent)) invalid('Choose sign in or create account.');
    const challenge = { intent, attempts: 0 };
    if (intent === 'customer' && req.body.offerOptIn === true) {
      challenge.offerSlug = text(req.body.slug, 120, 'Restaurant', true);
    }
    if (intent === 'register') {
      if (typeof sample !== 'boolean') invalid('Invalid menu option.');
      challenge.phone = phoneNumber(req.body.phone);
      challenge.name = text(name, 80, 'Restaurant name', true);
      challenge.sample = sample;
    }
    const now = Date.now();
    await ensureIndexes();
    for (const [key, max] of [[req.ip, 20], [email, 3]]) {
      const rate = await sendLimits.findOneAndUpdate(
        { _id: hash(key) + ':' + Math.floor(now / 600000) },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(now + 600000) } },
        { upsert: true, returnDocument: 'after' });
      if (rate.count > max) invalid('Too many requests. Try again in ten minutes.', 429);
    }
    const existing = await restaurants.findOne({ email }, { projection: { _id: 1 } });
    if (intent === 'login' && !existing) return res.json({ ok: true, accountExists: false });
    if (intent === 'register' && existing) invalid('Email already registered. Please sign in.', 409);
    const code = String(randomInt(100000, 1000000));
    challenge.hash = hash(code);
    challenge.expiresAt = new Date(now + 300_000);
    const _id = hash(email + intent);
    await codes.replaceOne({ _id }, challenge, { upsert: true });
    try {
      await deliver(email, code, intent);
    } catch {
      await codes.deleteOne({ _id, hash: challenge.hash });
      invalid('Email delivery unavailable. Check the server mail settings.', 503);
    }
    res.json({ ok: true });
  });

  app.post('/api/email/verify', limit, async (req, res) => {
    const email = emailAddress(req.body?.email);
    const { intent, code } = req.body;
    if (!['login', 'customer', 'register'].includes(intent)) invalid('Invalid verification request.');
    const filter = { _id: hash(email + intent), intent, attempts: { $lt: 5 }, expiresAt: { $gt: new Date(Date.now()) } };
    const digest = typeof code === 'string' && /^[0-9]{6}$/.test(code) ? hash(code) : '';
    const challenge = await codes.findOneAndDelete({ ...filter, hash: digest });
    if (!challenge) {
      await codes.updateOne({ ...filter, hash: { $ne: digest } }, { $inc: { attempts: 1 } });
      invalid('Invalid or expired code. Request a new one.', 401);
    }
    if (intent === 'customer') {
      const token = randomBytes(32).toString('hex');
      const previous = sessionId(req, true);
      if (previous) await sessions.deleteOne({ _id: previous, email: { $exists: true } });
      await sessions.insertOne({ _id: hash(token), email, expiresAt: new Date(Date.now() + lifetime) });
      res.cookie('menuCustomer', token, { ...cookie, secure: req.secure, maxAge: lifetime });
      let offerStatus;
      if (challenge.offerSlug && req.body.offerOptIn === true && req.body.slug === challenge.offerSlug) {
        offerStatus = 'unavailable';
        try {
          const record = await restaurants.findOne({ _id: challenge.offerSlug },
            { projection: { 'menu.name': 1, 'menu.offer': 1, 'menu.slug': 1 } });
          if (record?.menu.offer?.trim()) {
            const day = Math.floor((Date.now() + 330 * 60000) / 86400000);
            const key = 'offer:' + hash(JSON.stringify([email, challenge.offerSlug, day]));
            const reservation = await sendLimits.updateOne({ _id: key }, {
              $setOnInsert: { expiresAt: new Date(Date.now() + 86400000) },
            }, { upsert: true });
            if (reservation.upsertedCount) {
              await deliverOffer(email, record.menu);
              offerStatus = 'sent';
            } else offerStatus = 'limited';
          }
        } catch { /* A failed promotion must never prevent sign-in. */ }
      }
      return res.json({ email, offerStatus });
    }
    if (intent === 'login') {
      const owner = await restaurants.findOne({ email }, { projection: { _id: 1 } });
      if (!owner) invalid('Account unavailable.', 401);
      return signIn(req, res, owner._id, 200);
    }
    const menu = blankMenu(challenge.name, challenge.sample);
    try {
      await restaurants.insertOne({ _id: menu.slug, email, phone: challenge.phone, menu, revision: 0 });
    } catch (err) {
      if (err.code === 11000) invalid('Email or phone already registered.', 409);
      throw err;
    }
    return signIn(req, res, menu.slug, 201);
  });

  app.post('/api/logout', async (req, res) => {
    const id = sessionId(req);
    if (id) await sessions.deleteOne({ _id: id });
    res.clearCookie('menuOwner', { ...cookie, secure: req.secure }).json({ ok: true });
  });

  app.use('/api/customer', async (req, res, next) => {
    const id = sessionId(req, true);
    const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
    req.customer = session?.email;
    if (req.customer) req.visit = hash('orders:' + session._id);
    if (req.path !== '/me' && !req.customer) invalid('Please sign in as a customer.', 401);
    next();
  });
  app.get('/api/customer/me', (req, res) => res.json({ email: req.customer || null }));
  app.post('/api/customer/logout', async (req, res) => {
    await sessions.deleteOne({ _id: sessionId(req, true), email: req.customer });
    res.clearCookie('menuCustomer', { ...cookie, secure: req.secure }).json({ ok: true });
  });

  // The session selects the restaurant for every write. Never trust a slug from a request body.
  app.use(['/api/owner', '/api/dishes'], async (req, res, next) => {
    const id = sessionId(req);
    const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
    if (!session?.slug) invalid('Please sign in to manage your menu.', 401);
    req.restaurant = await restaurants.findOne({ _id: session.slug }, { projection: { menu: 1, revision: 1, stats: 1 } });
    if (!req.restaurant) invalid('Restaurant no longer available.', 404);
    next();
  });
}
