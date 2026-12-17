import { MongoClient } from 'mongodb';
import { createApp } from '../server/api.js';

let app;
export default function handler(req, res) {
  if (!process.env.MONGODB_URI) return res.status(503).json({ error: 'Database unavailable.' });
  if (!app) {
    const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 7000 });
    app = createApp(client.db('menulive'));
    app.set('trust proxy', 1);
  }
  return app(req, res);
}
