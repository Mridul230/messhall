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

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (!Number.isSafeInteger(decoded.studentId) || decoded.studentId < 1) throw new Error('Invalid token');
    const student = await prisma.student.findUnique({ where: { id: decoded.studentId }, select: { id: true, role: true } });
    if (!student) return res.status(401).json({ error: 'Invalid or expired token' });
    req.student = { studentId: student.id, role: student.role };
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (req.student.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  next();
}

const isPositiveId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;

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
    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.length > 100 || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Provide a valid name, email and password (12-72 bytes)' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const student = await prisma.student.create({ data: { name: name.trim(), email: email.toLowerCase(), passwordHash } });
    res.status(201).json({ id: student.id, name: student.name, email: student.email });
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: 'Could not create student account' });
  }
});

app.post('/students/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') return res.status(400).json({ error: 'Email and password are required' });
    const student = await prisma.student.findUnique({ where: { email: email.toLowerCase() } });
    if (!student) return res.status(401).json({ error: 'Invalid email or password' });
    const isValid = await bcrypt.compare(password, student.passwordHash);
    if (!isValid) return res.status(401).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ studentId: student.id }, config.jwtSecret, { expiresIn: '1d' });
    res.json({ token, student: { id: student.id, name: student.name, role: student.role } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/students/me', requireAuth, async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.student.studentId } });
  if (!student) return res.status(401).json({ error: 'Student not found' });
  res.json({ id: student.id, name: student.name, email: student.email, role: student.role });
});

app.get('/students/lookup', requireAuth, async (req, res) => {
  const email = req.query.email;
  if (typeof email !== 'string' || !email.trim()) return res.status(400).json({ error: 'Email is required' });
  const student = await prisma.student.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, name: true } });
  if (!student) return res.status(404).json({ error: 'Student not found' });
  res.json(student);
});

// ---------- BATCHES ----------

app.post('/batches', requireAuth, requireAdmin, async (req, res) => {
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

app.post('/pools', requireAuth, requireAdmin, async (req, res) => {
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
  const { poolId, studentIds } = req.body ?? {};
  if (!isPositiveId(poolId) || !Array.isArray(studentIds) || studentIds.some((id) => !isPositiveId(id)) || new Set(studentIds).size !== studentIds.length || !studentIds.includes(req.student.studentId)) {
    return res.status(400).json({ error: 'Provide a valid pool and distinct student IDs including yourself' });
  }
  const groupSize = studentIds.length;

  if (groupSize < 1 || groupSize > 4) {
    return res.status(400).json({ error: 'Group size must be between 1 and 4' });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock members in a stable order so concurrent requests cannot reserve
      // the same student twice in one batch, even across different pools.
      for (const studentId of [...studentIds].sort((a, b) => a - b)) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(17001, ${studentId}::integer)::text`;
      }
      const memberCount = await tx.student.count({ where: { id: { in: studentIds } } });
      if (memberCount !== studentIds.length) throw new Error('STUDENT_NOT_FOUND');
      const pool = await tx.pool.findUnique({ where: { id: poolId }, select: { batchId: true } });
      if (!pool) throw new Error('POOL_NOT_FOUND');
      const existing = await tx.bookingMember.findFirst({
        where: { studentId: { in: studentIds }, booking: { status: 'CONFIRMED', pool: { batchId: pool.batchId } } },
      });
      if (existing) throw new Error('ALREADY_BOOKED');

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
          organizerId: req.student.studentId,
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
    if (error.message === 'POOL_NOT_FOUND') return res.status(404).json({ error: 'Pool not found' });
    if (error.message === 'STUDENT_NOT_FOUND') return res.status(400).json({ error: 'A group member does not exist' });
    if (error.message === 'ALREADY_BOOKED') return res.status(409).json({ error: 'A group member already has a booking for this batch' });
    console.error(error);
    res.status(400).json({ error: 'Could not create booking' });
  }
});

app.get('/bookings/me', requireAuth, async (req, res) => {
  const bookings = await prisma.booking.findMany({
    where: { members: { some: { studentId: req.student.studentId } } },
    include: { pool: { include: { batch: true } }, members: { include: { student: { select: { id: true, name: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(bookings);
});

app.patch('/bookings/:id/cancel', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const bookingId = Number(id);
    if (!isPositiveId(bookingId)) return res.status(400).json({ error: 'Invalid booking ID' });

    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });

      if (!booking) {
        throw new Error('NOT_FOUND');
      }
      if (booking.organizerId !== req.student.studentId) throw new Error('FORBIDDEN');
      if (booking.status === 'CANCELLED') {
        throw new Error('ALREADY_CANCELLED');
      }

      const updated = await tx.booking.updateMany({
        where: { id: bookingId, status: 'CONFIRMED' },
        data: { status: 'CANCELLED' },
      });
      if (updated.count !== 1) throw new Error('ALREADY_CANCELLED');

      // Give the seats back to the pool
      await tx.pool.update({
        where: { id: booking.poolId },
        data: { remainingSeats: { increment: booking.groupSize } },
      });

      return { ...booking, status: 'CANCELLED' };
    });

    res.json(result);
    io.emit('poolUpdated', { poolId: result.poolId });
  } catch (error) {
    if (error.message === 'NOT_FOUND') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    if (error.message === 'FORBIDDEN') return res.status(403).json({ error: 'Only the organizer can cancel this booking' });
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
