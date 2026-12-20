# Running MessHall

## Local development

Install Node.js 22 and PostgreSQL, then copy `.env.example` to `.env` and fill in your own values. Use a strong, unique JWT secret and never commit `.env`.

```sh
npm ci
npx prisma generate
npx prisma migrate deploy
npm test
node index.js
```

`DATABASE_URL` must point to your PostgreSQL database. `CORS_ORIGINS` is a comma-separated list of allowed browser origins, without trailing slashes.

## Docker Compose

Copy `.env.example` to `.env`, then set `POSTGRES_PASSWORD`, `JWT_SECRET`, and `CORS_ORIGINS`. Set `DATABASE_URL` to a PostgreSQL URL with host `db`, user `messhall`, database `messhall`, and the same password as `POSTGRES_PASSWORD`. URL-encode any special characters in that password.

```sh
docker compose up --build
```

Compose starts PostgreSQL, waits for it to be ready, applies committed migrations, then starts the API on port 3001. Data is stored in the `postgres_data` volume. Stopping containers does not remove that volume. Use a managed database and secret manager for production; back up the database and run migrations as a controlled deployment step before starting multiple API instances.

## CI

The backend workflow installs locked dependencies, validates and generates the Prisma client, and runs the existing automated tests on pushes and pull requests. It does not run PostgreSQL integration or load tests yet.
