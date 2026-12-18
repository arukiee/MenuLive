import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from './api.js';
import { serviceAt, currentMenu } from '../shared/meals.js';

let mongo, client, app, sequence = 0;
const inbox = new Map();
const offers = [];
before(async () => {
  mongo = await MongoMemoryServer.create({
    binary: { downloadDir: resolve('.local/bin') },
    instance: { launchTimeout: 60000 },
  });
  client = await new MongoClient(mongo.getUri()).connect();
  app = createApp(client.db('menulive_tests'), async (email, code) => inbox.set(email, code),
    async (email, menu) => offers.push({ email, offer: menu.offer }));
});
after(async () => {
  app?.locals.closeStreams();
  await client?.close();
  await mongo?.stop();
});

async function register(sample = false, target = app) {
  const owner = request.agent(target);
  const details = { name: 'La Terra', email: randomUUID() + '@example.test', phone: '+120255501' + (++sequence + 10), sample, intent: 'register' };
  await owner.post('/api/email/send').send(details).expect(200, { ok: true });
  const { body: { slug } } = await owner.post('/api/email/verify').send({
    ...details, code: inbox.get(details.email),
  }).expect(201);
  return { owner, details, slug, url: '/api/menus/' + slug };
}

const pasta = { name: 'Lemon pasta', category: 'Pasta', price: 295.5, veg: true };

test('offers require opt-in and verified login and are capped per café per day', async () => {
  const { owner, slug } = await register();
  await owner.patch('/api/owner').send({ offer: 'Lunch special' }).expect(200);
  const auth = { intent: 'customer', email: 'offers@example.test', slug };
  async function login(offerOptIn) {
    const body = { ...auth, offerOptIn };
    await request(app).post('/api/email/send').send(body).expect(200);
    if (offerOptIn && !offers.length) {
      await request(app).post('/api/email/verify').send({ ...body, code: '000000' }).expect(401);
      assert.equal(offers.length, 0);
    }
    return request(app).post('/api/email/verify').send({ ...body, code: inbox.get(body.email) }).expect(200);
  }
  await login(false);
  assert.equal(offers.length, 0);
  assert.equal((await login(true)).body.offerStatus, 'sent');
  assert.equal((await login(true)).body.offerStatus, 'limited');
  assert.deepEqual(offers, [{ email: auth.email, offer: 'Lunch special' }]);
});

test('IST service boundaries, midnight transition and all-day availability', t => {
  const time = value => Date.parse('2026-12-17T' + value + '+05:30');
  for (const [clock, name] of [['00:00','All day'], ['06:59','All day'], ['07:00','Breakfast'],
    ['10:59','Breakfast'], ['11:00','Lunch'], ['15:59','Lunch'], ['16:00','Dinner'], ['23:59','Dinner']]) {
    assert.equal(serviceAt(time(clock)).name, name);
  }
  assert.equal(serviceAt(time('00:00')).refreshIn, 7 * 60 * 60 * 1000);
  assert.equal(serviceAt(time('23:59')).refreshIn, 60000);
  let now = time('00:00');
  t.mock.method(Date, 'now', () => now);
  const menu = {
    categories: ['Everyday', 'Breakfast', 'Lunch', 'Dinner'],
    dishes: [
      { id: 'daily-implicit', category: 'Everyday' },
      { id: 'daily-empty', category: 'Everyday', meals: [] },
      { id: 'breakfast', category: 'Breakfast', meals: ['Breakfast'] },
      { id: 'lunch', category: 'Lunch', meals: ['Lunch'] },
      { id: 'dinner', category: 'Dinner', meals: ['Dinner'] },
    ],
  };
  for (const [clock, service, ids, categories] of [
    ['00:00', 'All day', ['daily-implicit', 'daily-empty'], ['Everyday']],
    ['07:00', 'Breakfast', ['daily-implicit', 'daily-empty', 'breakfast'], ['Everyday', 'Breakfast']],
    ['11:00', 'Lunch', ['daily-implicit', 'daily-empty', 'lunch'], ['Everyday', 'Lunch']],
    ['16:00', 'Dinner', ['daily-implicit', 'daily-empty', 'dinner'], ['Everyday', 'Dinner']],
    ['23:59', 'Dinner', ['daily-implicit', 'daily-empty', 'dinner'], ['Everyday', 'Dinner']],
  ]) {
    now = time(clock);
    const current = currentMenu(menu);
    assert.equal(current.service.name, service, clock);
    assert.deepEqual(current.dishes.map(dish => dish.id), ids, clock);
    assert.deepEqual(current.categories, categories, clock);
  }
});

