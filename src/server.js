import 'dotenv/config';
import http from 'http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { configureCloudinary } from './config/cloudinary.js';
import { configureSockets } from './sockets/index.js';

const port = process.env.PORT || 5000;
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters');
}

const app = createApp();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }
});
app.set('io', io);
configureCloudinary();
configureSockets(io);

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the other server or set a different PORT in backend/.env.`);
  } else {
    console.error('HTTP server failed:', error.message);
  }
  process.exit(1);
});

connectDatabase()
  .then(() => server.listen(port, () => console.log(`PulseWorks API listening on port ${port}`)))
  .catch(error => {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  });
