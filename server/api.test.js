import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from './api.js';

let mongo, client, app, sequence = 0;
const inbox = new Map();
before(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { downloadDir: resolve('.local/bin') },
    instance: { launchTimeout: 60000 },
  });
  client = await new MongoClient(mongo.getUri()).connect();
  app = createApp(client.db('menulive_tests'), async (email, code) => inbox.set(email, code));
});
after(async () => {
  app?.locals.closeStreams();
  await client?.close();
  await mongo?.stop();
});

async function register(sample = false) {
  const owner = request.agent(app);
  const details = { name: 'La Terra', email: randomUUID() + '@example.test', phone: '+120255501' + (++sequence + 10), sample, intent: 'register' };
  await owner.post('/api/email/send').send(details).expect(200, { ok: true });
  const { body: { slug } } = await owner.post('/api/email/verify').send({
    ...details, code: inbox.get(details.email),
  }).expect(201);
  return { owner, details, slug, url: '/api/menus/' + slug };
}

const pasta = { name: 'Lemon pasta', category: 'Pasta', price: 295.5, veg: true };

test('email login, duplicate accounts, logout and code replay', async () => {
  const { owner, details, slug } = await register();
  await owner.post('/api/email/send').send(details).expect(409);
  await owner.post('/api/logout').send({}).expect(200);
  await owner.get('/api/owner').expect(401);
  const payload = { email: details.email, intent: 'login' };
  const verify = code => owner.post('/api/email/verify').send({ ...payload, code });
  await owner.post('/api/email/send').send(payload).expect(200, { ok: true });
  await verify('000000').expect(401);
  const code = inbox.get(details.email);
  await verify(code).expect(200, { slug });
  await verify(code).expect(401);
});

test('registration requires a valid number and binds it to the emailed challenge', async () => {
  const payload = { name: 'Cafe', email: 'test@example.test', phone: '123', intent: 'register' };
  const send = () => request(app).post('/api/email/send').send(payload);
  await send().expect(400);
  assert.equal(inbox.has(payload.email), false);
  payload.phone = '98765 43210';
  await send().expect(200);
  const code = inbox.get(payload.email);
  await request(app).post('/api/email/verify').send({ ...payload, phone: '123', code }).expect(201);
  const record = await client.db('menulive_tests').collection('restaurants').findOne({ email: payload.email });
  assert.equal(record.phone, '+919876543210');
  const menu = (await request(app).get('/api/menus/' + record._id)).body;
  assert.ok(!('phone' in menu) && !('email' in menu));
});

test('expired email codes cannot open a session', async t => {
  const { details } = await register();
  const payload = { email: details.email, intent: 'login' };
  await request(app).post('/api/email/send').send(payload).expect(200);
  const later = Date.now() + 301000;
  t.mock.method(Date, 'now', () => later);
  await request(app).post('/api/email/verify').send({ ...payload, code: inbox.get(payload.email) }).expect(401);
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

test('customer checkout validates menu, prevents duplicate orders and isolates restaurants', async () => {
  const { owner, slug } = await register(true);
  const other = await register();
  const customer = request.agent(app);
  const auth = { intent: 'customer', email: 'diner@example.test' };
  const path = '/api/customer/orders/' + slug;
  await owner.get(path).expect(401);
  await customer.post('/api/email/send').send(auth).expect(200);
  await customer.post('/api/email/verify').send({ ...auth, code: inbox.get(auth.email) }).expect(200);
  await customer.get('/api/owner/orders').expect(401);
  const dish = (await customer.get('/api/menus/' + slug)).body.dishes[0];
  const item = { id: dish.id, quantity: 2, price: dish.price };
  const order = { id: randomUUID(), table: '7', items: [item], total: 1 };
  const place = data => customer.post(path).send({ ...order, ...data });
  await place({ items: [{ ...item, price: 1 }] }).expect(409);
  await place({ items: [{ ...item, quantity: -1 }] }).expect(400);
  const { body } = await place().expect(201);
  assert.equal(body.total, dish.price * 2);
  await place().expect(200);
  const tickets = (await owner.get('/api/owner/orders').expect(200)).body;
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].email, undefined);
  await other.owner.get('/api/owner/orders').expect(200, []);
  const update = '/api/owner/orders/' + order.id;
  await other.owner.patch(update).send({ status: 'Preparing' }).expect(409);
  for (const status of ['Preparing', 'Ready', 'Served']) {
    await owner.patch(update).send({ status }).expect(200);
    assert.equal((await customer.get(path)).body[0].status, status);
  }
  await owner.patch('/api/dishes/' + dish.id).send({ available: false }).expect(200);
  await place({ id: randomUUID() }).expect(409);
  const demo = (await customer.get('/api/menus/olive-table')).body.dishes[0];
  await customer.post('/api/customer/orders/olive-table').send({
    ...order, id: randomUUID(), items: [{ id: demo.id, price: demo.price, quantity: 3 }],
  }).expect(201);
  const history = (await customer.get('/api/customer/orders').expect(200)).body;
  assert.equal(history.length, 2);
  assert.equal(history[0].status, 'Demo');
  assert.equal(history[0].items[0].name, demo.name);
  assert.equal(history[0].items[0].quantity, 3);
  assert.equal(history[1].items[0].name, dish.name);
  assert.equal(history[1].items[0].quantity, 2);
  assert.equal(history[1].slug, slug);
  assert.equal((await owner.get('/api/owner/orders')).body.length, 1);
  const second = request.agent(app);
  const another = { intent: 'customer', email: 'another@example.test' };
  await second.post('/api/email/send').send(another).expect(200);
  await second.post('/api/email/verify').send({ ...another, code: inbox.get(another.email) }).expect(200);
  await second.get('/api/customer/orders').expect(200, []);
  await customer.post('/api/customer/logout').send({}).expect(200);
  await customer.get(path).expect(401);
});
