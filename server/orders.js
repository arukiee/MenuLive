import { invalid, text } from './accounts.js';
import { sample } from '../shared/sample.js';
import { inService, serviceAt } from '../shared/meals.js';
import { validTable, tableHint } from '../shared/tables.js';

export function installOrders(app, db) {
  const orders = db.collection('orders');
  const restaurants = db.collection('restaurants');
  let indexes;
  const ready = () => indexes ??= Promise.all([
    orders.createIndex({ slug: 1, createdAt: -1 }),
    orders.createIndex({ visit: 1, slug: 1, createdAt: -1 }),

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
    const lookup = () => orders.findOne({ _id: id, email, slug, visit: req.visit }, { projection: { visit: 0 } });
    function replay({ originalTable, ...receipt }) {
      const sameCart = items.length === receipt.items.length && items.every((item, index) => {
        const line = receipt.items[index];
        return item?.id === line.id && item.price === line.price && item.quantity === line.quantity;
      });
      if ((originalTable ?? receipt.table) !== seat || !sameCart) {
        invalid('This order was already placed with different details. Check My Orders.', 409);
      }
      return res.json(receipt);
    }
    const previous = await lookup();
    if (previous) return replay(previous);
    const demo = slug === sample.slug;
    const menu = demo ? sample : (await restaurants.findOne({ _id: slug }, { projection: { menu: 1 } }))?.menu;
    if (!menu) invalid('Restaurant not found.', 404);
    if (!validTable(seat, menu.tableLimit)) invalid(tableHint(menu.tableLimit));
    const seen = new Set();
    const service = serviceAt();
    let total = 0;
    const lines = items.map(item => {
      const dish = menu.dishes.find(d => d.id === item?.id);
      if (!dish?.available || !inService(dish, service) || item.price !== dish.price) invalid('The menu changed. Review your cart.', 409);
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
    try { await orders.insertOne({ ...order, originalTable: seat, visit: req.visit }); }
    catch (err) {
      if (err.code !== 11000) throw err;
      const existing = await lookup();
      if (!existing) invalid('Order ID unavailable.', 409);
      return replay(existing);
    }
    res.status(201).json(order);
  });

  app.get('/api/customer/orders/:slug', async (req, res) => {
    await ready();
    const filter = { email: req.customer, visit: req.visit, slug: req.params.slug };
    res.json(await orders.find(filter, { projection: { email: 0, visit: 0, originalTable: 0 } })
      .sort({ createdAt: -1 }).toArray());
  });
  app.get('/api/owner/orders', async (req, res) => {
    await ready();
    const slug = req.restaurant._id;
    const active = ['Placed', 'Preparing', 'Ready'];
    const list = statuses => orders.find({ slug, status: { $in: statuses } }, { projection: { email: 0, visit: 0, originalTable: 0 } })
      .sort({ createdAt: -1 });
    res.json([...(await list(active).toArray()), ...(await list(['Served', 'Declined']).limit(30).toArray())]);
  });
  async function moveTable(req, res) {
    const owner = !!req.restaurant;
    const slug = owner ? req.restaurant._id : req.params.slug;
    const { previous, table } = req.body ?? {};
    const menu = owner ? req.restaurant.menu :
      (await restaurants.findOne({ _id: slug }, { projection: { 'menu.tableLimit': 1 } }))?.menu;
    if (!menu) invalid('Restaurant unavailable.', 404);
    if (!validTable(table, menu.tableLimit)) invalid(tableHint(menu.tableLimit));
    if (typeof previous !== 'string' || previous === table) invalid('Choose a different table.');
    const scope = owner ? { status: { $in: ['Placed', 'Preparing', 'Ready'] } } :
      { status: 'Placed', email: req.customer, visit: req.visit };
    const result = await orders.updateOne({ _id: req.params.id, slug, table: previous, ...scope },
      { $set: { table, previousTable: previous } });
    if (!result.modifiedCount) invalid('Order changed. Check the latest ticket or ask staff for help.', 409);
    res.json({ table, previousTable: previous });
  }
  app.patch('/api/owner/orders/:id/table', moveTable);
  app.patch('/api/customer/orders/:slug/:id/table', moveTable);
  app.patch('/api/owner/orders/:id', async (req, res) => {
    const status = req.body?.status;
    const from = new Map([['Preparing', 'Placed'], ['Declined', 'Placed'], ['Ready', 'Preparing'], ['Served', 'Ready']]);
    if (!from.has(status)) invalid('Invalid order status.');
    const filter = { _id: req.params.id, slug: req.restaurant._id, status: from.get(status) };
    if (typeof req.body.table === 'string') filter.table = req.body.table;
    const result = await orders.updateOne(filter,
      { $set: { status } });
    if (!result.modifiedCount) invalid('Order unavailable or already updated.', 409);
    res.json({ status });
  });
}
