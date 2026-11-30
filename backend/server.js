import http from 'node:http';
import app from './src/app.js';
import { env } from './src/config/env.js';
import { connectDB } from './src/config/db.js';
import { initSocket } from './src/sockets/index.js';
import { startJobs } from './src/jobs/index.js';

// Connect to MongoDB first, then start accepting requests.
const start = async () => {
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
