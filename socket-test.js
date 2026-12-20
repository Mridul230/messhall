import { io } from 'socket.io-client';

if (!process.env.TEST_TOKEN) throw new Error('Set TEST_TOKEN for a local test student.');
const socket = io('http://localhost:3001', {
  auth: { token: process.env.TEST_TOKEN },
  extraHeaders: { Origin: process.env.CORS_ORIGINS || 'http://localhost:5173' },
});
socket.on('connect_error', error => console.error(error.message));
socket.on('connect', () => console.log('Listening for this organization’s pool updates.'));
socket.on('poolUpdated', data => console.log('Updated', data));
