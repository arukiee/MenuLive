import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { sample } from '../shared/sample.js';

const derive = promisify(scrypt);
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

function sessionId(req) {
  const token = req.get('Cookie')?.match(/(?:^|;\s*)menuOwner=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? hash(token) : null;
}

function smsConfigured(account, token, service) {
  if (account && token && service) return true;
  if (account || token || service || process.env.NODE_ENV === 'production') {
    invalid('Phone sign-in is not configured. Add the Twilio Verify settings.', 503);
  }
  return false;
}

function phoneNumber(value) {
  const phone = text(value, 16, 'Phone number', true);
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) invalid('Enter your phone number with country code, e.g. +919876543210.');
  return phone;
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

export function installAccounts(app, db) {
  const restaurants = db.collection('restaurants');
  const sessions = db.collection('sessions');
  const attempts = new Map();
  const localCodes = new Map();
  const sendLimits = new Map();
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
        sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    })();
    return indexes;
  }

  // Bound the number of expensive password checks in a one-minute window.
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

  app.post(['/api/register', '/api/login'], limit, async (req, res) => {
    await ensureIndexes();
    const { name, password, sample: useSample } = req.body ?? {};
    const email = text(req.body?.email, 254, 'Email', true).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid('Enter a valid email.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      invalid('Use a password with 8–128 characters.');
    }
    if (/\/login\/?$/i.test(req.path)) {
      const owner = await restaurants.findOne({ email }, { projection: { salt: 1, passwordHash: 1 } });
      const key = await derive(password, owner?.salt ?? 'missing-owner', 64);
      if (!owner || !timingSafeEqual(key, Buffer.from(owner.passwordHash, 'hex'))) {
        invalid('Incorrect email or password.', 401);
      }
      return signIn(req, res, owner._id, 200);
    }

    if (useSample !== undefined && typeof useSample !== 'boolean') invalid('Invalid menu option.');
    const menu = blankMenu(text(name, 80, 'Restaurant name', true), useSample);
    const salt = randomBytes(16).toString('hex');
    const passwordHash = (await derive(password, salt, 64)).toString('hex');
    try {
      await restaurants.insertOne({ _id: menu.slug, email, salt, passwordHash, menu, revision: 0 });
    } catch (err) {
      if (err.code === 11000) invalid('Email already registered. Please sign in.', 409);
      throw err;
    }
    return signIn(req, res, menu.slug, 201);
  });

  app.post('/api/phone/send', limit, async (req, res) => {
    const { intent, name, sample: useSample } = req.body ?? {};
    const phone = phoneNumber(req.body?.phone);
    if (!['login', 'register'].includes(intent)) invalid('Choose sign in or create account.');
    if (intent === 'register') text(name, 80, 'Restaurant name', true);
    if (useSample !== undefined && typeof useSample !== 'boolean') invalid('Invalid menu option.');

    const now = Date.now();
    for (const [key, item] of sendLimits) if (item.resetAt <= now) sendLimits.delete(key);
    for (const [key, item] of localCodes) if (item.expiresAt <= now) localCodes.delete(key);
    const rate = sendLimits.get(phone) ?? { count: 0, resetAt: now + 10 * 60_000 };
    if (rate.count >= 3) invalid('Too many codes sent. Wait a few minutes and try again.', 429);
    rate.count++;
    sendLimits.set(phone, rate);

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
    if (smsConfigured(accountSid, authToken, serviceSid)) {
      const credentials = Buffer.from(accountSid + ':' + authToken).toString('base64');
      const response = await fetch(`https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: phone, Channel: 'sms' }),
      });
      if (!response.ok) invalid('Could not send a verification code. Check the phone number and SMS settings.', 502);
      return res.json({ ok: true });
    }

    const code = String(randomInt(100000, 1000000));
    localCodes.set(phone, { hash: hash(code), intent, attempts: 0, expiresAt: now + 5 * 60_000 });
    res.json({ ok: true, developmentCode: code });
  });

  app.post('/api/phone/verify', limit, async (req, res) => {
    await ensureIndexes();
    const { intent, name, sample: useSample } = req.body ?? {};
    const phone = phoneNumber(req.body?.phone);
    const code = req.body?.code;
    if (!['login', 'register'].includes(intent)) invalid('Choose sign in or create account.');
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) invalid('Enter the six-digit verification code.');
    if (intent === 'register') text(name, 80, 'Restaurant name', true);
    if (useSample !== undefined && typeof useSample !== 'boolean') invalid('Invalid menu option.');

    let approved = false;
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
    if (smsConfigured(accountSid, authToken, serviceSid)) {
      const credentials = Buffer.from(accountSid + ':' + authToken).toString('base64');
      const response = await fetch(`https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: phone, Code: code }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) invalid('That code is invalid or expired. Request a new one.', 401);
      approved = result.status === 'approved';
    } else {
      const challenge = localCodes.get(phone);
      if (!challenge || challenge.expiresAt <= Date.now() || challenge.intent !== intent) invalid('That code is invalid or expired. Request a new one.', 401);
      challenge.attempts++;
      if (challenge.attempts > 5) {
        localCodes.delete(phone);
        invalid('Too many incorrect codes. Request a new one.', 429);
      }
      const expected = Buffer.from(challenge.hash, 'hex');
      const received = Buffer.from(hash(code), 'hex');
      approved = timingSafeEqual(expected, received);
      if (approved) localCodes.delete(phone);
      else invalid('That code is invalid or expired. Request a new one.', 401);
    }
    if (!approved) invalid('That code is invalid or expired. Request a new one.', 401);

    const existing = await restaurants.findOne({ phone }, { projection: { _id: 1 } });
    if (intent === 'login') {
      if (!existing) invalid('No account found for this phone number. Create an account first.', 404);
      return signIn(req, res, existing._id, 200);
    }
    if (existing) invalid('This phone number already has an account. Sign in instead.', 409);

    const menu = blankMenu(text(name, 80, 'Restaurant name', true), useSample);
    try {
      await restaurants.insertOne({ _id: menu.slug, phone, menu, revision: 0 });
    } catch (err) {
      if (err.code === 11000) invalid('This phone number already has an account. Sign in instead.', 409);
      throw err;
    }
    return signIn(req, res, menu.slug, 201);
  });

  app.post('/api/logout', async (req, res) => {
    const id = sessionId(req);
    if (id) await sessions.deleteOne({ _id: id });
    res.clearCookie('menuOwner', { ...cookie, secure: req.secure }).json({ ok: true });
  });

  // The session selects the restaurant for every write. Never trust a slug from a request body.
  app.use(['/api/owner', '/api/dishes'], async (req, res, next) => {
    const id = sessionId(req);
    const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
    if (!session) invalid('Please sign in to manage your menu.', 401);
    req.restaurant = await restaurants.findOne({ _id: session.slug }, { projection: { menu: 1, revision: 1, stats: 1 } });
    if (!req.restaurant) invalid('Restaurant no longer available.', 404);
    next();
  });
}
