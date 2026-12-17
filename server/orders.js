import { invalid, text } from './accounts.js';
import { sample } from '../shared/sample.js';

export function installOrders(app, db) {
  const orders = db.collection('orders');
  const restaurants = db.collection('restaurants');
  let indexes;
  const ready = () => indexes ??= Promise.all([
    orders.createIndex({ slug: 1, createdAt: -1 }),
    orders.createIndex({ email: 1, slug: 1, createdAt: -1 }),
    orders.createIndex({ email: 1, createdAt: -1 }),
    orders.createIndex({ demoExpiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);

  app.post('/api/customer/orders/:slug', async (req, res) => {
    const { slug } = req.params;
    const { items, id, table } = req.body ?? {};
    if (!/^[a-f0-9-]{36}$/.test(String(id)) || typeof id !== 'string') invalid('Invalid order ID.');
    if (!Array.isArray(items) || !items.length || items.length > 50) invalid('Choose 1–50 dishes.');
    const seat = text(table, 30, 'Table number', true);
    const email = req.customer;
    await ready();
    const previous = await orders.findOne({ _id: id, email, slug });
    if (previous) return res.json(previous);
    const demo = slug === sample.slug;
    const menu = demo ? sample : (await restaurants.findOne({ _id: slug }, { projection: { menu: 1 } }))?.menu;
    if (!menu) invalid('Restaurant not found.', 404);
    const seen = new Set();
    let total = 0;
    const lines = items.map(item => {
      const dish = menu.dishes.find(d => d.id === item?.id);
      if (!dish?.available || item.price !== dish.price) invalid('The menu changed. Review your cart.', 409);
      if (seen.has(dish.id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
        invalid('Choose 1–20 portions per dish.');
      }
      seen.add(dish.id);
      total += Math.round(dish.price * 100) * item.quantity;
      return { id: dish.id, name: dish.name, price: dish.price, quantity: item.quantity };
    });
    const order = { _id: id, slug, email, table: seat, items: lines, total: total / 100,
      createdAt: new Date(), status: demo ? 'Demo' : 'Placed' };
    order.restaurantName = menu.name;
    if (demo) order.demoExpiresAt = new Date(Date.now() + 86400000);
    try { await orders.insertOne(order); }
    catch (err) {
      if (err.code !== 11000) throw err;
      const existing = await orders.findOne({ _id: id, email, slug });
      if (!existing) invalid('Order ID unavailable.', 409);
      return res.json(existing);
    }
    res.status(201).json(order);
  });

  app.get(['/api/customer/orders', '/api/customer/orders/:slug'], async (req, res) => {
    await ready();
    const filter = { email: req.customer };
    if (req.params.slug) filter.slug = req.params.slug;
    const history = await orders.find(filter, { projection: { email: 0 } })
      .sort({ createdAt: -1 }).limit(50).toArray();
    const missing = [...new Set(history.filter(o => !o.restaurantName).map(o => o.slug))];
    if (missing.length) {
      const names = await restaurants.find({ _id: { $in: missing } }, { projection: { 'menu.name': 1 } }).toArray();
      for (const order of history) order.restaurantName ??= names.find(r => r._id === order.slug)?.menu.name;
    }
    res.json(history);
  });
  app.get('/api/owner/orders', async (req, res) => {
    await ready();
    const slug = req.restaurant._id;
    const active = ['Placed', 'Preparing', 'Ready'];
    const list = statuses => orders.find({ slug, status: { $in: statuses } }, { projection: { email: 0 } })
      .sort({ createdAt: -1 });
    res.json([...(await list(active).toArray()), ...(await list(['Served', 'Declined']).limit(30).toArray())]);
  });
  app.patch('/api/owner/orders/:id', async (req, res) => {
    const status = req.body?.status;
    const from = new Map([['Preparing', 'Placed'], ['Declined', 'Placed'], ['Ready', 'Preparing'], ['Served', 'Ready']]);
    if (!from.has(status)) invalid('Invalid order status.');
    const result = await orders.updateOne({ _id: req.params.id, slug: req.restaurant._id, status: from.get(status) },
      { $set: { status } });
    if (!result.modifiedCount) invalid('Order unavailable or already updated.', 409);
    res.json({ status });
  });
}
