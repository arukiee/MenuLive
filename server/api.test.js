import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from './api.js';

let mongo, client, app;
before(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { downloadDir: resolve('.local/bin') },
    instance: { launchTimeout: 60000 },
  });
  client = await new MongoClient(mongo.getUri()).connect();
  app = createApp(client.db('menulive_tests'));
});
after(async () => {
  app?.locals.closeStreams();
  await client?.close();
  await mongo?.stop();
});

async function register(sample = false) {
  const owner = request.agent(app);
  const details = { name: 'La Terra', email: randomUUID() + '@example.test', password: randomUUID(), sample };
  const { body: { slug } } = await owner.post('/api/register').send(details).expect(201);
  return { owner, details, slug, url: '/api/menus/' + slug };
}

const pasta = { name: 'Lemon pasta', category: 'Pasta', price: 295.5, veg: true };

test('registration, duplicate emails, sign out and password verification', async () => {
  const { owner, details, slug } = await register();
  await request(app).post('/api/register').send(details).expect(409);
  assert.equal((await owner.get('/api/owner')).body.slug, slug);
  await owner.post('/api/logout').send({}).expect(200);
  await owner.get('/api/owner').expect(401);
  await owner.post('/api/login').send({ ...details, password: 'wrong-password' }).expect(401);
  await owner.post('/api/login').send(details).expect(200, { slug });
});

test('demo phone registration and login reject wrong and reused codes', async t => {
  const env = process.env;
  process.env = { ...env };
  t.after(() => { process.env = env; });
  process.env.NODE_ENV = 'test';
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_VERIFY_SERVICE_SID;
  const owner = request.agent(app);
  let slug;
  for (const intent of ['register', 'login']) {
    const payload = { phone: '+12025550123', intent, name: 'Test Cafe' };
    const { body } = await owner.post('/api/phone/send').send(payload).expect(200);
    assert.match(body.developmentCode, /^[1-9]\d{5}$/);
    const verify = code => owner.post('/api/phone/verify').send({ ...payload, code });
    await verify('000000').expect(401);
    await owner.get('/api/owner').expect(401);
    const result = await verify(body.developmentCode).expect(intent === 'register' ? 201 : 200);
    if (intent === 'register') slug = result.body.slug;
    assert.ok(slug);
    assert.equal((await owner.get('/api/owner').expect(200)).body.slug, slug);
    await owner.post('/api/logout').send({}).expect(200);
    await verify(body.developmentCode).expect(401);
  }
  const payload = { phone: '+12025550123', intent: 'login' };
  const { body } = await owner.post('/api/phone/send').send(payload).expect(200);
  const later = Date.now() + 301_000;
  t.mock.method(Date, 'now', () => later);
  await owner.post('/api/phone/verify').send({ ...payload, code: body.developmentCode }).expect(401);
  await owner.get('/api/owner').expect(401);
});

test('Twilio Verify requires complete settings and provider approval', async t => {
  const env = process.env;
  process.env = { ...env, NODE_ENV: 'test', TWILIO_ACCOUNT_SID: 'ACtest',
    TWILIO_AUTH_TOKEN: 'fake', TWILIO_VERIFY_SERVICE_SID: '' };
  t.after(() => { process.env = env; });
  const owner = request.agent(app);
  const payload = { phone: '+12025550124', intent: 'register', name: 'SMS Cafe' };
  const send = () => owner.post('/api/phone/send').send(payload);
  const verify = code => owner.post('/api/phone/verify').send({ ...payload, code });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const form = Object.fromEntries(options.body);
    calls.push([url, form]);
    return Response.json({ status: form.Code === '123456' ? 'approved' : 'pending' });
  });
  await send().expect(503);
  await verify('123456').expect(503);
  assert.equal(calls.length, 0);
  process.env.TWILIO_VERIFY_SERVICE_SID = 'VAtest';
  await send().expect(200, { ok: true });
  await verify('123455').expect(401);
  await owner.get('/api/owner').expect(401);
  await verify('123456').expect(201);
  await owner.get('/api/owner').expect(200);
  const base = 'https://verify.twilio.com/v2/Services/VAtest/';
  assert.deepEqual(calls, [
    [base + 'Verifications', { To: payload.phone, Channel: 'sms' }],
    [base + 'VerificationCheck', { To: payload.phone, Code: '123455' }],
    [base + 'VerificationCheck', { To: payload.phone, Code: '123456' }],
  ]);
});

