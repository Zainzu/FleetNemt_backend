/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument --
   response bodies are untyped JSON */
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { hashPassword } from './../src/auth/utils/password.util';
import { resetMfa } from './../src/cli/reset-mfa';
import { PrismaClient, UserRole } from './../src/generated/prisma/client';
import { createE2eApp } from './e2e-app';
import { currentStep, totp } from './totp';

const PASSWORD = 'Super-secret-1';

describe('Two-step login of super admins (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let passwordHash: string;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({});
    passwordHash = await hashPassword(PASSWORD);
  });
  afterAll(() => e2e.app.close());

  const db = () => e2e.prisma.client;
  const post = (path: string, body: object, token?: string) =>
    e2e.call('post', path, token, body);
  const status = async (path: string, token: string) =>
    (await e2e.call('get', path, token)).status;

  const addBoss = async () => {
    const name = `mfa${++count}`;
    const { id } = await e2e.addUser(name, UserRole.SUPER_ADMIN);
    await db().user.update({ where: { id }, data: { passwordHash } });
    return { id, email: e2e.email(name) };
  };
  type Boss = Awaited<ReturnType<typeof addBoss>>;
  /** A super admin whose phone is linked. */
  const linked = async () => {
    const boss = await addBoss();
    await e2e.setUpMfa(boss.id);
    return boss;
  };
  const first = (boss: Boss) =>
    post('/auth/admin/login', { email: boss.email, password: PASSWORD });
  const second = (mfaToken: string, code: string) =>
    post('/auth/admin/login/verify', { mfaToken, code });
  const pass = async (boss: Boss) =>
    (await first(boss)).data.mfaToken as string;
  const login = async (boss: Boss) => {
    const reply = await second(await pass(boss), await e2e.mfaCode(boss.id));
    expect(reply.status).toBe(200);
    return reply.data.accessToken as string;
  };
  /** The first login of a new super admin, who gets recovery codes. */
  const enroll = async () => {
    const boss = await addBoss();
    const { data } = await first(boss);
    const step = currentStep();
    const done = await second(data.mfaToken, totp(data.setup.secret, step));
    return {
      boss,
      step, // of the code already used
      secret: data.setup.secret as string,
      token: done.data.accessToken as string,
      codes: done.data.recoveryCodes as string[],
    };
  };
  const forgetUse = (userId: string) =>
    db().mfaCredential.update({ where: { userId }, data: { lastUsedStep: 0 } });
  const wrong = (secret?: string) => {
    const right = [-1, 0, 1].map((n) =>
      secret ? totp(secret, currentStep() + n) : '',
    );
    return ['000000', '111111', '222222', '333333'].find(
      (c) => !right.includes(c),
    )!;
  };
  const logged = (actorId: string, action: string) =>
    db().activityLog.count({ where: { actorId, action: action as never } });

  it('gives nothing for the password alone', async () => {
    const boss = await linked();
    const before = await db().session.count({ where: { userId: boss.id } });
    const res = await request(e2e.app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: boss.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(Object.keys(res.body.data).sort()).toEqual(['mfaToken', 'setup']);
    expect(res.body.data.setup).toBeNull();
    expect(await db().session.count({ where: { userId: boss.id } })).toBe(
      before,
    );

    const { mfaToken } = res.body.data;
    for (const path of ['/auth/me', '/companies', '/auth/mfa']) {
      expect(await status(path, mfaToken)).toBe(401);
    }
    expect(
      (await post('/auth/refresh', { refreshToken: mfaToken })).status,
    ).toBe(401);
    expect(
      (
        await post('/auth/reset-password', {
          token: mfaToken,
          password: 'x'.repeat(9),
        })
      ).status,
    ).toBe(400);
  });

  it('links an app at the first login and stores nothing readable', async () => {
    const boss = await addBoss();
    const { data } = await first(boss);
    const { secret, uri } = data.setup;
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(new URL(uri).searchParams.get('secret')).toBe(secret);
    expect(await second(data.mfaToken, wrong(secret))).toMatchObject({
      status: 400,
      errorCode: 'MFA_WRONG_CODE',
    });
    const done = await second(data.mfaToken, totp(secret));
    expect(done.status).toBe(200);
    expect(await status('/companies', done.data.accessToken)).toBe(200);

    const codes = done.data.recoveryCodes as string[];
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    const stored = JSON.stringify([
      await db().mfaCredential.findMany(),
      await db().mfaRecoveryCode.findMany(),
      await db().verificationCode.findMany(),
    ]);
    for (const text of [secret, codes[0], codes[0].replaceAll('-', '')]) {
      expect(stored).not.toContain(text);
    }

    // From now on: no new QR code and no codes shown.
    const next = await first(boss);
    expect(next.data.setup).toBeNull();
    const again = await second(next.data.mfaToken, await codeOf(boss, secret));
    expect(again.data.recoveryCodes).toBeNull();
    expect(JSON.stringify(again.data)).not.toContain(secret);
    expect(await logged(boss.id, 'MFA_SET_UP')).toBe(1);
  });
  const codeOf = async (boss: Boss, secret: string) => {
    await forgetUse(boss.id);
    return totp(secret);
  };

  it('does not let a second setup take over', async () => {
    const boss = await addBoss();
    const thief = (await first(boss)).data;
    const owner = (await first(boss)).data;
    // Only the newest one counts, for the pass and for the QR code.
    expect(
      (await second(thief.mfaToken, totp(thief.setup.secret))).errorCode,
    ).toBe('MFA_LOGIN_EXPIRED');
    expect(
      (await second(owner.mfaToken, totp(thief.setup.secret))).errorCode,
    ).toBe('MFA_WRONG_CODE');
    expect(
      (await second(owner.mfaToken, totp(owner.setup.secret))).status,
    ).toBe(200);
    // With only the password there is no new QR code any more.
    const late = (await first(boss)).data;
    expect(late.setup).toBeNull();
    expect((await second(late.mfaToken, totp(thief.setup.secret))).status).toBe(
      400,
    );
  });

  it('accepts each code once, also when used at the same moment', async () => {
    const { boss, secret, step } = await enroll();
    // The code of the setup, and the one before it.
    for (const used of [step, step - 1]) {
      const { status: s, errorCode } = await second(
        await pass(boss),
        totp(secret, used),
      );
      expect([s, errorCode]).toEqual([400, 'MFA_CODE_USED']);
    }
    await forgetUse(boss.id);
    const token = await pass(boss);
    const tries = await Promise.all(
      [1, 2, 3, 4].map(() => second(token, totp(secret))),
    );
    expect(tries.filter((t) => t.status === 200)).toHaveLength(1);
  });

  it('refuses codes that are too old or too new', async () => {
    const { boss, secret } = await enroll();
    await forgetUse(boss.id);
    for (const n of [-3, 3]) {
      const reply = await second(
        await pass(boss),
        totp(secret, currentStep() + n),
      );
      expect(reply.errorCode).toBe('MFA_WRONG_CODE');
    }
  });

  it('locks after five wrong tries, even at the same time, for that person only', async () => {
    const { boss, secret, codes } = await enroll();
    const token = await pass(boss);
    const tries = await Promise.all(
      Array.from({ length: 9 }, () => second(token, wrong(secret))),
    );
    expect(tries.map((t) => t.status).sort()).toEqual([
      400, 400, 400, 400, 400, 429, 429, 429, 429,
    ]);
    // Not even right ones, nor by starting over.
    expect((await second(token, await codeOf(boss, secret))).status).toBe(429);
    expect((await second(await pass(boss), codes[0])).status).toBe(429);
    expect(await logged(boss.id, 'MFA_LOCKED')).toBe(1);
    await login(await linked());

    await db().mfaCredential.update({
      where: { userId: boss.id },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    expect(
      (await second(await pass(boss), await codeOf(boss, secret))).status,
    ).toBe(200);
  });

  it('refuses a pass that is expired, used, replaced, altered or for someone else', async () => {
    const boss = await linked();
    const other = await linked();
    const expired = { status: 400, errorCode: 'MFA_LOGIN_EXPIRED' };
    const attempt = async (token: string) =>
      second(token, await e2e.mfaCode(boss.id));

    const used = await pass(boss);
    expect((await attempt(used)).status).toBe(200);
    expect(await attempt(used)).toMatchObject(expired);

    const old = await pass(boss);
    const newer = await pass(boss);
    expect(await attempt(old)).toMatchObject(expired);
    expect(await attempt(`${newer.slice(0, -2)}xx`)).toMatchObject(expired);
    expect(await attempt('nonsense')).toMatchObject(expired);
    const [, secretPart] = newer.split('.');
    const [otherId] = (await pass(other)).split('.');
    expect(await attempt(`${otherId}.${secretPart}`)).toMatchObject(expired);
    // Someone else's pass with my code.
    expect((await attempt(await pass(other))).errorCode).toBe('MFA_WRONG_CODE');

    await db().verificationCode.updateMany({
      where: { userId: boss.id, usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await attempt(newer)).toMatchObject(expired);
  });

  it('gives a pass of five minutes, and only at the admin login', async () => {
    const boss = await linked();
    await pass(boss);
    const { expiresAt } = await db().verificationCode.findFirstOrThrow({
      where: { userId: boss.id, usedAt: null },
    });
    const seconds = (expiresAt.getTime() - Date.now()) / 1000;
    expect(seconds).toBeGreaterThan(280);
    expect(seconds).toBeLessThanOrEqual(300);

    for (const portal of ['web', 'mobile']) {
      const reply = await post(`/auth/${portal}/login`, {
        email: boss.email,
        password: PASSWORD,
      });
      expect(reply.status).toBe(401);
    }
  });

  it('checks the account again at the second step', async () => {
    const boss = await linked();
    const token = await pass(boss);
    await db().user.update({
      where: { id: boss.id },
      data: { status: 'BLOCKED' },
    });
    expect((await second(token, await e2e.mfaCode(boss.id))).status).toBe(403);
  });

  it('refuses super admin logins that never passed MFA, on every request', async () => {
    const boss = await linked();
    const token = await login(boss);
    const { sid } = e2e.app.get(JwtService).decode<{ sid: string }>(token);
    expect(await status('/companies', token)).toBe(200);
    await db().session.update({
      where: { id: sid },
      data: { mfaVerifiedAt: null }, // as every login from before this feature
    });
    for (const path of ['/companies', '/auth/me', '/auth/mfa', '/activity']) {
      expect(await status(path, token)).toBe(401);
    }
  });

  it('does not renew a login that never passed MFA', async () => {
    const boss = await linked();
    const res = await request(e2e.app.getHttpServer())
      .post('/api/auth/admin/login/verify')
      .send({ mfaToken: await pass(boss), code: await e2e.mfaCode(boss.id) });
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/HttpOnly/);
    await db().session.updateMany({
      where: { userId: boss.id },
      data: { mfaVerifiedAt: null },
    });
    const refreshed = await request(e2e.app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', cookie.split(';')[0]);
    expect(refreshed.status).toBe(401);
  });

  it('leaves company admins and drivers alone', async () => {
    const companyId = await e2e.addCompany(`Mfa ${++count}`);
    await e2e.addSubscription(companyId);
    for (const [role, portal] of [
      [UserRole.COMPANY_ADMIN, 'web'],
      [UserRole.DRIVER, 'mobile'],
    ] as const) {
      const name = `plain${++count}`;
      const { id, token } = await e2e.addUser(name, role, companyId);
      await db().user.update({ where: { id }, data: { passwordHash } });
      const body = { email: e2e.email(name), password: PASSWORD };
      const reply = await post(`/auth/${portal}/login`, body);
      expect(await status('/auth/me', reply.data.accessToken)).toBe(200);
      expect((await post('/auth/admin/login', body)).status).toBe(401);
      expect(await status('/auth/mfa', token)).toBe(403);
      for (const path of ['phone', 'phone/confirm', 'recovery-codes']) {
        const { status: s } = await post(
          `/auth/mfa/${path}`,
          { password: PASSWORD, code: '000000' },
          token,
        );
        expect(s).toBe(403);
      }
    }
  });

  it('accepts each recovery code once, however it is typed, for its owner only', async () => {
    const { boss, codes, token } = await enroll();
    const other = await linked();
    expect((await second(await pass(other), codes[0])).status).toBe(400);
    const typed = ` ${codes[0].toLowerCase().replaceAll('-', ' ')}`;
    expect((await second(await pass(boss), typed)).status).toBe(200);
    expect((await second(await pass(boss), codes[0])).status).toBe(400);
    const { data } = await e2e.call('get', '/auth/mfa', token);
    expect(data.recoveryCodesLeft).toBe(9);
    expect(await logged(boss.id, 'MFA_CODE_USED')).toBe(1);
  });

  it('keeps MFA when the password is changed', async () => {
    const boss = await linked();
    const token = await login(boss);
    const waiting = await pass(boss);
    const newPassword = 'Another-secret-2';
    const changed = await post(
      '/auth/change-password',
      { currentPassword: PASSWORD, newPassword },
      token,
    );
    expect(changed.status).toBe(200);
    // A pass got with the old password is worthless.
    expect((await second(waiting, await e2e.mfaCode(boss.id))).status).toBe(
      400,
    );
    const next = await post('/auth/admin/login', {
      email: boss.email,
      password: newPassword,
    });
    expect(next.data).toMatchObject({ setup: null });
    expect(next.data.accessToken).toBeUndefined();
  });

  describe('settings', () => {
    it('changes the phone only with the password and a code', async () => {
      const { boss, secret, token } = await enroll();
      const elsewhere = await second(
        await pass(boss),
        await codeOf(boss, secret),
      );
      const begin = (body: object) => post('/auth/mfa/phone', body, token);
      const bad = [
        [{ password: PASSWORD }, 400],
        [{ code: '000000' }, 400],
        [{ password: 'nope', code: await codeOf(boss, secret) }, 400],
        [{ password: PASSWORD, code: wrong(secret) }, 400],
      ] as const;
      for (const [body, expected] of bad) {
        expect((await begin(body)).status).toBe(expected);
      }
      const confirm = (code: string) =>
        post('/auth/mfa/phone/confirm', { code }, token);
      expect((await confirm(totp(secret))).errorCode).toBe('MFA_SETUP_EXPIRED');

      const { data } = await begin({
        password: PASSWORD,
        code: await codeOf(boss, secret),
      });
      // Until it is confirmed the old phone is the one that counts.
      expect(
        (await second(await pass(boss), totp(data.secret))).errorCode,
      ).toBe('MFA_WRONG_CODE');
      expect(
        (await second(await pass(boss), await codeOf(boss, secret))).status,
      ).toBe(200);
      expect((await confirm(totp(secret))).errorCode).toBe('MFA_WRONG_CODE');
      expect((await confirm(totp(data.secret))).status).toBe(200);

      expect(await status('/companies', token)).toBe(200);
      expect(await status('/companies', elsewhere.data.accessToken)).toBe(401);
      expect((await second(await pass(boss), totp(secret))).status).toBe(400);
      expect(
        (await second(await pass(boss), await codeOf(boss, data.secret)))
          .status,
      ).toBe(200);
      expect(await logged(boss.id, 'MFA_PHONE_CHANGED')).toBe(1);
    });

    it('replaces the recovery codes', async () => {
      const { boss, secret, codes, token } = await enroll();
      const renew = (body: object) =>
        post('/auth/mfa/recovery-codes', body, token);
      expect(
        (await renew({ password: PASSWORD, code: wrong(secret) })).status,
      ).toBe(400);
      const { data } = await renew({
        password: PASSWORD,
        code: await codeOf(boss, secret),
      });
      expect(data.recoveryCodes).toHaveLength(10);
      expect((await second(await pass(boss), codes[0])).status).toBe(400);
      expect(
        (await second(await pass(boss), data.recoveryCodes[0])).status,
      ).toBe(200);
      expect(await logged(boss.id, 'MFA_CODES_RENEWED')).toBe(1);
    });

    it('counts wrong passwords as wrong tries', async () => {
      const { boss, secret, token } = await enroll();
      for (let i = 0; i < 5; i++) {
        const { errorCode } = await post(
          '/auth/mfa/phone',
          { password: `guess${i}`, code: '000000' },
          token,
        );
        expect(errorCode).toBe('WRONG_PASSWORD');
      }
      expect(
        (
          await post(
            '/auth/mfa/phone',
            { password: PASSWORD, code: await codeOf(boss, secret) },
            token,
          )
        ).status,
      ).toBe(429);
    });
  });

  it('asks for a code to impersonate, and logs a wrong one', async () => {
    const { boss, secret, step, token } = await enroll();
    const companyId = await e2e.addCompany(`Mfa ${++count}`);
    const start = (code?: string) =>
      post(
        '/impersonation',
        { companyId, reason: 'Checking the code', password: PASSWORD, code },
        token,
      );
    expect((await start()).status).toBe(400);
    expect((await start(wrong(secret))).errorCode).toBe('MFA_WRONG_CODE');
    // The code that logged in can't be used again, e.g. by someone who saw it.
    expect((await start(totp(secret, step))).errorCode).toBe('MFA_CODE_USED');
    expect(
      await db().impersonationEvent.count({
        where: { actorId: boss.id, type: 'START_FAILED' },
      }),
    ).toBe(3);
    expect((await start(await codeOf(boss, secret))).status).toBe(200);
  });

  it("does not open another person's secret", async () => {
    const a = await enroll();
    const b = await enroll();
    const { secret } = await db().mfaCredential.findUniqueOrThrow({
      where: { userId: a.boss.id },
    });
    await db().mfaCredential.update({
      where: { userId: b.boss.id },
      data: { secret, lastUsedStep: 0 },
    });
    expect((await second(await pass(b.boss), totp(a.secret))).status).toBe(500);
  });

  it('can be reset from the server, which signs the person out', async () => {
    const { boss, token, codes } = await enroll();
    const plain = db() as unknown as PrismaClient;
    expect(await resetMfa(plain, 'nobody@example.com')).toBe(false);
    const waiting = await pass(boss);
    expect(await resetMfa(plain, ` ${boss.email.toUpperCase()}`)).toBe(true);
    expect(await status('/companies', token)).toBe(401);
    expect((await second(waiting, codes[0])).status).toBe(400);
    expect((await first(boss)).data.setup).not.toBeNull();
    expect(await logged(boss.id, 'MFA_RESET')).toBe(1);
  });
});