test('disabled dishes remain listed but cannot be ordered during their active meal', async t => {
  const actualNow = Date.now();
  const breakfast = new Date(actualNow + 330 * 60000);
  breakfast.setUTCHours(7, 30, 0, 0);
  let now = breakfast.getTime() - 330 * 60000;
  if (now + 12 * 60 * 60 * 1000 <= actualNow) now += 24 * 60 * 60 * 1000;
  t.mock.method(Date, 'now', () => now);

  const { owner, slug } = await register(true);
  const customer = request.agent(app);
  const auth = { intent: 'customer', email: 'meal-' + randomUUID() + '@example.test', slug };
  await customer.post('/api/email/send').send(auth).expect(200);
  await customer.post('/api/email/verify').send({ ...auth, code: inbox.get(auth.email) }).expect(200);

  const dish = (await customer.get('/api/menus/' + slug).expect(200)).body.dishes[0];
  await owner.patch('/api/dishes/' + dish.id)
    .send({ meals: ['Breakfast'], available: false }).expect(200);
  const menu = (await customer.get('/api/menus/' + slug).expect(200)).body;
  assert.equal(menu.service.name, 'Breakfast');
  assert.equal(menu.dishes.find(item => item.id === dish.id)?.available, false);

  await customer.post('/api/customer/orders/' + slug).send({
    id: randomUUID(),
    table: '1',
    items: [{ id: dish.id, price: dish.price, quantity: 1 }],
  }).expect(409);
});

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

test('unknown restaurant login directs the user to account creation without sending a code', async t => {
  const email = randomUUID() + '@example.test';
  const db = client.db('menulive_unknown_login_test');
  await db.dropDatabase();
  const isolatedApp = createApp(db, async (recipient, code) => inbox.set(recipient, code));
  t.after(async () => {
    isolatedApp.locals.closeStreams();
    await db.dropDatabase();
  });
  await request(isolatedApp).post('/api/email/send').send({ email, intent: 'login' })
    .expect(200, { ok: true, accountExists: false });
  assert.equal(inbox.has(email), false);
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
  for (let visit = 0; visit < 2; visit++) {
    await request(app).post(url + '/views').send({}).expect(204);
    await request(app).post(url + '/views').send({ dishId }).expect(204);
  }
  const { stats } = (await owner.get('/api/owner')).body;
  assert.equal(stats.views, 2);
  assert.equal(stats.dishes[dishId], 2);
  assert.equal(Object.values(stats.hours).reduce((a,b) => a+b, 0), 2);
  assert.equal((await request(app).get(url)).body.stats, undefined);
});

