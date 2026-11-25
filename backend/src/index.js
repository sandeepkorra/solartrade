import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import cors from 'cors';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import api from './routes/api.js';
import { simulateReading } from './services/simulation.js';

const app = express();
const server = http.createServer(app);
const clientOrigins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',');
export const io = new Server(server, { cors: { origin: clientOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] } });
app.set('io', io);
app.use(cors({ origin: clientOrigins }));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ success: true, service: 'Sunshare API', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
app.use('/api', api);
app.use((req, res) => res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.path}` }));
app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.name === 'ValidationError' || err.name === 'CastError' ? 400 : err.code === 11000 ? 409 : err.status || 500;
  res.status(status).json({ success: false, message: status === 500 ? 'Internal server error' : err.message, ...(process.env.NODE_ENV === 'development' && status === 500 ? { detail: err.message } : {}) });
});

const port = Number(process.env.PORT || 4000);
try {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/solar_trade');
  console.log('Connected to MongoDB');
  const interval = Number(process.env.SIMULATION_INTERVAL_MS || 10000);
  setInterval(() => simulateReading(io).catch((error) => console.error('Meter simulation:', error.message)), interval);
} catch (error) {
  console.error('MongoDB connection failed:', error.message);
  process.exitCode = 1;
}

io.on('connection', (socket) => {
  const token = socket.handshake.auth?.token;
  if (token) {
    try {
      const identity = jwt.verify(token, process.env.JWT_SECRET);
      socket.join(`user:${identity.id}`);
    } catch {
      socket.disconnect(true);
      return;
    }
  }
  socket.emit('connected', { message: 'Live grid updates enabled' });
});
server.listen(port, () => console.log(`Sunshare API listening on http://localhost:${port}`));
