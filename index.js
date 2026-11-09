import { createServer } from 'http';
import { Server } from 'socket.io';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { loadConfig } from './config.js';
import { createHttpCorsOptions, createSocketAllowRequest, createSocketCorsOptions } from './cors-options.js';

const config = loadConfig();
const httpCorsOptions = createHttpCorsOptions(config.corsOrigins);
const socketCorsOptions = createSocketCorsOptions(config.corsOrigins);
const socketAllowRequest = createSocketAllowRequest(config.corsOrigins);

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    req.student = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: socketCorsOptions,
  allowRequest: socketAllowRequest,
});

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});
const prisma = new PrismaClient();
app.use(cors(httpCorsOptions));
app.use(express.json());

app.get('/', (req, res) => {
  res.json({ message: 'MessHall API is running' });
});

// ---------- AUTH ----------

app.post('/students/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const passwordHash = await bcrypt.hash(password, 10);
    const student = await prisma.student.create({ data: { name, email, passwordHash } });
    res.status(201).json({ id: student.id, name: student.name, email: student.email });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not create student account' });
  }
});

app.post('/students/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const student = await prisma.student.findUnique({ where: { email } });
    if (!student) return res.status(401).json({ error: 'Invalid email or password' });
    const isValid = await bcrypt.compare(password, student.passwordHash);
    if (!isValid) return res.status(401).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ studentId: student.id }, config.jwtSecret, { expiresIn: '1d' });
    res.json({ token, student: { id: student.id, name: student.name } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/students/me', requireAuth, async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.student.studentId } });
  res.json({ id: student.id, name: student.name, email: student.email });
});

// ---------- BATCHES ----------

app.post('/batches', requireAuth, async (req, res) => {
  try {
    const { date, startTime, endTime } = req.body;
    const batch = await prisma.batch.create({
      data: { date: new Date(date), startTime, endTime },
    });
    res.status(201).json(batch);
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not create batch' });
  }
});

app.get('/batches', async (req, res) => {
  try {
    const batches = await prisma.batch.findMany({ include: { pools: true } });
    res.json(batches);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not fetch batches' });
  }
});

// ---------- POOLS ----------

app.post('/pools', requireAuth, async (req, res) => {
  try {
    const { batchId, type, capacity } = req.body;
    const pool = await prisma.pool.create({
      data: { batchId, type, capacity, remainingSeats: capacity },
    });
    res.status(201).json(pool);
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not create pool' });
  }
});

app.get('/pools', async (req, res) => {
  try {
    const pools = await prisma.pool.findMany({ include: { batch: true } });
    res.json(pools);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not fetch pools' });
  }
});

// ---------- BOOKINGS ----------

app.post('/bookings', requireAuth, async (req, res) => {
  const { poolId, studentIds } = req.body; // studentIds: array of 1-4 student IDs
  const groupSize = studentIds.length;

  if (groupSize < 1 || groupSize > 4) {
    return res.status(400).json({ error: 'Group size must be between 1 and 4' });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Atomic conditional decrement — this is the critical line
      const updateResult = await tx.pool.updateMany({
        where: {
          id: poolId,
          remainingSeats: { gte: groupSize }, // only proceeds if enough seats exist
        },
        data: {
          remainingSeats: { decrement: groupSize },
        },
      });

      if (updateResult.count === 0) {
        throw new Error('NOT_ENOUGH_SEATS');
      }

      const booking = await tx.booking.create({
        data: {
          poolId,
          groupSize,
          members: {
            create: studentIds.map((studentId) => ({ studentId })),
          },
        },
        include: { members: true },
      });

      return booking;
    });

    res.status(201).json(result);
    io.emit('poolUpdated', { poolId: result.poolId });
  } catch (error) {
    if (error.message === 'NOT_ENOUGH_SEATS') {
      return res.status(409).json({ error: 'Not enough seats remaining in this pool' });
    }
    console.error(error);
    res.status(400).json({ error: 'Could not create booking' });
  }
});

app.patch('/bookings/:id/cancel', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: parseInt(id) } });

      if (!booking) {
        throw new Error('NOT_FOUND');
      }
      if (booking.status === 'CANCELLED') {
        throw new Error('ALREADY_CANCELLED');
      }

      const updatedBooking = await tx.booking.update({
        where: { id: parseInt(id) },
        data: { status: 'CANCELLED' },
      });

      // Give the seats back to the pool
      await tx.pool.update({
        where: { id: booking.poolId },
        data: { remainingSeats: { increment: booking.groupSize } },
      });

      return updatedBooking;
    });

    res.json(result);
    io.emit('poolUpdated', { poolId: result.poolId });
  } catch (error) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    if (error.message === 'ALREADY_CANCELLED') {
      return res.status(400).json({ error: 'Booking is already cancelled' });
    }
    console.error(error);
    res.status(400).json({ error: 'Could not cancel booking' });
  }
});

httpServer.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
});
