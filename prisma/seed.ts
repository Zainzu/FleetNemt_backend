import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { hashPassword } from '../src/auth/utils/password.util';
import { PrismaClient, UserRole } from '../src/generated/prisma/client';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env var ${name} (needed for seeding)`);
  return value;
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: required('DATABASE_URL') }),
  });

  try {
    const email = required('SUPER_ADMIN_EMAIL').trim().toLowerCase();

    const existing = await prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
    if (existing) {
      console.log(`Super admin ${email} already exists, skipping.`);
      return;
    }

    await prisma.user.create({
      data: {
        firstName: process.env.SUPER_ADMIN_FIRST_NAME ?? 'Super',
        lastName: process.env.SUPER_ADMIN_LAST_NAME ?? 'Admin',
        email,
        passwordHash: await hashPassword(required('SUPER_ADMIN_PASSWORD')),
        role: UserRole.SUPER_ADMIN,
        emailVerifiedAt: new Date(),
      },
    });
    console.log(`Created super admin ${email}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
