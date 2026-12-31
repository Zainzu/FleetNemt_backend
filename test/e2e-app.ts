import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { setupApp } from './../src/app.setup';
import {
  ClientType,
  UserRole,
  UserStatus,
} from './../src/generated/prisma/client';
import { MfaService } from './../src/mfa/mfa.service';
import { MailService } from './../src/mail/mail.service';
import { PrismaService } from './../src/prisma/prisma.service';
import { totp } from './totp';

export type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

interface Reply {
  status: number;
  message: string | string[];
  errorCode?: string;
  data: any;
  meta: any;
}

/** The real app with a fake mail service, plus helpers to call it and add test data. */
export async function createE2eApp(mail: object) {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mail)
    .compile();
  const app: INestApplication<App> = module.createNestApplication();
  setupApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  let calls = 0;
  const run = randomUUID().slice(0, 8); // keeps reruns on the same database apart
  const email = (name: string) => `${name}-${run}@example.com`;

  const call = async (
    method: Method,
    path: string,
    token?: string,
    body?: object,
  ): Promise<Reply> => {
    const req = request(app.getHttpServer())[method](`/api${path}`);
    // Each call comes from its own address, so the per-address limits (tested separately) stay out.
    const n = ++calls;
    req.set('X-Forwarded-For', `198.18.${n >> 8}.${n & 255}`);
    if (token) req.set('Authorization', `Bearer ${token}`);
    const res = await req.send(body);
    return { status: res.status, ...(res.body as Omit<Reply, 'status'>) };
  };

  const addUser = async (
    name: string,
    role: UserRole,
    companyId?: string,
    status: UserStatus = UserStatus.ACTIVE,
  ) => {
    const user = await prisma.client.user.create({
      data: {
        firstName: name,
        lastName: 'Test',
        email: email(name),
        passwordHash: 'unused',
        role,
        status,
        companyId,
        emailVerifiedAt: new Date(),
      },
    });
    const session = await prisma.client.session.create({
      data: {
        userId: user.id,
        clientType: ClientType.WEB,
        tokenHash: 'unused',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        mfaVerifiedAt: role === UserRole.SUPER_ADMIN ? new Date() : null,
      },
    });
    const payload = { sub: user.id, sid: session.id };
    return {
      id: user.id,
      token: await app.get(JwtService).signAsync(payload),
    };
  };

  const secrets = new Map<string, string>();

  /** Links an authenticator app to a super admin, as their first login does. */
  const setUpMfa = async (id: string) => {
    await prisma.client.$transaction(async (tx) => {
      const mfa = app.get(MfaService);
      const { secret } = await mfa.beginSetup(tx, { id, email: 'x@x.com' });
      secrets.set(id, secret);
      expect(await mfa.confirmSetup(tx, id, totp(secret))).toBeNull();
    });
  };
  /** The code their app shows. Usable again: a test can't wait 30 seconds for the next one. */
  const mfaCode = async (id: string) => {
    await prisma.client.mfaCredential.update({
      where: { userId: id },
      data: { lastUsedStep: 0 },
    });
    return totp(secrets.get(id)!);
  };

  const addCompany = async (name: string) =>
    (
      await prisma.client.company.create({
        data: { name: `${name} ${run}`, address: '1 Main St' },
      })
    ).id;

  /** Puts the company on a running package; its drivers can't log in without one. */
  const addSubscription = async (companyId: string, maxDrivers = 5) => {
    const terms = { maxDrivers, durationDays: 30, priceCents: 1000 };
    const pkg = await prisma.client.package.create({
      data: { name: `Plan ${randomUUID()}`, ...terms },
    });
    const { id } = await prisma.client.companyPackage.create({
      data: {
        companyId,
        packageId: pkg.id,
        packageName: pkg.name,
        ...terms,
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    return { id, packageId: pkg.id };
  };

  return {
    addSubscription,
    app,
    prisma,
    run,
    email,
    call,
    addUser,
    addCompany,
    setUpMfa,
    mfaCode,
  };
}
