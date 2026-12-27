import { createApp } from './app.js';

try { process.loadEnvFile('.env'); } catch { /* no .env file */ }

const { DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, TICK_MS, PORT = 3000 } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required (see .env.example)');

const app = await createApp({
  databaseUrl: DATABASE_URL, jwtSecret: JWT_SECRET, adminEmail: ADMIN_EMAIL, adminPassword: ADMIN_PASSWORD,
  tickMs: Number(TICK_MS) || 2500,
});
app.server.listen(PORT, () => {
  console.log(`Krikbuzz Live on http://localhost:${PORT}`);
  app.startSimulator();
});
