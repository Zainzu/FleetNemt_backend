import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  PORT: Joi.number().default(3000),

  APP_NAME: Joi.string().required(),

  CORS_ORIGINS: Joi.string().default('http://localhost:5173'), // comma-separated

  DASHBOARD_URL: Joi.string().uri(), // default: the first CORS origin

  DATABASE_URL: Joi.string().required(),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().positive().default(900),
  REFRESH_TTL_WEB_DAYS: Joi.number().integer().positive().default(7),
  REFRESH_TTL_MOBILE_DAYS: Joi.number().integer().positive().default(30),
  IMPERSONATION_TTL_MINUTES: Joi.number().integer().min(5).max(120).default(30),

  // Encrypts the super admins' authenticator secrets. Without the same key they must set up MFA again.
  // Make one: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  MFA_ENCRYPTION_KEY: Joi.string().hex().length(64).required(),

  UPLOAD_DIR: Joi.string().default('uploads'), // photos; a persistent volume in production

  EXPO_ACCESS_TOKEN: Joi.string(), // optional, see configuration.interface.ts

  MAIL_HOST: Joi.string().default('smtp.gmail.com'),
  MAIL_PORT: Joi.number().integer().default(465),
  MAIL_USER: Joi.string().required(),
  MAIL_PASSWORD: Joi.string().required(),
  MAIL_FROM: Joi.string().required(),
});
