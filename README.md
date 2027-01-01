# MessHall

[Open MessHall](https://messhall-booking.onrender.com) · [Deployed frontend source](https://github.com/Mridul230/messhall-frontend/tree/codex/frontend-experience) · [Deployed API source](https://github.com/Mridul230/messhall/tree/codex/restrict-cors)

The live app opens at sign-in. New users can join an existing mess with an organization code or register a mess.

A seat reservation system for college mess hall dinner batches — prevents overcrowding with concurrency-safe group bookings across boys/girls/mixed seating pools.

## Configuration

Copy `.env.example` to `.env` and set values appropriate for your environment. The API validates configuration at startup and will not start unless `DATABASE_URL` is a PostgreSQL URL, `JWT_SECRET` is at least 32 characters long, and `CORS_ORIGINS` contains one or more comma-separated HTTP(S) frontend origins. `PORT` is optional and defaults to `3001`.

Never commit `.env` or production secrets.

## Tests

Run the automated configuration tests with:

```bash
npm test
```
