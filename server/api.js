import { installOrders } from './orders.js';
import { currentMenu, periods } from '../shared/meals.js';
import { randomBytes } from 'node:crypto';
import express from 'express';
import { sample } from '../shared/sample.js';
import { installAccounts, invalid, text } from './accounts.js';
import { pendingImages } from './images.js';

function checkFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
      Object.keys(body).some(key => !allowed.includes(key))) invalid('Check the fields in your request.');
}

async function editProfile(menu, data, files) {
  checkFields(data, ['name', 'location', 'tagline', 'offer', 'categories', 'logo', 'cover', 'tableLimit']);
  if ('tableLimit' in data) {
    const limit = data.tableLimit;
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1)) invalid('Enter a positive whole number of tables.');
    menu.tableLimit = limit;
  }
  if ('name' in data) menu.name = text(data.name, 80, 'Restaurant name', true);
  if ('location' in data) menu.location = text(data.location, 120, 'Location');
  if ('tagline' in data) menu.tagline = text(data.tagline, 120, 'Tagline');
  if ('offer' in data) menu.offer = text(data.offer, 160, 'Offer');
  if ('categories' in data) {
    if (!Array.isArray(data.categories) || !data.categories.length || data.categories.length > 24) {
      invalid('Keep between 1 and 24 categories.');
    }
    const names = data.categories.map(item => text(item, 36, 'Category', true));
    if (new Set(names.map(name => name.toLowerCase())).size !== names.length) invalid('Use distinct category names.');
    if (menu.dishes.some(dish => !names.includes(dish.category))) invalid('Move the dishes in that category first.');
    menu.categories = names;
  }
  menu.logo = await files.replace(data.logo, menu.logo, 420);
  menu.cover = await files.replace(data.cover, menu.cover, 1800);
}

async function editDish(menu, data, dish, files) {
  checkFields(data, ['name', 'description', 'category', 'price', 'veg', 'featured', 'available', 'image', 'meals']);
  if ('meals' in data && (!Array.isArray(data.meals) || data.meals.length > periods.length ||
      new Set(data.meals).size !== data.meals.length || data.meals.some(name => !periods.some(p => p.name === name)))) {
    invalid('Choose valid meal times.');
  }
  const updated = { description: '', available: true, featured: false, ...dish, ...data };
  updated.name = text(updated.name, 80, 'Dish name', true);
  updated.description = text(updated.description, 400, 'Description');
  if (!menu.categories.includes(updated.category)) invalid('Choose an existing category.');
  const price = updated.price;
  if (!Number.isFinite(price) || price < 0 || price > 999999.99 || Number(price.toFixed(2)) !== price) {
    invalid('Enter a price between ₹0 and ₹999,999.99 with up to two decimal places.');
  }
  for (const flag of ['veg', 'available', 'featured']) {
    if (typeof updated[flag] !== 'boolean') invalid('Choose a valid value for ' + flag + '.');
  }
  updated.image = await files.replace(data.image, dish.image);
  Object.assign(dish, updated);
}

// One process fans changes out to its open tabs. Clients refetch on reconnect.
function liveMenus(app) {
  const rooms = new Map();
  function subscribe(slug, res) {
    const room = rooms.get(slug) ?? new Set();
    rooms.set(slug, room);
    room.add(res);
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    const keepalive = setInterval(() => res.write(': listening\n\n'), 20000);
    res.once('close', () => {
      clearInterval(keepalive);
      room.delete(res);
      if (!room.size) rooms.delete(slug);
    });
  }
  function announce(slug, revision) {
    for (const res of rooms.get(slug) ?? []) res.write('data: ' + JSON.stringify({ revision }) + '\n\n');
  }
  app.locals.closeStreams = () => {
    for (const room of rooms.values()) for (const client of room) client.end();
  };
  return { subscribe, announce };
}

