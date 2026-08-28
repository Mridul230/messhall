# MessHall
A seat reservation system for college mess hall dinner batches — prevents overcrowding with concurrency-safe group bookings across boys/girls/mixed seating pools.

## Configuration

Copy `.env.example` to `.env` and set values appropriate for your environment. The API validates configuration at startup and will not start unless `DATABASE_URL` is a PostgreSQL URL and `JWT_SECRET` is at least 32 characters long. `PORT` is optional and defaults to `3001`.

Never commit `.env` or production secrets.

## Tests

Run the automated configuration tests with:

```bash
npm test
```