test('analytics reject invalid and cross-restaurant dish IDs without mixing counters', async t => {
  const analyticsApp = createApp(client.db('analytics_tests'),
    async (email, code) => inbox.set(email, code));
  t.after(() => analyticsApp.locals.closeStreams());
  const first = await register(true, analyticsApp);
  const second = await register(true, analyticsApp);
  const firstMenu = (await request(analyticsApp).get(first.url)).body;
  const secondMenu = (await request(analyticsApp).get(second.url)).body;
  const firstDish = firstMenu.dishes[0];
  const otherDish = secondMenu.dishes.find(dish =>
    !firstMenu.dishes.some(candidate => candidate.id === dish.id));
  assert.ok(otherDish);

  const views = first.url + '/views';
  for (const dishId of ['bad-id', 42, null]) {
    await request(analyticsApp).post(views).send({ dishId }).expect(400);
  }
  await request(analyticsApp).post(views).send({ dishId: otherDish.id }).expect(404);
  await request(analyticsApp).post(views).send({}).expect(204);
  await request(analyticsApp).post(views).send({ dishId: firstDish.id }).expect(204);

  const firstStats = (await first.owner.get('/api/owner')).body.stats;
  const secondStats = (await second.owner.get('/api/owner')).body.stats;
  assert.equal(firstStats.views, 1);
  assert.equal(firstStats.dishes[firstDish.id], 1);
  assert.equal(Object.values(firstStats.hours).reduce((a, b) => a + b, 0), 1);
  assert.equal(secondStats.views, 0);
  assert.deepEqual(secondStats.dishes, {});
  assert.deepEqual(secondStats.hours, {});
});

