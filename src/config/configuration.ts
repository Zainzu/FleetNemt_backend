import { AppConfiguration } from './configuration.interface';

const configuration = (): AppConfiguration => ({
  app: {
    name: process.env.APP_NAME!,
    port: parseInt(process.env.PORT ?? '3000', 10),
    environment: process.env.NODE_ENV ?? 'development',
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim()),
    // Used in emailed links. Falls back to the first allowed origin.
    dashboardUrl: (
      process.env.DASHBOARD_URL ??
      process.env.CORS_ORIGINS?.split(',')[0] ??
      'http://localhost:5173'
    )
      .trim()
      .replace(/\/+$/, ''),
  },

  database: {
    url: process.env.DATABASE_URL!,
  },

  auth: {
    accessSecret: process.env.JWT_ACCESS_SECRET!,
    accessTtlSeconds: parseInt(process.env.JWT_ACCESS_TTL_SECONDS ?? '900', 10),
    refreshTtlWebDays: parseInt(process.env.REFRESH_TTL_WEB_DAYS ?? '7', 10),
    refreshTtlMobileDays: parseInt(
      process.env.REFRESH_TTL_MOBILE_DAYS ?? '30',
      10,
    ),
    impersonationTtlMinutes: parseInt(
      process.env.IMPERSONATION_TTL_MINUTES ?? '30',
      10,
    ),
    mfaEncryptionKey: process.env.MFA_ENCRYPTION_KEY!,
  },

  storage: {
    uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  },

  push: {
    expoAccessToken: process.env.EXPO_ACCESS_TOKEN,
  },

  mail: {
    host: process.env.MAIL_HOST ?? 'smtp.gmail.com',
    port: parseInt(process.env.MAIL_PORT ?? '465', 10),
    user: process.env.MAIL_USER!,
    password: process.env.MAIL_PASSWORD!,
    from: process.env.MAIL_FROM!,
  },
});

export default configuration;
