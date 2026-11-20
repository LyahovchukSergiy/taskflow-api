import 'dotenv/config';
import { execSync } from 'node:child_process';
import { getTestDatabaseUrl } from './utils/test-db-url';

/**
 * Runs once before all e2e files: applies committed migrations to the test DB.
 * `migrate deploy`, never `dev`: no new migrations, no prompts, no shadow DB.
 */
export default function globalSetup(): void {
  const url = getTestDatabaseUrl();
  execSync('npx prisma migrate deploy', {
    // dotenv in prisma7.config.ts does not override an existing variable, so this wins.
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
}
