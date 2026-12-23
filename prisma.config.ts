import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    // Not env(): that throws when unset, and `prisma generate` runs on every npm install,
    // where no database is needed. Migrations still fail without it.
    url: process.env.DATABASE_URL ?? '',
  },
});