test('checkout binds retries to the original cart and table, even after a table move', async t => {
  const app = createApp(client.db('checkout_tests'), async (email, code) => inbox.set(email, code));
  t.after(() => app.locals.closeStreams());
  const { owner, slug } = await register(true, app);
  const path = '/api/customer/orders/' + slug;
  async function login(email) {
    const customer = request.agent(app);
    const auth = { intent: 'customer', email };
    await customer.post('/api/email/send').send(auth).expect(200);
    await customer.post('/api/email/verify').send({ ...auth, code: inbox.get(email) }).expect(200);
    return customer;
  }
  const customer = await login('checkout@example.test');
  const stranger = await login('stranger@example.test');
  const dish = (await customer.get('/api/menus/' + slug)).body.dishes[0];
  await owner.patch('/api/dishes/' + dish.id).send({ price: 0.29 }).expect(200);
  const item = { id: dish.id, price: 0.29, quantity: 3 };
  const order = { id: randomUUID(), table: '2', items: [item], total: 999 };
  const place = changes => customer.post(path).send({ ...order, ...changes });
  const unsafe = '9007199254740992';
  await place({ table: unsafe }).expect(400);
  await place().expect(201);
  const move = path + '/' + order.id + '/table';
  await customer.patch(move).send({ previous: '2', table: unsafe }).expect(400);
  await stranger.patch(move).send({ previous: '2', table: '3' }).expect(409);
  await place({ table: '3' }).expect(409);
  await place({ items: [{ ...item, quantity: 4 }] }).expect(409);
  await place({ items: [{ ...item, price: 1 }] }).expect(409);
  const tickets = (await owner.get('/api/owner/orders').expect(200)).body;
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].table, '2');
  assert.equal(tickets[0].total, 0.87);
  assert.equal(tickets[0].items[0].quantity, 3);
  await customer.patch(move).send({ previous: '2', table: '3' }).expect(200);
  assert.equal((await place().expect(200)).body.table, '3');
  await place({ table: '3' }).expect(409);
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
  for (const tableLimit of [0, -2, 1.5, '10']) {
    await owner.patch('/api/owner').send({ tableLimit }).expect(400);
  }
  await owner.patch('/api/owner').send({ tableLimit: 10 }).expect(200);
  await other.owner.patch('/api/owner').send({ tableLimit: 2 }).expect(200);
  assert.equal((await customer.get('/api/menus/' + slug)).body.tableLimit, 10);
  for (const table of ['', ' ', '0', '-1', '2.5', 'A', '11', '01', '1e1', "5'", null]) {
    await place({ table }).expect(400);
  }
  await owner.get('/api/owner/orders').expect(200, []);
  for (const table of ['1', '10']) {
    await place({ table, items: [{ ...item, price: 1 }] }).expect(409);
  }
  await place({ items: [{ ...item, price: 1 }] }).expect(409);
  await place({ items: [{ ...item, quantity: -1 }] }).expect(400);
  const mealPath = '/api/dishes/' + dish.id;
  await owner.patch(mealPath).send({ meals: ['Invalid'] }).expect(400);
  const offHours = ['Breakfast', 'Lunch', 'Dinner'].filter(name => name !== serviceAt().name);
  await owner.patch(mealPath).send({ meals: offHours }).expect(200);
  assert.ok(!(await customer.get('/api/menus/' + slug)).body.dishes.some(d => d.id === dish.id));
  await place().expect(409);
  await owner.patch(mealPath).send({ meals: [] }).expect(200);
  const { body } = await place().expect(201);
  assert.equal(body.total, dish.price * 2);
  await place().expect(200);
  const tickets = (await owner.get('/api/owner/orders').expect(200)).body;
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].email, undefined);
  await other.owner.get('/api/owner/orders').expect(200, []);
  const update = '/api/owner/orders/' + order.id;
  const movePath = path + '/' + order.id + '/table';
  const move = (previous, table) => customer.patch(movePath).send({ previous, table });
  await move('7', '11').expect(400);
  await other.owner.patch(update + '/table').send({ previous: '7', table: '1' }).expect(409);
  await move('7', '10').expect(200);
  await move('7', '1').expect(409);
  await owner.patch(update).send({ status: 'Preparing', table: '7' }).expect(409);
  assert.equal((await owner.get('/api/owner/orders')).body[0].table, '10');
  await other.owner.patch(update).send({ status: 'Preparing' }).expect(409);
  for (const status of ['Preparing', 'Ready', 'Served']) {
    await owner.patch(update).send({ status }).expect(200);
    if (status === 'Preparing') {
      await move('10', '2').expect(409);
      await owner.patch(update + '/table').send({ previous: '10', table: '1' }).expect(200);
      const corrected = (await customer.get(path)).body[0];
      assert.equal(corrected.table, '1');
      assert.equal(corrected.total, body.total);
      assert.equal(corrected._id, order.id);
    }
    assert.equal((await customer.get(path)).body[0].status, status);
  }
  await owner.patch(update + '/table').send({ previous: '1', table: '2' }).expect(409);
  await owner.patch('/api/dishes/' + dish.id).send({ available: false }).expect(200);
  await place({ id: randomUUID() }).expect(409);
  const demo = (await customer.get('/api/menus/olive-table')).body.dishes[0];
  await customer.post('/api/customer/orders/olive-table').send({
    ...order, id: randomUUID(), items: [{ id: demo.id, price: demo.price, quantity: 3 }],
  }).expect(201);
  await customer.get('/api/customer/orders').expect(404);
  const history = (await customer.get(path).expect(200)).body;
  assert.equal(history.length, 1);
  assert.equal(history[0].items[0].name, dish.name);
  assert.equal(history[0].items[0].quantity, 2);
  assert.equal(history[0].visit, undefined);
  const demos = (await customer.get('/api/customer/orders/olive-table').expect(200)).body;
  assert.equal(demos.length, 1);
  assert.equal(demos[0].items[0].name, demo.name);
  assert.equal(demos[0].status, 'Demo');
  assert.equal((await owner.get('/api/owner/orders')).body.length, 1);
  const second = request.agent(app);
  const another = { intent: 'customer', email: 'another@example.test' };
  await second.post('/api/email/send').send(another).expect(200);
  await second.post('/api/email/verify').send({ ...another, code: inbox.get(another.email) }).expect(200);
  await second.get(path).expect(200, []);
  await customer.post('/api/customer/logout').send({}).expect(200);
  await customer.get(path).expect(401);
  await customer.post('/api/email/send').send(auth).expect(200);
  await customer.post('/api/email/verify').send({ ...auth, code: inbox.get(auth.email) }).expect(200);
  await customer.get(path).expect(200, []);
  await customer.get('/api/customer/orders/olive-table').expect(200, []);
  assert.equal((await owner.get('/api/owner/orders')).body.length, 1);
});
