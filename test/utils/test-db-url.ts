/**
 * Returns TEST_DATABASE_URL or throws.
 *
 * e2e tests TRUNCATE every table, so running them against the dev database
 * would wipe seed data. Requiring a `_test` suffix is a cheap safety net.
 * The URL itself is never printed: it contains the password.
 */
export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. See the "Тести" section in .env.example.',
    );
  }

  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run e2e tests against database "${dbName}": its name must end with _test.`,
    );
  }

  return url;
}
