import { rateLimit } from 'express-rate-limit';
import { approvedId } from './approvals.js';
import { randomBytes } from 'node:crypto';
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

async function identity(token) {
  const { studentId } = jwt.verify(token, config.jwtSecret);
  if (!Number.isSafeInteger(studentId) || studentId < 1) throw new Error('Invalid identity');
  const student = await prisma.student.findUniqueOrThrow({
    where: { id: studentId }, select: { role: true, organizationId: true },
  });
  return { studentId, ...student };
}

async function requireAuth(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    if (!header.startsWith('Bearer ')) return res.sendStatus(401);
    req.student = await identity(header.slice(7));
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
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

const room = id => 'organization:' + id;
io.use(async (socket, next) => {
  try {
    socket.data.student = await identity(socket.handshake.auth.token);
    next();
  } catch {
    next(new Error('Sign in required'));
  }
});
io.on('connection', socket => socket.join(room(socket.data.student.organizationId)));
const prisma = new PrismaClient();
app.use(cors(httpCorsOptions));
app.use(express.json({ limit: '16kb' }));
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
const throttle = (limit, windowMs, options = {}) => rateLimit({
  windowMs, limit, legacyHeaders: false, standardHeaders: 'draft-7',
  message: { error: 'Too many requests. Wait a few minutes and try again.' },
  ...options,
});
app.use(['/organizations', '/students/login', '/students/signup', '/admin/recover'],
  throttle(30, 10 * 60_000, { skipSuccessfulRequests: true }));
app.use(['/organizations', '/students/signup'], throttle(60, 10 * 60_000));
const perStudent = throttle(60, 60_000, { keyGenerator: req => String(req.student.studentId) });
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/', (req, res) => {
  res.json({ message: 'MessHall API is running' });
});

// ---------- AUTH ----------

function session(student) {
  const { id, name, role, organization } = student;
  const token = jwt.sign({ studentId: id }, config.jwtSecret, { expiresIn: '1d' });
  return { token, student: { id, name, role, organization: {
    name: organization.name,
    ...(role === 'ADMIN' ? { code: organization.code } : {}),
  } } };
}

const codeOf = value => typeof value === 'string' ? value.trim().toUpperCase() : '';

function register(createOrganization) {
  return async (req, res) => {
    const { name, email, password, organizationName, code } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.length > 100 ||
        typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Enter a name, valid email and password (12 characters minimum, 72 bytes maximum).' });
    }
    if (createOrganization && (typeof organizationName !== 'string' ||
        !organizationName.trim() || organizationName.length > 100)) {
      return res.status(400).json({ error: 'Enter an organization name.' });
    }
    const approvalId = createOrganization && approvedId(organizationName, email, req.body.approvalKey);
    if (createOrganization && !approvalId) {
      return res.status(403).json({ error: 'Check the approved organization name, owner email and one-time key.' });
    }
    try {
      const org = createOrganization ? null : await prisma.organization.findUnique({ where: { code: codeOf(code) } });
      if (!createOrganization && !org) return res.status(400).json({ error: 'Check your organization code.' });
      // Nested creation commits the new organization and its first administrator together.
      const student = await prisma.student.create({
        data: {
          name: name.trim(), email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 10),
          role: createOrganization ? 'ADMIN' : 'STUDENT',
          organization: createOrganization
            ? { create: { approvalId, name: organizationName.trim(), code: randomBytes(10).toString('hex').toUpperCase() } }
            : { connect: { id: org.id } },
        },
        include: { organization: true },
      });
      res.status(201).json(session(student));
    } catch (error) {
      if (error.code === 'P2002') return res.status(409).json({ error: 'Account already exists. Try signing in.' });
      res.status(500).json({ error: 'Registration failed.' });
    }
  };
}

app.post('/organizations', register(true));
app.post('/students/signup', register(false));
app.post('/students/login', async (req, res) => {
  const { email, password, code } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') return res.sendStatus(400);
  const organization = codeOf(code) ? { code: codeOf(code) } : { id: 1 };
  const student = await prisma.student.findFirst({
    where: { email: email.toLowerCase(), organization }, include: { organization: true },
  });
  if (!student || !(await bcrypt.compare(password, student.passwordHash))) {
    return res.status(401).json({ error: 'Check your organization code, email and password.' });
  }
  res.json(session(student));
});

// Recover using the same owner credentials without requiring the shared join code.
app.post('/admin/recover', async (req, res) => {
  const { organizationName, email, password } = req.body ?? {};
  if (![organizationName, email, password].every(v => typeof v === 'string' && v.trim())) {
    return res.status(400).json({ error: 'Enter the organization name and admin credentials.' });
  }
  const owners = await prisma.student.findMany({
    where: { email: email.trim().toLowerCase(), role: 'ADMIN', organization: { name: organizationName.trim() } },
    include: { organization: true }, take: 2,
  });
  if (owners.length !== 1 || !await bcrypt.compare(password, owners[0].passwordHash)) {
    return res.status(401).json({ error: 'Could not verify a unique owner. Check your details or contact your operator.' });
  }
  res.json(session(owners[0]));
});

