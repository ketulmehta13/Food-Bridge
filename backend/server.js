import http from 'node:http';
import app from './src/app.js';
import { env, checkRuntimeConfig } from './src/config/env.js';
import { connectDB } from './src/config/db.js';
import { initSocket } from './src/sockets/index.js';
import { startJobs } from './src/jobs/index.js';

// Connect to MongoDB first, then start accepting requests.
const start = async () => {
  // Refuse to run with missing/weak secrets or no database (instead of running insecurely).
  const { errors, warnings } = checkRuntimeConfig();
  warnings.forEach((w) => console.warn(`Config warning: ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`Config error: ${e}`));
    console.error("Fix backend/.env (see .env.example) and start again.");
    process.exit(1);
  }

  await connectDB();
  // One HTTP server for the REST API and Socket.io (served at /api/socket.io).
  const server = http.createServer(app);
  initSocket(server);
  server.listen(env.PORT, () => {
    console.log(`Server running on port ${env.PORT} (${env.NODE_ENV})`);
    startJobs(); // scheduled jobs (no-op in tests or when ENABLE_JOBS=false)
  });
};

start();
