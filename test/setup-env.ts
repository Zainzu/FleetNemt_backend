import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The e2e tests write data, so they only run against a database named explicitly
 * in TEST_DATABASE_URL, never the one in .env. Real env vars win over the .env file.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  throw new Error(
    'Set TEST_DATABASE_URL to a migrated, throwaway database to run the e2e tests',
  );
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  APP_NAME: 'FleetNemt Test',
  DATABASE_URL: url,
  JWT_ACCESS_SECRET: 'e2e-only-secret-e2e-only-secret-1234',
  MFA_ENCRYPTION_KEY: 'e2'.repeat(32),
  CORS_ORIGINS: 'http://localhost:3000',
  DASHBOARD_URL: 'http://localhost:3000',
  UPLOAD_DIR: join(tmpdir(), 'fleetnemt-e2e-uploads'),
  MAIL_HOST: '127.0.0.1', // never a real mail server
  MAIL_PORT: '1',
  MAIL_USER: 'test',
  MAIL_PASSWORD: 'test',
  MAIL_FROM: 'test@fleetnemt.local',
});