test('anonymous readers and other owners cannot modify a menu', async () => {
  const { owner, url } = await register();
  const other = await register();
  assert.notEqual(url, other.url);
  await request(app).post('/api/dishes').send(pasta).expect(401);
  const { body } = await owner.post('/api/dishes').send(pasta).expect(201);
  const path = '/api/dishes/' + body.dishes[0].id;
  await other.owner.patch(path).send({ available: false }).expect(404);
  await other.owner.delete(path).send({}).expect(404);
  const menu = (await request(app).get(url).expect(200)).body;
  assert.equal(menu.dishes[0].available, true);
  for (const key of ['email', 'salt', 'passwordHash', 'stats']) assert(!(key in menu));
});

test('editing, sold-out status, category protection and deletion keep the QR address stable', async () => {
  const { owner, slug, url } = await register();
  const { body } = await owner.post('/api/dishes').send(pasta).expect(201);
  const path = '/api/dishes/' + body.dishes[0].id;
  await owner.patch('/api/owner').send({ categories: ['Desserts'] }).expect(400);
  await owner.patch('/api/owner').send({ name: 'New name', offer: 'Summer menu' }).expect(200);
  await owner.patch(path).send({ price: 320.75, available: false }).expect(200);
  const updated = (await request(app).get(url).expect(200)).body;
  assert.equal(updated.slug, slug);
  assert.equal(updated.name, 'New name');
  assert.equal(updated.dishes[0].price, 320.75);
  assert.equal(updated.dishes[0].available, false);
  await owner.delete(path).send({}).expect(200);
  assert.deepEqual((await request(app).get(url)).body.dishes, []);
});

test('rejects invalid prices, categories and spoofed images, and serves real uploads', async () => {
  const { owner } = await register();
  for (const fields of [{ price: -1 }, { price: 3.141 }, { category: 'Unknown' },
    { image: 'data:image/png;base64,eA==' }, { name: '  ' }]) {
    await owner.post('/api/dishes').send({ ...pasta, ...fields }).expect(400);
  }
  const photo = size => sharp({ create: { width: size, height: size, channels: 3, background: '#50583b' } });
  const jpeg = await photo(50).jpeg().toBuffer();
  const oversized = await photo(4097).png().toBuffer();
  assert.ok(oversized.length < 2 * 1024 * 1024);
  for (const invalid of [jpeg, oversized]) {
    await owner.post('/api/dishes').send({
      ...pasta, image: 'data:image/png;base64,' + invalid.toString('base64'),
    }).expect(400);
  }
  const bytes = await photo(50).png().toBuffer();
  const { body } = await owner.post('/api/dishes').send({
    ...pasta, image: 'data:image/png;base64,' + bytes.toString('base64'),
  }).expect(201);
  assert.equal(body.dishes.length, 1);
  await request(app).get(body.dishes[0].image).expect('Content-Type', /image\/webp/).expect(200);
});

test('analytics count menu opens and dish selections separately and stay private', async () => {
  const { owner, url } = await register(true);
  const menu = (await request(app).get(url)).body;
  assert.equal(menu.dishes.length, 9);
  const dishId = menu.dishes[0].id;
  await request(app).post(url + '/views').send({}).expect(204);
  await request(app).post(url + '/views').send({ dishId }).expect(204);
  const { stats } = (await owner.get('/api/owner')).body;
  assert.equal(stats.views, 1);
  assert.equal(stats.dishes[dishId], 1);
  assert.equal(Object.values(stats.hours).reduce((a,b) => a+b, 0), 1);
  assert.equal((await request(app).get(url)).body.stats, undefined);
});
