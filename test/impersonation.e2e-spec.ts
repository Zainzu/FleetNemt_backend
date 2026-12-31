/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument --
   response bodies are untyped JSON */
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { hashPassword } from './../src/auth/utils/password.util';
import {
  CompanyStatus,
  UserRole,
  UserStatus,
} from './../src/generated/prisma/client';
import { ImpersonationService } from './../src/impersonation/impersonation.service';
import { createE2eApp, Method } from './e2e-app';

const PASSWORD = 'Super-secret-1';
const REASON = 'Ticket 1042: checking the driver list';

/** A login as the browser has it: the refresh cookie, and an access token that can be renewed. */
interface Login {
  id: string;
  sid: string;
  cookie: string;
  token: string;
}

describe('Impersonation (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let passwordHash: string;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({
      sendDriverWelcome: jest.fn().mockResolvedValue(undefined),
    });
    passwordHash = await hashPassword(PASSWORD);
  });
  afterAll(() => e2e.app.close());

  const db = () => e2e.prisma.client;
  const jwt = () => e2e.app.get(JwtService);
  const sidOf = (token: string) =>
    jwt().decode<{ sid: string; imp?: string }>(token);

  /** Calls an auth endpoint with the refresh cookie and keeps the new tokens. */
  const authCall = async (path: string, cookie = '', body = {}) => {
    const res = await request(e2e.app.getHttpServer())
      .post(`/api/auth/${path}`)
      .set('X-Forwarded-For', `198.19.0.${++count % 250}`)
      .set('Cookie', cookie)
      .send(body);
    const set = (res.headers['set-cookie'] as unknown as string[]) ?? [];
    return {
      status: res.status,
      cookie: set[0]?.split(';')[0] ?? cookie,
      token: (res.body as { data: { accessToken: string } }).data?.accessToken,
      mfaToken: (res.body as { data: { mfaToken?: string } }).data?.mfaToken,
    };
  };
  const loginAgain = async (id: string, email: string): Promise<Login> => {
    const body = { email, password: PASSWORD };
    const { mfaToken } = await authCall('admin/login', '', body);
    const code = await e2e.mfaCode(id);
    const { status, cookie, token } = await authCall('admin/login/verify', '', {
      mfaToken,
      code,
    });
    expect(status).toBe(200);
    return { id, sid: sidOf(token).sid, cookie, token };
  };
  const addBoss = async (name = `boss${++count}`) => {
    const { id } = await e2e.addUser(name, UserRole.SUPER_ADMIN);
    await db().user.update({ where: { id }, data: { passwordHash } });
    await e2e.setUpMfa(id);
    return { ...(await loginAgain(id, e2e.email(name))), name };
  };
  const refresh = async (login: Login) => {
    const { status, cookie, token } = await authCall('refresh', login.cookie);
    if (status === 200) Object.assign(login, { cookie, token });
    return status;
  };

  const addCompany = async () => {
    const n = ++count;
    const id = await e2e.addCompany(`Imp${n}`);
    await e2e.addSubscription(id);
    const admin = await e2e.addUser(`admin${n}`, UserRole.COMPANY_ADMIN, id);
    const driver = await e2e.addUser(`driver${n}`, UserRole.DRIVER, id);
    const vehicle = await db().vehicle.create({
      data: {
        companyId: id,
        plateNumber: `P-${n}`,
        make: 'Ford',
        model: 'Transit',
        year: 2024,
      },
    });
    return { id, admin, driver, vehicle };
  };
  const post = (token: string | undefined, body: object) =>
    e2e.call('post', '/impersonation', token, body);
  const start = async (login: Login, companyId: string, extra = {}) =>
    post(login.token, {
      companyId,
      reason: REASON,
      password: PASSWORD,
      code: await e2e.mfaCode(login.id),
      ...extra,
    });
  /** A super admin who is impersonating a company, with the tokens for it. */
  const setup = async () => {
    const company = await addCompany();
    const boss = await addBoss();
    const adminToken = boss.token;
    expect((await start(boss, company.id)).status).toBe(200);
    expect(await refresh(boss)).toBe(200);
    const { impersonationId } = await sessionRow(boss);
    return { boss, company, adminToken, impersonationId: impersonationId! };
  };
  const sessionRow = (login: Login) =>
    db().session.findUniqueOrThrow({ where: { id: login.sid } });
  const row = (id: string) =>
    db().impersonationSession.findUniqueOrThrow({ where: { id } });
  const eventsOf = (impersonationId: string) =>
    db().impersonationEvent.findMany({
      where: { impersonationId },
      orderBy: { createdAt: 'asc' },
    });
  const failuresOf = (actorId: string | null) =>
    db().impersonationEvent.findMany({
      where: { type: 'START_FAILED', actorId },
    });
  const exit = (login: Login) =>
    e2e.call('post', '/impersonation/exit', login.token);
  const get = (path: string, token: string) => e2e.call('get', path, token);
  /** The database refuses to change the times, so tests switch that off for a moment. */
  const expire = (id: string) =>
    db().$transaction(async (tx) => {
      const trigger = `"impersonation_sessions" %s TRIGGER "impersonation_sessions_only_end"`;
      await tx.$executeRawUnsafe(
        `ALTER TABLE ${trigger.replace('%s', 'DISABLE')}`,
      );
      await tx.$executeRaw`UPDATE impersonation_sessions SET "startedAt" = now() - interval '40 min',
        "expiresAt" = now() - interval '10 min' WHERE id = ${id}::uuid`;
      await tx.$executeRawUnsafe(
        `ALTER TABLE ${trigger.replace('%s', 'ENABLE')}`,
      );
    });

  describe('starting', () => {
    it('gives access to the chosen company only, as its admin, keeping who it really is', async () => {
      const { boss, company, impersonationId } = await setup();
      const me = await get('/auth/me', boss.token);
      expect(me).toMatchObject({
        status: 200,
        data: {
          id: boss.id,
          firstName: boss.name,
          role: 'COMPANY_ADMIN',
          companyId: company.id,
          company: { id: company.id },
        },
      });
      expect(me.data.impersonation.secondsLeft).toBeGreaterThan(29 * 60);
      expect(me.data.impersonation.secondsLeft).toBeLessThanOrEqual(30 * 60);

      const drivers = await get('/drivers', boss.token);
      expect(drivers.data.map((d: { id: string }) => d.id)).toEqual([
        company.driver.id,
      ]);
      // Nobody's account changed: no ownership, no role.
      expect(
        await db().user.findUnique({ where: { id: boss.id } }),
      ).toMatchObject({ role: 'SUPER_ADMIN', companyId: null });
      expect(await row(impersonationId)).toMatchObject({
        superAdminId: boss.id,
        companyId: company.id,
        targetRole: 'COMPANY_ADMIN',
        reason: REASON,
        endedAt: null,
      });
      expect((await row(impersonationId)).ipAddress).toMatch(/^198\.18\./);
    });

    it('refuses everyone who is not a super admin, and logs the try', async () => {
      const { id, admin, driver } = await addCompany();
      const body = { companyId: id, reason: REASON, password: PASSWORD };
      for (const user of [admin, driver]) {
        expect((await post(user.token, body)).status).toBe(403);
        expect(await failuresOf(user.id)).toMatchObject([
          { companyId: id, detail: expect.stringContaining('permission') },
        ]);
      }
      expect((await post(undefined, body)).status).toBe(401);
      expect((await post('not-a-token', body)).status).toBe(401);
      expect((await failuresOf(null)).length).toBe(2);
      expect(
        await db().impersonationSession.count({ where: { companyId: id } }),
      ).toBe(0);
      for (const user of [admin, driver]) {
        for (const path of ['', '/failed-starts', `/${randomUUID()}/events`]) {
          expect((await get(`/impersonation${path}`, user.token)).status).toBe(
            403,
          );
        }
      }
    });

    it('refuses a missing reason or password, extra fields, and companies not in use', async () => {
      const boss = await addBoss();
      const { id } = await addCompany();
      const bad = [
        { reason: '    ' },
        { password: undefined },
        { code: undefined },
        { companyId: 'x' },
        { role: 'SUPER_ADMIN' },
        { superAdminId: boss.id },
        { expiresAt: '2099-01-01' },
      ];
      for (const extra of bad) {
        expect((await start(boss, id, extra)).status).toBe(400);
      }
      expect((await start(boss, randomUUID())).status).toBe(404);
      for (const status of ['SUSPENDED', 'DEACTIVATED'] as CompanyStatus[]) {
        await db().company.update({ where: { id }, data: { status } });
        expect((await start(boss, id)).status).toBe(409);
      }
      expect((await failuresOf(boss.id)).length).toBe(bad.length + 3);
      expect((await sessionRow(boss)).impersonationId).toBeNull();
    });

    it('locks after five wrong passwords, even when they come at the same time', async () => {
      const boss = await addBoss();
      const { id } = await addCompany();
      const tries = await Promise.all(
        Array.from({ length: 9 }, () => start(boss, id, { password: 'nope' })),
      );
      const statuses = tries.map((t) => t.status).sort();
      expect(statuses).toEqual([400, 400, 400, 400, 400, 429, 429, 429, 429]);
      expect((await start(boss, id)).status).toBe(429); // right password
      const wrong = (await failuresOf(boss.id)).filter(
        (f) => f.detail === 'Your password is incorrect',
      );
      expect(wrong).toHaveLength(5);
      expect(JSON.stringify(await failuresOf(boss.id))).not.toContain('nope');
      // The login itself goes on working.
      expect((await get('/companies', boss.token)).status).toBe(200);
    });

    it('does not let one person flood the log', async () => {
      const { driver, id } = await addCompany();
      for (let i = 0; i < 35; i++) await post(driver.token, { companyId: id });
      expect((await failuresOf(driver.id)).length).toBe(30);
    });

    it('allows one at a time: starting elsewhere ends the first', async () => {
      const { boss, impersonationId } = await setup();
      const second = await loginAgain(boss.id, e2e.email(boss.name));
      const other = await addCompany();
      expect((await start(second, other.id)).status).toBe(200);
      expect(await row(impersonationId)).toMatchObject({
        endReason: 'REPLACED',
      });
      expect(await get('/drivers', boss.token)).toMatchObject({
        status: 403,
        errorCode: 'IMPERSONATION_ENDED',
      });
    });

    it('lets only one of several simultaneous starts win', async () => {
      const boss = await addBoss();
      const companies = await Promise.all([addCompany(), addCompany()]);
      const results = await Promise.all(
        companies.map(({ id }) => start(boss, id)),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(
        await db().impersonationSession.count({
          where: { superAdminId: boss.id, endedAt: null },
        }),
      ).toBe(1);
    });
  });

  describe('staying inside the company', () => {
    it('cannot reach other companies by id, query, header or body', async () => {
      const { boss, company } = await setup();
      const other = await addCompany();
      const calls: [Method, string, object?][] = [
        ['get', `/drivers/${other.driver.id}`],
        ['patch', `/drivers/${other.driver.id}`, { firstName: 'Hacked' }],
        [
          'patch',
          `/vehicles/${other.vehicle.id}`,
          { plateNumber: 'X', make: 'X', model: 'X', year: 2024 },
        ],
        [
          'patch',
          `/vehicles/${company.vehicle.id}/driver`,
          { driverId: other.driver.id },
        ],
        [
          'patch',
          `/vehicles/${other.vehicle.id}/driver`,
          { driverId: company.driver.id },
        ],
      ];
      for (const [method, path, body] of calls) {
        const { status } = await e2e.call(method, path, boss.token, body);
        expect([path, status]).toEqual([path, 404]);
      }
      // Unknown query and body fields are refused, not followed.
      for (const path of ['/drivers', '/vehicles', '/activity']) {
        const { status } = await get(
          `${path}?companyId=${other.id}`,
          boss.token,
        );
        expect([path, status]).toEqual([path, 400]);
      }
      expect(
        (
          await e2e.call('post', '/drivers', boss.token, {
            firstName: 'A',
            lastName: 'B',
            email: e2e.email('smuggled'),
            companyId: other.id,
          })
        ).status,
      ).toBe(400);
      const res = await request(e2e.app.getHttpServer())
        .get('/api/drivers')
        .set('Authorization', `Bearer ${boss.token}`)
        .set('X-Company-Id', other.id)
        .set('X-Role', 'SUPER_ADMIN')
        .set('X-HTTP-Method-Override', 'DELETE');
      expect(
        (res.body as { data: { id: string }[] }).data.map((d) => d.id),
      ).toEqual([company.driver.id]);
      expect(
        await db().user.findUnique({ where: { id: other.driver.id } }),
      ).toMatchObject({ firstName: expect.not.stringContaining('Hacked') });
    });

    it('sees the activity and totals of that company only, not of the platform', async () => {
      const { boss, company } = await setup();
      const other = await addCompany();
      const activity = await get('/activity?limit=100', boss.token);
      expect(activity.data.length).toBeGreaterThan(0);
      for (const { company: c } of activity.data) {
        expect(c.id).toBe(company.id);
      }
      expect(JSON.stringify(activity.data)).not.toContain(other.id);
      const counts = await get('/vehicles/counts', boss.token);
      const real = await get('/vehicles/counts', company.admin.token);
      expect(counts.data).toEqual(real.data);
    });

    it('changes the company as FleetNemt support, linked to the impersonation', async () => {
      const { boss, company, impersonationId } = await setup();
      const edited = await e2e.call(
        'patch',
        `/drivers/${company.driver.id}`,
        boss.token,
        { phone: '555' },
      );
      expect(edited.status).toBe(200);
      expect(
        await db().activityLog.findFirst({
          where: { companyId: company.id, action: 'DRIVER_EDITED' },
        }),
      ).toMatchObject({ actorId: boss.id, impersonationId });

      const seen = await get('/activity', company.admin.token);
      expect(seen.data).toMatchObject([
        { action: 'DRIVER_EDITED', actor: { name: 'FleetNemt' } },
        { action: 'SUPPORT_STARTED', actor: { name: 'FleetNemt' } },
      ]);
      // Neither the name nor the reason reaches the company.
      const text = JSON.stringify(seen.data);
      expect(text).not.toContain(boss.name);
      expect(text).not.toContain('Ticket');
      expect(text).not.toContain('impersonat');

      const watcher = await addBoss();
      const all = await get('/activity?limit=100', watcher.token);
      const entry = all.data.find(
        (a: { action: string; company: { id: string } | null }) =>
          a.action === 'DRIVER_EDITED' && a.company?.id === company.id,
      );
      expect(entry.impersonated).toBe(true);
    });

    it("does not label the same person's own work in another login", async () => {
      const { boss } = await setup();
      const own = await loginAgain(boss.id, e2e.email(boss.name));
      const other = await addCompany();
      const done = await e2e.call(
        'patch',
        `/companies/${other.id}`,
        own.token,
        {
          name: `Renamed ${randomUUID()}`,
        },
      );
      expect(done.status).toBe(200);
      expect(
        await db().activityLog.findFirst({
          where: { companyId: other.id, action: 'COMPANY_EDITED' },
        }),
      ).toMatchObject({ actorId: boss.id, impersonationId: null });
    });
  });

  describe('every route of the API', () => {
    // Anyone may call these without logging in; they never look at the access token.
    const PUBLIC = [
      'GET /api',
      'GET /api/packages/active',
      'POST /api/auth/web/login',
      'POST /api/auth/admin/login',
      'POST /api/auth/admin/login/verify',
      'POST /api/auth/mobile/login',
      'POST /api/auth/mobile/verify-email',
      'POST /api/auth/mobile/forgot-password',
      'POST /api/auth/mobile/verify-reset-code',
      'POST /api/auth/refresh',
      'POST /api/auth/logout',
      'POST /api/auth/register',
      'POST /api/auth/verify-email',
      'POST /api/auth/resend-verification',
      'POST /api/auth/accept-invitation',
      'POST /api/auth/forgot-password',
      'POST /api/auth/reset-password',
    ];
    // What an impersonating super admin may call. A new route that is reachable must be added here
    // on purpose, or this test fails.
    const LIVE = 'GET /api/events'; // allowed, but not called below: it stays open
    const ALLOWED = [
      'GET /api/auth/me',
      'GET /api/activity',
      'GET /api/company-packages',
      'GET /api/company-packages/current',
      'GET /api/company-packages/driver-usage',
      'GET /api/drivers',
      'GET /api/drivers/:id',
      'GET /api/vehicles',
      'GET /api/vehicles/counts',
      'GET /api/vehicles/:id',
      'GET /api/vehicles/:id/drivers',
      'GET /api/vehicle-issues',
      'GET /api/drivers/:driverId/leaves',
      'GET /api/inspections',
      'GET /api/inspections/:id',
      'GET /api/inspections/photos/:photoId',
      'GET /api/notifications',
      'GET /api/notifications/unread-count',
      'GET /api/trips',
      'GET /api/trips/summary',
      'GET /api/trips/availability',
      'GET /api/trips/:id',
      'POST /api/trips',
      'PATCH /api/trips/:id',
      'POST /api/trips/:id/assign',
      'POST /api/vehicle-issues',
      LIVE,
      'POST /api/drivers',
      'PATCH /api/drivers/:id',
      'POST /api/vehicles',
      'PATCH /api/vehicles/:id',
      'PATCH /api/vehicles/:id/driver',
      'POST /api/impersonation/exit',
    ];

    const routes = () => {
      const { router } = e2e.app.getHttpAdapter().getInstance() as {
        router: {
          stack: {
            route?: { path: string; methods: Record<string, boolean> };
          }[];
        };
      };
      return router.stack
        .flatMap(({ route }) =>
          route
            ? Object.keys(route.methods).map(
                (m) => `${m.toUpperCase()} ${route.path}`,
              )
            : [],
        )
        .filter((route) => !PUBLIC.includes(route));
    };
    const send = (route: string, token?: string) => {
      const [method, path] = route.split(' ');
      return e2e.call(
        method.toLowerCase() as Method,
        path.replace('/api', '').replace(/:\w+/g, randomUUID()),
        token,
        {},
      );
    };

    it('needs a login', async () => {
      expect(routes().length).toBeGreaterThan(35);
      for (const route of routes()) {
        expect([route, (await send(route)).status]).toEqual([route, 401]);
      }
    });

    it('is closed while impersonating unless listed as allowed', async () => {
      const { boss, impersonationId } = await setup();
      const all = routes();
      for (const route of ALLOWED) expect(all).toContain(route);
      const closed = all.filter((route) => !ALLOWED.includes(route));
      for (const route of closed) {
        const { status, errorCode } = await send(route, boss.token);
        expect([route, status, errorCode]).toEqual([
          route,
          403,
          'BLOCKED_WHILE_IMPERSONATING',
        ]);
      }
      const blocked = (await eventsOf(impersonationId)).filter(
        (e) => e.type === 'BLOCKED',
      );
      expect(blocked).toHaveLength(closed.length);

      for (const route of ALLOWED.filter(
        (r) => !r.endsWith('/exit') && r !== LIVE,
      )) {
        const { status } = await send(route, boss.token);
        expect([route, [200, 400, 404].includes(status)]).toEqual([
          route,
          true,
        ]);
      }
    });

    it('is closed once the impersonation has expired, except exiting', async () => {
      const { boss, impersonationId } = await setup();
      await expire(impersonationId);
      for (const route of routes().filter((r) => !r.endsWith('/exit'))) {
        const { status, errorCode } = await send(route, boss.token);
        expect([route, status, errorCode]).toEqual([
          route,
          403,
          'IMPERSONATION_ENDED',
        ]);
      }
    });

    it('works as before for super admins and company admins', async () => {
      const boss = await addBoss();
      const { admin } = await addCompany();
      for (const path of ['/companies', '/users', '/packages', '/activity']) {
        expect((await get(path, boss.token)).status).toBe(200);
      }
      expect((await get('/drivers', boss.token)).status).toBe(403);
      expect((await get('/drivers', admin.token)).status).toBe(200);
      expect((await get('/companies', admin.token)).status).toBe(403);
      expect((await get('/auth/me', boss.token)).data.impersonation).toBeNull();
      // A real company admin has nothing to exit.
      expect(
        (await e2e.call('post', '/impersonation/exit', admin.token)).status,
      ).toBe(403);
    });
  });

  describe('tokens', () => {
    it('refuses forged and altered tokens', async () => {
      const { boss, company, impersonationId } = await setup();
      const { sid } = boss;
      const other = await setup();
      const sign = (payload: object, secret?: string) =>
        jwt().signAsync(payload, secret ? { secret } : undefined);
      const [head, , signature] = boss.token.split('.');
      const claims = { sub: boss.id, sid, imp: impersonationId };
      const encode = (v: object) =>
        Buffer.from(JSON.stringify(v)).toString('base64url');
      const forged = [
        `${head}.${encode({ ...claims, companyId: other.company.id })}.${signature}`,
        `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`,
        await sign(claims, 'x'.repeat(40)),
        // Properly signed, so even a leaked detail doesn't help: ids that don't belong together.
        await sign({ ...claims, imp: other.impersonationId }),
        await sign({ ...claims, sid: other.boss.sid }),
        await sign({ ...claims, sub: company.admin.id }),
        await sign({ sub: boss.id, sid }),
        await sign({ sub: boss.id }),
        await sign({ sub: company.admin.id, imp: impersonationId }),
      ];
      for (const [i, token] of forged.entries()) {
        for (const path of ['/drivers', '/companies']) {
          expect([i, (await get(path, token)).status]).toEqual([i, 401]);
        }
      }
      // Extra claims in a valid token change nothing.
      const extra = await sign({
        ...claims,
        role: 'SUPER_ADMIN',
        companyId: other.company.id,
      });
      expect((await get('/auth/me', extra)).data).toMatchObject({
        role: 'COMPANY_ADMIN',
        companyId: company.id,
      });
      expect((await get('/companies', extra)).status).toBe(403);
    });

    it('works only in the mode it was issued in: before, during and after', async () => {
      const { boss, adminToken } = await setup();
      const changed = { status: 401, errorCode: 'SESSION_MODE_CHANGED' };
      expect(await get('/companies', adminToken)).toMatchObject(changed);
      expect(await get('/drivers', adminToken)).toMatchObject(changed);

      const during = boss.token;
      expect((await exit(boss)).status).toBe(200);
      expect(await get('/drivers', during)).toMatchObject(changed);
      expect(await get('/companies', during)).toMatchObject(changed);
      expect(await exit(boss)).toMatchObject(changed);

      expect(await refresh(boss)).toBe(200);
      expect(sidOf(boss.token).imp).toBeUndefined();
      expect((await get('/companies', boss.token)).status).toBe(200);
      expect((await get('/drivers', boss.token)).status).toBe(403);

      // A later one doesn't bring the first one's token back to life.
      const next = await addCompany();
      expect((await start(boss, next.id)).status).toBe(200);
      expect(await get('/drivers', during)).toMatchObject(changed);
    });

    it('never sends a password, hash or refresh token to the page', async () => {
      const company = await addCompany();
      const boss = await addBoss();
      const started = await start(boss, company.id);
      expect(Object.keys(started.data).sort()).toEqual([
        'companyName',
        'expiresAt',
      ]);
      await refresh(boss);
      const me = JSON.stringify(await get('/auth/me', boss.token));
      expect(me).not.toMatch(/argon2|password|refresh/i);
    });

    it('tells browsers and proxies to keep no copies', async () => {
      const { boss } = await setup();
      const res = await request(e2e.app.getHttpServer())
        .get('/api/drivers')
        .set('Authorization', `Bearer ${boss.token}`);
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('ending', () => {
    it('exits at once and records it', async () => {
      const { boss, company, impersonationId } = await setup();
      await get('/drivers?search=Smith', boss.token);
      expect((await exit(boss)).status).toBe(200);
      expect((await sessionRow(boss)).impersonationId).toBeNull();
      const ended = await row(impersonationId);
      expect(ended.endReason).toBe('EXITED');
      expect(ended.endedAt).not.toBeNull();
      const events = await eventsOf(impersonationId);
      expect(
        events.map(({ type, method, path }) => [type, method, path]),
      ).toEqual([
        ['STARTED', null, null],
        ['REQUEST', 'GET', '/api/drivers'],
        ['REQUEST', 'POST', '/api/impersonation/exit'],
        ['ENDED', null, null],
      ]);
      for (const event of events) {
        expect(event).toMatchObject({
          actorId: boss.id,
          companyId: company.id,
        });
      }
      expect(JSON.stringify(events)).not.toContain('Smith');
      expect(
        await db().activityLog.count({
          where: { impersonationId, action: 'SUPPORT_ENDED' },
        }),
      ).toBe(1);
    });

    it('locks when time is up, and refreshing does not extend or free it', async () => {
      const { boss, impersonationId } = await setup();
      const before = await row(impersonationId);
      await refresh(boss);
      expect((await row(impersonationId)).expiresAt).toEqual(before.expiresAt);

      await expire(impersonationId);
      const ended = { status: 403, errorCode: 'IMPERSONATION_ENDED' };
      expect(await get('/drivers', boss.token)).toMatchObject(ended);
      expect(await refresh(boss)).toBe(200);
      for (const path of ['/drivers', '/companies', '/activity', '/auth/me']) {
        expect(await get(path, boss.token)).toMatchObject(ended);
      }
      await e2e.app.get(ImpersonationService).closeEnded();
      expect(await row(impersonationId)).toMatchObject({
        endReason: 'EXPIRED',
        endedAt: (await row(impersonationId)).expiresAt,
      });
      expect(await get('/companies', boss.token)).toMatchObject(ended); // still locked

      expect((await exit(boss)).status).toBe(200);
      expect(await refresh(boss)).toBe(200);
      expect((await get('/companies', boss.token)).status).toBe(200);
      const ends = (await eventsOf(impersonationId)).filter(
        (e) => e.type === 'ENDED',
      );
      expect(ends).toHaveLength(1);
    });

    it('ends with the login: logging out, being signed out, or the login running out', async () => {
      const out = await setup();
      expect((await authCall('logout', out.boss.cookie)).status).toBe(200);
      expect((await get('/drivers', out.boss.token)).status).toBe(401);
      expect(await refresh(out.boss)).toBe(401);
      expect(await row(out.impersonationId)).toMatchObject({
        endReason: 'LOGIN_ENDED',
      });
      // A new login starts as a super admin, not in the old impersonation.
      const again = await loginAgain(out.boss.id, e2e.email(out.boss.name));
      expect((await get('/companies', again.token)).status).toBe(200);

      const ended = [{ revokedAt: new Date() }, { expiresAt: new Date(0) }];
      for (const data of ended) {
        const { boss, impersonationId } = await setup();
        await db().session.update({ where: { id: boss.sid }, data });
        expect((await get('/drivers', boss.token)).status).toBe(401);
        expect(await refresh(boss)).toBe(401);
        await e2e.app.get(ImpersonationService).closeEnded();
        expect((await row(impersonationId)).endReason).toBe('LOGIN_ENDED');
      }
    });

    it('ends when a stolen, already used refresh token is replayed', async () => {
      const { boss } = await setup();
      const stolen = boss.cookie;
      await refresh(boss);
      expect((await authCall('refresh', stolen)).status).toBe(401);
      expect((await get('/drivers', boss.token)).status).toBe(401);
    });

    it('ends when the super admin is blocked, removed or loses the role', async () => {
      const company = await addCompany();
      const losses = [
        { status: UserStatus.BLOCKED },
        { deletedAt: new Date() },
        { role: UserRole.COMPANY_ADMIN, companyId: company.id },
      ];
      for (const data of losses) {
        const { boss, impersonationId } = await setup();
        await db().user.update({ where: { id: boss.id }, data });
        expect((await get('/drivers', boss.token)).status).toBe(401);
        await e2e.app.get(ImpersonationService).closeEnded();
        expect((await row(impersonationId)).endReason).toBe('ACCESS_REMOVED');
      }
    });

    it('ends when the company is suspended', async () => {
      const { boss, company, impersonationId } = await setup();
      await db().company.update({
        where: { id: company.id },
        data: { status: CompanyStatus.SUSPENDED },
      });
      expect((await get('/drivers', boss.token)).status).toBe(403);
      expect((await exit(boss)).status).toBe(200);
      expect((await row(impersonationId)).endReason).toBe('COMPANY_BLOCKED');
    });
  });

  describe('audit log', () => {
    it('cannot be changed or deleted, not even by the app', async () => {
      const { boss, impersonationId: id } = await setup();
      const other = await addCompany();
      const [event] = await eventsOf(id);
      const update = (data: object) =>
        db().impersonationSession.update({ where: { id }, data });
      const tries = [
        () => update({ expiresAt: new Date('2099-01-01') }),
        () => update({ companyId: other.id }),
        () => update({ reason: 'Nothing to see' }),
        () =>
          update({
            endedAt: new Date(),
            endReason: 'EXITED',
            companyId: other.id,
          }),
        () => db().impersonationSession.delete({ where: { id } }),
        () => db().impersonationEvent.deleteMany({}),
        () =>
          db().impersonationEvent.update({
            where: { id: event.id },
            data: { detail: 'x' },
          }),
        () => db().$executeRaw`TRUNCATE impersonation_events`,
        () => db().$executeRaw`TRUNCATE impersonation_sessions CASCADE`,
      ];
      for (const attempt of tries) await expect(attempt()).rejects.toThrow();

      await exit(boss);
      // Not reopened, and not ended a second time.
      await expect(
        update({ endedAt: null, endReason: null }),
      ).rejects.toThrow();
      await expect(
        update({ endedAt: new Date(), endReason: 'EXPIRED' }),
      ).rejects.toThrow();
      expect(await eventsOf(id)).toHaveLength(4 - 1);
    });

    it('is readable by super admins', async () => {
      const { boss, company, impersonationId } = await setup();
      await e2e.call('post', '/company-packages', boss.token, {});
      await exit(boss);
      await refresh(boss);
      const list = await get('/impersonation?limit=100', boss.token);
      const entry = list.data.find(
        (i: { id: string }) => i.id === impersonationId,
      );
      expect(entry).toMatchObject({
        superAdmin: { id: boss.id },
        company: { id: company.id },
        reason: REASON,
        endReason: 'EXITED',
        blockedCount: 1,
      });
      const events = await get(
        `/impersonation/${impersonationId}/events`,
        boss.token,
      );
      expect(events.data.map((e: { type: string }) => e.type)).toEqual([
        'STARTED',
        'BLOCKED',
        'REQUEST',
        'ENDED',
      ]);
      const failed = await get('/impersonation/failed-starts', boss.token);
      expect(failed.status).toBe(200);
      expect(failed.meta.total).toBeGreaterThan(0);
      expect(
        (await get(`/impersonation/${randomUUID()}/events`, boss.token)).status,
      ).toBe(404);
    });
  });
});
