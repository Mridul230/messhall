import test from 'node:test';
import assert from 'node:assert/strict';
import cors from 'cors';
import {
  createHttpCorsOptions,
  createSocketAllowRequest,
  createSocketCorsOptions,
} from './cors-options.js';

function applyCors(origins, origin) {
  return new Promise((resolve, reject) => {
    const headers = {};
    const req = {
      headers: { origin },
      method: 'GET',
    };
    const res = {
      setHeader(name, value) {
        headers[name.toLowerCase()] = value;
      },
      getHeader(name) {
        return headers[name.toLowerCase()];
      },
      end() {},
    };

    cors(createHttpCorsOptions(origins))(req, res, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(headers);
    });
  });
}

test('sets CORS headers for configured origins only', async () => {
  const allowedOrigin = 'http://localhost:5173';

  const allowedHeaders = await applyCors([allowedOrigin], allowedOrigin);
  assert.equal(allowedHeaders['access-control-allow-origin'], allowedOrigin);

  const rejectedHeaders = await applyCors([allowedOrigin], 'https://untrusted.example.com');
  assert.equal(rejectedHeaders['access-control-allow-origin'], undefined);
});

test('uses the same origin allowlist for Socket.IO', () => {
  assert.deepEqual(createSocketCorsOptions(['https://messhall.example.com']), {
    origin: ['https://messhall.example.com'],
    methods: ['GET', 'POST'],
  });
});

test('rejects Socket.IO handshakes from untrusted origins', () => {
  const allowRequest = createSocketAllowRequest(['https://messhall.example.com']);

  allowRequest({ headers: { origin: 'https://messhall.example.com' } }, (error, allowed) => {
    assert.equal(error, null);
    assert.equal(allowed, true);
  });

  allowRequest({ headers: { origin: 'https://untrusted.example.com' } }, (error, allowed) => {
    assert.equal(error, 'Origin is not allowed.');
    assert.equal(allowed, false);
  });
});
