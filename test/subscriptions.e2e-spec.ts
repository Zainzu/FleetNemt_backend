/* eslint-disable @typescript-eslint/no-unsafe-member-access --
   response bodies are untyped JSON */
import { randomUUID } from 'node:crypto';
import { hashPassword } from './../src/auth/utils/password.util';
import { UserRole, UserStatus } from './../src/generated/prisma/client';
import { createE2eApp } from './e2e-app';

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'Driver-pass-1';

describe('Subscriptions managed by super admins (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let boss: { id: string; token: string };
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({});
    boss = await e2e.addUser('subs-boss', UserRole.SUPER_ADMIN);
  });
  afterAll(() => e2e.app.close());

  const setup = async (maxDrivers = 5) => {
    const n = ++count;
    const id = await e2e.addCompany(`Subs ${n}`);
    const plan = await e2e.addSubscription(id, maxDrivers);
    const admin = await e2e.addUser(
      `subs-admin${n}`,
      UserRole.COMPANY_ADMIN,
      id,
    );
    const driver = await e2e.addUser(`subs-driver${n}`, UserRole.DRIVER, id);
    await e2e.prisma.client.user.update({
      where: { id: driver.id },
      data: { passwordHash: await hashPassword(PASSWORD) },
    });
    const act = (action: string, body: object = {}) =>
      e2e.call('patch', `/companies/${id}/subscription`, boss.token, {
        action,
        ...body,
      });
    const activate = (packageId: string) =>
      e2e.call('post', `/companies/${id}/packages`, boss.token, { packageId });
    const setDates = (data: { pausedAt?: Date; endsAt?: Date }) =>
      e2e.prisma.client.companyPackage.updateMany({
        where: { companyId: id, isCurrent: true },
        data,
      });
    const current = async () =>
      (await e2e.call('get', '/company-packages/current', admin.token))
        .data as {
        state: string;
        endsAt: string;
        maxDrivers: number;
      };
    const get = async (path: string, token: string) =>
      (await e2e.call('get', path, token)).status;
    const login = () =>
      e2e.call('post', '/auth/mobile/login', undefined, {
        email: e2e.email(`subs-driver${n}`),
        password: PASSWORD,
      });
    return {
      id,
      plan,
      admin,
      driver,
      act,
      activate,
      setDates,
      current,
      get,
      login,
    };
  };
  /** A package on sale that no company has yet. */
  const onSale = async (maxDrivers = 5) =>
    (await e2e.addSubscription(await e2e.addCompany('Other'), maxDrivers))
      .packageId;

  it('pauses without losing days, and locks drivers out until it is resumed', async () => {
    const c = await setup();
    const tokens = (await c.login()).data as {
      accessToken: string;
      refreshToken: string;
    };
    const refresh = (refreshToken: string) =>
      e2e.call('post', '/auth/refresh', undefined, { refreshToken });
    const before = new Date((await c.current()).endsAt).getTime();

    const paused = await c.act('PAUSED', { reason: ' Asked by company ' });
    expect(paused).toMatchObject({ status: 200, data: { state: 'PAUSED' } });
    expect(await c.get('/auth/me', tokens.accessToken)).toBe(401);
    expect((await refresh(tokens.refreshToken)).status).toBe(401);
    expect((await c.login()).status).toBe(403);
    // The company admin still gets in, sees why, but can't use the drivers page.
    expect(await c.get('/auth/me', c.admin.token)).toBe(200);
    expect(await c.current()).toMatchObject({
      state: 'PAUSED',
      isActive: false,
    });
    expect(await c.get('/drivers', c.admin.token)).toBe(403);

    // Paused 10 days ago: the end date moves 10 days later.
    await c.setDates({ pausedAt: new Date(Date.now() - 10 * DAY) });
    expect((await c.act('RESUMED')).data).toMatchObject({
      state: 'ACTIVE',
      pausedAt: null,
    });
    const after = new Date((await c.current()).endsAt).getTime();
    expect(Math.abs(after - before - 10 * DAY)).toBeLessThan(5000);

    expect(await c.get('/auth/me', tokens.accessToken)).toBe(200);
    expect((await refresh(tokens.refreshToken)).status).toBe(200); // same login still works
    expect(await c.get('/drivers', c.admin.token)).toBe(200);
  });

  it('stays paused past the end date, and gives the days left back', async () => {
    const c = await setup();
    await c.setDates({
      pausedAt: new Date(Date.now() - 20 * DAY),
      endsAt: new Date(Date.now() - 15 * DAY), // 5 days were left
    });
    expect((await c.current()).state).toBe('PAUSED');
    await c.act('RESUMED');
    const { state, endsAt } = await c.current();
    expect(state).toBe('ACTIVE');
    const left = new Date(endsAt).getTime() - Date.now();
    expect(Math.abs(left - 5 * DAY)).toBeLessThan(5000);
  });

  it("doesn't let a company buy its way out of a pause", async () => {
    const c = await setup();
    await c.act('PAUSED');
    const packageId = await onSale();
    const buy = () =>
      e2e.call('post', '/company-packages', c.admin.token, { packageId });
    expect(await buy()).toMatchObject({
      status: 409,
      errorCode: 'SUBSCRIPTION_PAUSED',
    });
    expect((await c.activate(packageId)).status).toBe(201); // a super admin can replace it
    expect((await c.current()).state).toBe('ACTIVE');
  });

  it('extends a running package from its end date and an expired one from today', async () => {
    const c = await setup();
    const before = new Date((await c.current()).endsAt).getTime();
    await c.act('EXTENDED', { days: 7 });
    const after = new Date((await c.current()).endsAt).getTime();
    expect(after - before).toBe(7 * DAY);

    await c.setDates({ endsAt: new Date(Date.now() - 100 * DAY) });
    expect(await c.get('/auth/me', c.driver.token)).toBe(401); // expiry locks drivers out too
    await c.act('EXTENDED', { days: 7 });
    const { state, endsAt } = await c.current();
    expect(state).toBe('ACTIVE');
    const left = new Date(endsAt).getTime() - Date.now();
    expect(Math.abs(left - 7 * DAY)).toBeLessThan(5000);
    expect(await c.get('/auth/me', c.driver.token)).toBe(200);

    for (const days of [undefined, 0, -5, 1.5, 3651, '7']) {
      expect((await c.act('EXTENDED', { days })).status).toBe(400);
    }
  });

  it('cancels at once and for good, until the company gets a new package', async () => {
    const c = await setup();
    expect((await c.act('CANCELLED')).data.state).toBe('CANCELLED');
    expect(await c.get('/vehicles', c.admin.token)).toBe(403);
    expect(await c.get('/auth/me', c.driver.token)).toBe(401);
    for (const action of ['RESUMED', 'PAUSED', 'CANCELLED'])
      expect((await c.act(action)).status).toBe(409);
    expect((await c.act('EXTENDED', { days: 5 })).status).toBe(409);

    const bought = await e2e.call('post', '/company-packages', c.admin.token, {
      packageId: await onSale(),
    });
    expect(bought.status).toBe(201);
    expect(await c.get('/auth/me', c.driver.token)).toBe(200);
  });

  it('activates a package by hand under the same driver limits', async () => {
    const c = await setup();
    await e2e.addUser(`subs-extra${count}`, UserRole.DRIVER, c.id);
    expect((await c.activate(c.plan.packageId)).status).toBe(409); // already running
    const small = await onSale(1);
    expect(await c.activate(small)).toMatchObject({
      status: 409,
      errorCode: 'TOO_MANY_ACTIVE_DRIVERS',
    });
    expect((await c.current()).maxDrivers).toBe(5);

    await c.act('CANCELLED');
    expect((await c.activate(small)).status).toBe(409); // still nobody picked for them
    const freed = await e2e.call(
      'patch',
      `/drivers/${c.driver.id}/status`,
      c.admin.token,
      { status: 'BLOCKED' },
    );
    expect(freed.status).toBe(200);
    expect((await c.activate(small)).status).toBe(201);
    const active = await e2e.prisma.client.user.count({
      where: {
        companyId: c.id,
        role: UserRole.DRIVER,
        status: UserStatus.ACTIVE,
      },
    });
    expect(active).toBe(1);
    expect((await c.activate(randomUUID())).status).toBe(404);

    // A company that never had a package.
    const id = await e2e.addCompany('New');
    const path = `/companies/${id}`;
    const none = await e2e.call('patch', `${path}/subscription`, boss.token, {
      action: 'PAUSED',
    });
    expect(none.status).toBe(409);
    const first = await e2e.call('post', `${path}/packages`, boss.token, {
      packageId: small,
    });
    expect(first.status).toBe(201);
    const unknown = `/companies/${randomUUID()}`;
    for (const [method, sub, body] of [
      ['post', 'packages', { packageId: small }],
      ['patch', 'subscription', { action: 'PAUSED' }],
      ['get', 'subscription-history', undefined],
    ] as const) {
      const res = await e2e.call(method, `${unknown}/${sub}`, boss.token, body);
      expect(res.status).toBe(404);
    }
  });

  it('records who did what and why, and filters companies by state', async () => {
    const c = await setup();
    await c.act('EXTENDED', { days: 3 });
    await c.act('PAUSED', { reason: 'Holiday' });
    const listed = async (state: string) =>
      (
        await e2e.call(
          'get',
          `/companies?packageState=${state}&search=${encodeURIComponent(`Subs ${count} ${e2e.run}`)}`,
          boss.token,
        )
      ).data as { packageState: string }[];
    expect(await listed('PAUSED')).toMatchObject([{ packageState: 'PAUSED' }]);
    expect(await listed('ACTIVE')).toEqual([]);
    expect(await listed('EXPIRED')).toEqual([]);
    await c.act('CANCELLED');
    expect(await listed('CANCELLED')).toHaveLength(1);
    expect(await listed('PAUSED')).toEqual([]);
    await c.activate(await onSale());
    expect(await listed('ACTIVE')).toHaveLength(1);

    const history = await e2e.call(
      'get',
      `/companies/${c.id}/subscription-history`,
      boss.token,
    );
    expect(history.data).toMatchObject([
      { action: 'ACTIVATED', changedBy: { id: boss.id } },
      { action: 'CANCELLED', days: null },
      { action: 'PAUSED', reason: 'Holiday' },
      { action: 'EXTENDED', days: 3 },
    ]);
  });

  it('applies only one of two simultaneous cancels or resumes', async () => {
    const c = await setup();
    await c.act('PAUSED');
    const resumes = await Promise.all([c.act('RESUMED'), c.act('RESUMED')]);
    expect(resumes.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});