export function createApp(db, deliver, deliverOffer) {
  const app = express();
  const restaurants = db.collection('restaurants');
  const images = db.collection('images');
  const live = liveMenus(app);
  app.disable('x-powered-by');

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('origin');
      const site = req.get('sec-fetch-site');
      if ((origin && origin !== req.protocol + '://' + req.get('host')) || (site && site !== 'same-origin')) {
        invalid('Make this change from MenuLive.', 403);
      }
      if (req.is('*/*') && !req.is('application/json')) invalid('Expected a JSON request.', 415);
    }
    next();
  });
  // Up to two base64-encoded 2 MiB uploads (logo and cover) in a profile edit.
  app.use('/api', express.json({ limit: '6mb' }));
  installAccounts(app, db, deliver, deliverOffer);
  installOrders(app, db);

  app.get('/api/menus/:slug', async (req, res) => {
    const slug = req.params.slug;
    if (slug === sample.slug) return res.json(currentMenu(sample));
    const record = await restaurants.findOne({ _id: slug }, { projection: { menu: 1 } });
    if (!record) invalid('Menu not found.', 404);
    res.json(currentMenu(record.menu));
  });

  app.get('/api/menus/:slug/events', async (req, res) => {
    const slug = req.params.slug;
    if (slug !== sample.slug && !await restaurants.findOne({ _id: slug }, { projection: { _id: 1 } })) {
      invalid('Menu not found.', 404);
    }
    if (!res.destroyed) live.subscribe(slug, res);
  });

  app.post('/api/menus/:slug/views', async (req, res) => {
    if (req.params.slug === sample.slug) return res.sendStatus(204);
    const { dishId } = req.body ?? {};
    const filter = { _id: req.params.slug };
    const hour = new Date(Date.now() + 330 * 60000).getUTCHours(); // IST (UTC+05:30)
    let increments = { 'stats.views': 1, ['stats.hours.' + hour]: 1 };
    if (dishId !== undefined) {
      if (typeof dishId !== 'string' || !/^[a-f0-9]{24}$/.test(dishId)) invalid('Invalid dish ID.');
      filter['menu.dishes.id'] = dishId;
      increments = { ['stats.dishes.' + dishId]: 1 };
    }
    const result = await restaurants.updateOne(filter, { $inc: increments });
    if (!result.matchedCount) invalid('Menu or dish not found.', 404);
    res.sendStatus(204);
  });

  app.get('/api/images/:id', async (req, res) => {
    const image = await images.findOne({ _id: req.params.id });
    if (!image) invalid('Photo not found.', 404);
    res.set({ 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.type('image/webp').send(image.data.buffer);
  });

  app.get('/api/owner', (req, res) => {
    const { menu, stats } = req.restaurant;
    res.json({ ...menu, stats: { views: 0, dishes: {}, hours: {}, ...stats } });
  });

  // Compare the revision atomically so two editing tabs never silently lose an update.
  function change(edit, status = 200) {
    return async (req, res) => {
      const { _id, menu, revision } = req.restaurant;
      const files = pendingImages(images);
      await edit(menu, req, files);
      await files.store();
      const result = await restaurants.updateOne({ _id, revision }, { $set: { menu }, $inc: { revision: 1 } });
      const saved = Boolean(result.matchedCount);
      await files.clean(saved).catch(err => console.error('Photo cleanup failed', err.name));
      if (!saved) invalid('Another edit was saved. Refresh your menu and try again.', 409);
      live.announce(_id, revision + 1);
      res.status(status).json(menu);
    };
  }

  app.patch('/api/owner', change((menu, req, files) => editProfile(menu, req.body, files)));
  app.post('/api/dishes', change(async (menu, req, files) => {
    if (menu.dishes.length >= 200) invalid('A menu can contain up to 200 dishes.');
    const dish = { id: randomBytes(12).toString('hex') };
    await editDish(menu, req.body, dish, files);
    menu.dishes.push(dish);
  }, 201));
  app.patch('/api/dishes/:id', change(async (menu, req, files) => {
    const dish = menu.dishes.find(d => d.id === req.params.id);
    if (!dish) invalid('Dish not found.', 404);
    await editDish(menu, req.body, dish, files);
  }));
  app.delete('/api/dishes/:id', change(async (menu, req, files) => {
    const index = menu.dishes.findIndex(d => d.id === req.params.id);
    if (index < 0) invalid('Dish not found.', 404);
    const [removed] = menu.dishes.splice(index, 1);
    await files.replace('', removed.image);
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API route.' }));
  app.use('/api', (err, req, res, next) => {
    if (err.clientMessage) return res.status(err.status).json({ error: err.clientMessage });
    if (err.status === 413) return res.status(413).json({ error: 'Request too large.' });
    if (err.status === 415) return res.status(415).json({ error: 'Expected UTF-8 JSON.' });
    if (err.status === 400) return res.status(400).json({ error: 'Invalid request.' });
    console.error('Menu request failed', err.name, err.code);
    res.status(500).json({ error: 'Could not reach the menu. Please try again.' });
  });
  return app;
}
