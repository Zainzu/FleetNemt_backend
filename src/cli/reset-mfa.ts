import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ActivityAction,
  PrismaClient,
  UserRole,
} from '../generated/prisma/client';

/*
 * For a super admin who lost both their phone and their recovery codes:
 *   npm run mfa:reset -- admin@example.com
 * Needs access to the server on purpose: nothing on the website can get around MFA.
 */

/** Signs the super admin out everywhere; their next login sets up MFA again. False if there is none. */
export async function resetMfa(
  prisma: PrismaClient,
  email: string,
): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: {
      email: email.trim().toLowerCase(),
      role: UserRole.SUPER_ADMIN,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (!user) return false;

  const userId = user.id;
  const now = new Date();
  await prisma.$transaction([
    prisma.mfaCredential.deleteMany({ where: { userId } }),
    prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
    prisma.verificationCode.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.activityLog.create({
      data: {
        action: ActivityAction.MFA_RESET,
        actorId: userId,
        detail: 'From the server',
      },
    }),
  ]);
  return true;
}

async function main() {
  const email = process.argv[2];
  const connectionString = process.env.DATABASE_URL;
  if (!email || !connectionString) {
    throw new Error(
      'Usage: npm run mfa:reset -- <email>, with DATABASE_URL set',
    );
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  try {
    if (!(await resetMfa(prisma, email))) {
      throw new Error(`No super admin uses ${email}`);
    }
    console.log(
      `MFA reset for ${email}. Log in now to set it up again: until then the password alone is enough to do so.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
