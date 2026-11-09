const DEFAULT_PORT = 3001;
const MIN_JWT_SECRET_LENGTH = 32;

function hasValue(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPostgresUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'postgres:' || url.protocol === 'postgresql:';
  } catch {
    return false;
  }
}

function parsePort(value, errors) {
  if (!hasValue(value)) {
    return DEFAULT_PORT;
  }

  if (!/^\d+$/.test(value.trim())) {
    errors.push('PORT must be an integer between 1 and 65535.');
    return undefined;
  }

  const port = Number(value);
  if (port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535.');
    return undefined;
  }

  return port;
}

function parseCorsOrigins(value, errors) {
  if (!hasValue(value)) {
    errors.push('CORS_ORIGINS is required.');
    return [];
  }

  const origins = new Set();
  for (const candidate of value.split(',')) {
    const origin = candidate.trim();

    try {
      const url = new URL(origin);
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== origin) {
        throw new Error('Invalid origin');
      }
      origins.add(origin);
    } catch {
      errors.push(`CORS_ORIGINS contains an invalid origin: ${origin || '(empty)'}.`);
    }
  }

  return [...origins];
}

export function loadConfig(env = process.env) {
  const errors = [];

  if (!hasValue(env.DATABASE_URL)) {
    errors.push('DATABASE_URL is required.');
  } else if (!isPostgresUrl(env.DATABASE_URL)) {
    errors.push('DATABASE_URL must be a PostgreSQL connection URL.');
  }

  if (!hasValue(env.JWT_SECRET)) {
    errors.push('JWT_SECRET is required.');
  } else if (env.JWT_SECRET.trim().length < MIN_JWT_SECRET_LENGTH) {
    errors.push(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`);
  }

  const port = parsePort(env.PORT, errors);
  const corsOrigins = parseCorsOrigins(env.CORS_ORIGINS, errors);

  if (errors.length > 0) {
    throw new Error(`Invalid runtime configuration:\n- ${errors.join('\n- ')}`);
  }

  return {
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    port,
    corsOrigins,
  };
}
