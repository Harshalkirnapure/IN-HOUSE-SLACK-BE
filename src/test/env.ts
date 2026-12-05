/**
 * Loaded with `--import` before the test modules, so `config.ts` sees a test
 * environment and never touches the development database.
 */
process.env.NODE_ENV = 'test';
// Only pin the app's own URL when a real database is configured; otherwise the
// harness starts an in-memory mongod and points mongoose at that instead.
if (process.env.MONGO_URL_TEST) {
  process.env.MONGO_URL = process.env.MONGO_URL_TEST;
}
process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';
process.env.CLIENT_URL ??= 'http://localhost:5173';
// Tests listen on an ephemeral port; only the schema validation is satisfied.
process.env.PORT = '4001';
// The suite makes more credential requests than a human would.
process.env.AUTH_RATE_MAX = '1000';
// Short enough to assert the window closing, long enough for two tabs to race.
process.env.REFRESH_GRACE_MS = '1000';
