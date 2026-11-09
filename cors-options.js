export function createHttpCorsOptions(origins) {
  return {
    origin: origins,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    optionsSuccessStatus: 204,
  };
}

export function createSocketCorsOptions(origins) {
  return {
    origin: origins,
    methods: ['GET', 'POST'],
  };
}

export function createSocketAllowRequest(origins) {
  return (req, callback) => {
    const origin = req.headers.origin;
    const isAllowed = typeof origin === 'string' && origins.includes(origin);

    callback(isAllowed ? null : 'Origin is not allowed.', isAllowed);
  };
}
