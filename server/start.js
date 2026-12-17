import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import express from 'express';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { createApp } from './api.js';

const port = Number(process.env.PORT || 3100);
const host = process.env.HOST || '127.0.0.1';
let mongo, client;

async function connect() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    const dbPath = resolve('.local/data');
    await mkdir(dbPath, { recursive: true });
    mongo = await MongoMemoryServer.create({
      binary: { downloadDir: resolve('.local/bin') },
      instance: { dbPath, ip: '127.0.0.1', storageEngine: 'wiredTiger', launchTimeout: 60000 },
    });
    uri = mongo.getUri();
  }
  client = await new MongoClient(uri, { serverSelectionTimeoutMS: 10000 }).connect();
  return client.db('menulive');
}

async function disconnect() {
  await client?.close();
  await mongo?.stop({ doCleanup: false });
}

try {
  const db = await connect();
  const app = createApp(db);
  const dist = resolve('client/dist');
  app.use(express.static(dist));
  app.get(['/owner', '/m/:slug'], (req, res) => res.sendFile(resolve(dist, 'index.html')));
  const server = app.listen(port, host, () => {
    console.log('MenuLive listening at http://' + host + ':' + server.address().port);
  });
  server.once('error', async error => {
    console.error('Could not start server:', error.code);
    await disconnect();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      app.locals.closeStreams?.();
      server.close(disconnect);
    });
  }
} catch (error) {
  console.error('Startup failed. Check MongoDB and the server settings.', error.name, error.code || '');
  await disconnect();
  process.exitCode = 1;
}