app.post('/admin/rotate-code', requireAuth, requireAdmin, perStudent, async (req, res) => {
  const { password } = req.body ?? {};
  const admin = await prisma.student.findUniqueOrThrow({ where: { id: req.student.studentId } });
  if (typeof password !== 'string' || !await bcrypt.compare(password, admin.passwordHash)) {
    return res.status(403).json({ error: 'Check your administrator password.' });
  }
  const org = await prisma.organization.update({
    where: { id: req.student.organizationId },
    data: { code: randomBytes(10).toString('hex').toUpperCase() }, select: { code: true },
  });
  res.json(org);
});

app.get('/students/me', requireAuth, async (req, res) => {
  const student = await prisma.student.findUnique({ where: { id: req.student.studentId } });
  if (!student) return res.status(401).json({ error: 'Student not found' });
  res.json({ id: student.id, name: student.name, email: student.email, role: student.role });
});

app.get('/students/lookup', requireAuth, perStudent, async (req, res) => {
  const email = req.query.email;
  if (typeof email !== 'string' || !email.trim()) return res.status(400).json({ error: 'Email is required' });
  const student = await prisma.student.findFirst({ where: { organizationId: req.student.organizationId, email: email.trim().toLowerCase() }, select: { id: true, name: true } });
  if (!student) return res.status(404).json({ error: 'Student not found' });
  res.json(student);
});

// ---------- BATCHES ----------

const validPool = p => p && ['BOYS', 'GIRLS', 'MIXED'].includes(p.type) &&
  isPositiveId(p.capacity) && p.capacity <= 2147483647;
const poolData = ({ type, capacity }) => ({ type, capacity, remainingSeats: capacity });

app.post('/batches', requireAuth, requireAdmin, async (req, res) => {
  const { date, startTime, endTime, pools = [] } = req.body ?? {};
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date.slice(0,10) ||
      typeof startTime !== 'string' || typeof endTime !== 'string' ||
      !time.test(startTime) || !time.test(endTime) || startTime >= endTime ||
      !Array.isArray(pools) || !pools.every(validPool) ||
      new Set(pools.map(p => p.type)).size !== pools.length) {
    return res.status(400).json({ error: 'Check the date, time range and pool capacities.' });
  }
  const { organizationId } = req.student;
  const batch = await prisma.batch.create({
    data: { organizationId, date: new Date(date), startTime, endTime, pools: { create: pools.map(poolData) } },
    include: { pools: true },
  });
  io.to(room(organizationId)).emit('poolUpdated', { batchId: batch.id });
  res.status(201).json(batch);
});

app.get('/batches', requireAuth, async (req, res) => {
  res.json(await prisma.batch.findMany({
    where: { organizationId: req.student.organizationId }, include: { pools: true },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
  }));
});

app.post('/pools', requireAuth, requireAdmin, async (req, res) => {
  const { batchId } = req.body ?? {};
  const { organizationId } = req.student;
  if (!isPositiveId(batchId) || !validPool(req.body)) return res.sendStatus(400);
  if (!await prisma.batch.findFirst({ where: { id: batchId, organizationId } })) return res.sendStatus(404);
  const pool = await prisma.pool.create({ data: { batchId, ...poolData(req.body) } });
  io.to(room(organizationId)).emit('poolUpdated', { poolId: pool.id });
  res.status(201).json(pool);
});

app.get('/pools', requireAuth, async (req, res) => {
  res.json(await prisma.pool.findMany({
    where: { batch: { organizationId: req.student.organizationId } }, include: { batch: true },
  }));
});

app.get('/admin/bookings', requireAuth, requireAdmin, async (req, res) => {
  res.json(await prisma.booking.findMany({
    where: { pool: { batch: { organizationId: req.student.organizationId } } },
    include: { pool: { include: { batch: true } }, members: {
      include: { student: { select: { name: true } } },
    } },
    orderBy: { createdAt: 'desc' },
  }));
});

// ---------- BOOKINGS ----------

app.post('/bookings', requireAuth, perStudent, async (req, res) => {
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
      const memberCount = await tx.student.count({ where: { organizationId: req.student.organizationId, id: { in: studentIds } } });
      if (memberCount !== studentIds.length) throw new Error('STUDENT_NOT_FOUND');
      const pool = await tx.pool.findFirst({ where: { id: poolId, batch: { organizationId: req.student.organizationId } }, select: { batchId: true } });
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
    io.to(room(req.student.organizationId)).emit('poolUpdated', { poolId: result.poolId });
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
    where: { pool: { batch: { organizationId: req.student.organizationId } }, members: { some: { studentId: req.student.studentId } } },
    include: { pool: { include: { batch: true } }, members: { include: { student: { select: { id: true, name: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json(bookings);
});

app.patch('/bookings/:id/cancel', requireAuth, perStudent, async (req, res) => {
  try {
    const { id } = req.params;
    const bookingId = Number(id);
    if (!isPositiveId(bookingId)) return res.status(400).json({ error: 'Invalid booking ID' });

    const result = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({ where: { id: bookingId, pool: { batch: { organizationId: req.student.organizationId } } } });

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
    io.to(room(req.student.organizationId)).emit('poolUpdated', { poolId: result.poolId });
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

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(error.status === 400 ? 400 : 500).json({ error: 'Could not complete request.' });
});

httpServer.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
});
