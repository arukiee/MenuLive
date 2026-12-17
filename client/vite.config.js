import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Use the same project-root .env as the Express server.
const proxy = { '/api': { target: 'http://127.0.0.1:3100', changeOrigin: false } };
export default defineConfig({
  define: { 'import.meta.env.VITE_POLL_MENU': JSON.stringify(process.env.VERCEL ? 'true' : 'false') },
  envDir: fileURLToPath(new URL('../', import.meta.url)),
  server: { host: '127.0.0.1', proxy },
  preview: { host: '127.0.0.1', proxy },
});
