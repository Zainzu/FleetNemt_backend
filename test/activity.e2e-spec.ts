/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   response bodies are untyped JSON */
import { ActivityService } from './../src/activity/activity.service';
import { hashPassword } from './../src/auth/utils/password.util';
import { UserRole } from './../src/generated/prisma/client';
import { createE2eApp } from './e2e-app';

interface Entry {
  action: string;
  targetName: string | null;
  detail: string | null;
  createdAt: string;
  actor: { name: string; role: UserRole };
  company: { id: string; name: string } | null;
}

describe('Activity log (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let boss: { id: string; token: string };
  let count = 0;

  beforeAll(async () => {
    const sent = () => Promise.resolve();
    e2e = await createE2eApp({
      sendDriverWelcome: sent,
      sendCompanyInvitation: sent,
      sendVerificationCode: sent,
    });
    boss = await e2e.addUser('Bossman', UserRole.SUPER_ADMIN);
  });

  afterAll(() => e2e.app.close());

  const setup = async (seats = 5) => {
    const n = ++count;
    const companyId = await e2e.addCompany(`Log ${n}`);
    const { packageId } = await e2e.addSubscription(companyId, seats);
    const admin = await e2e.addUser(
      `Owner${n}`,
      UserRole.COMPANY_ADMIN,
      companyId,
    );
    return { n, companyId, packageId, admin };
  };

  const read = async (token: string, query = '') => {
    const res = await e2e.call('get', `/activity?limit=100&${query}`, token);
    expect(res.status).toBe(200);
    return res.data as Entry[];
  };
  const actions = async (token: string, query = '') =>
    (await read(token, query)).map(({ action }) => action);

  const driver = (name: string) => ({
    firstName: 'Zed',
    lastName: 'Quill',
    email: e2e.email(name),
  });

  it('records driver changes, and nothing when nothing changed or it failed', async () => {
    const { n, admin } = await setup(1);
    const call = (method: 'post' | 'patch', path: string, body: object) =>
      e2e.call(method, path, admin.token, body);

    const { id } = (await call('post', '/drivers', driver(`d${n}`))).data;
    await call('patch', `/drivers/${id}`, { firstName: 'Zoe' });
    for (const status of ['ACTIVE', 'BLOCKED', 'BLOCKED', 'ACTIVE']) {
      await call('patch', `/drivers/${id}/status`, { status });
    }
    const full = await call('post', '/drivers', driver(`full${n}`));
    expect(full.status).toBe(409);

    const log = await read(admin.token);
    expect(log.map(({ action }) => action)).toEqual([
      'DRIVER_ACTIVATED',
      'DRIVER_DEACTIVATED',
      'DRIVER_EDITED',
      'DRIVER_ADDED',
    ]);
    expect(log[2]).toMatchObject({
      targetName: 'Zoe Quill',
      actor: { name: `Owner${n} Test`, role: 'COMPANY_ADMIN' },
    });
    expect(log[3].targetName).toBe('Zed Quill'); // the name at that moment
  });

  it('does not save the action when it cannot be logged', async () => {
    const { n, admin } = await setup();
    const record = jest
      .spyOn(e2e.app.get(ActivityService), 'record')
      .mockRejectedValue(new Error('log is down'));
    const res = await e2e.call(
      'post',
      '/drivers',
      admin.token,
      driver(`lost${n}`),
    );
    record.mockRestore();
    expect(res.status).toBe(500);
    const list = await e2e.call('get', '/drivers', admin.token);
    expect(list.meta.total).toBe(0);
  });

  it('records logins, but not failed ones', async () => {
    const { n, admin } = await setup();
    const passwordHash = await hashPassword('Right-pass-1');
    await e2e.prisma.client.user.update({
      where: { id: admin.id },
      data: { passwordHash },
    });
    const login = (password: string) =>
      e2e.call('post', '/auth/web/login', undefined, {
        email: e2e.email(`Owner${n}`).toLowerCase(),
        password,
      });
    await e2e.prisma.client.user.update({
      where: { id: admin.id },
      data: { email: e2e.email(`Owner${n}`).toLowerCase() },
    });
    expect((await login('Wrong-pass-1')).status).toBe(401);
    expect(await actions(admin.token)).toEqual([]);
    expect((await login('Right-pass-1')).status).toBe(200);
    expect(await actions(admin.token)).toEqual(['LOGGED_IN']);
  });

  it('records a sign-up by the new admin', async () => {
    const res = await e2e.call('post', '/auth/register', undefined, {
      firstName: 'Nina',
      lastName: 'New',
      email: e2e.email('nina'),
      password: 'Right-pass-1',
      companyName: `Nina Co ${e2e.run}`,
      companyAddress: '1 Main St',
    });
    expect(res.status).toBe(201);
    const [entry] = await read(boss.token, `search=Nina Co ${e2e.run}`);
    expect(entry).toMatchObject({
      action: 'COMPANY_ADDED',
      actor: { name: 'Nina New' },
      company: { name: `Nina Co ${e2e.run}` },
    });
  });

  it('records what super admins do, and hides their name from the company', async () => {
    const { n, companyId, admin } = await setup();
    const act = async (path: string, body: object) =>
      expect(
        (
          await e2e.call(
            'patch',
            `/companies/${companyId}${path}`,
            boss.token,
            body,
          )
        ).status,
      ).toBe(200);
    await act('', { address: '9 New St' });
    await act('/subscription', { action: 'EXTENDED', days: 1 });
    await act('/subscription', { action: 'PAUSED' });
    await act('/subscription', { action: 'RESUMED' });
    await act('/status', { status: 'SUSPENDED', reason: 'Secret reason' });
    await act('/status', { status: 'ACTIVE' });
    await act('/subscription', { action: 'CANCELLED' });

    const log = await read(admin.token);
    expect(log.map(({ action }) => action)).toEqual([
      'SUBSCRIPTION_CANCELLED',
      'COMPANY_REACTIVATED',
      'COMPANY_SUSPENDED',
      'SUBSCRIPTION_RESUMED',
      'SUBSCRIPTION_PAUSED',
      'SUBSCRIPTION_EXTENDED',
      'COMPANY_EDITED',
    ]);
    expect(log[5].detail).toBe('1 day added');
    expect(log.every(({ actor }) => actor.name === 'FleetNemt')).toBe(true);
    expect(JSON.stringify(log)).not.toMatch(/Bossman|Secret reason/);
    expect(await read(admin.token, 'search=Bossman')).toEqual([]);

    const seen = await read(boss.token, `search=Log ${n} ${e2e.run}`);
    expect(seen).toHaveLength(7);
    expect(seen[0].actor.name).toBe('Bossman Test');
  });

  it('records the packages a company picks and the drivers it deactivated to fit', async () => {
    const { n, companyId, admin } = await setup();
    const ids: string[] = [];
    for (const i of [1, 2, 3]) {
      const name = `fit${n}-${i}`;
      ids.push((await e2e.addUser(name, UserRole.DRIVER, companyId)).id);
    }
    await e2e.prisma.client.companyPackage.updateMany({
      where: { companyId },
      data: { endsAt: new Date(Date.now() - 1000) },
    });
    const small = await e2e.call('post', '/packages', boss.token, {
      name: `Small ${n} ${e2e.run}`,
      maxDrivers: 1,
      durationDays: 30,
      priceCents: 100,
    });
    const buy = () =>
      e2e.call('post', '/company-packages', admin.token, {
        packageId: small.data.id,
      });
    expect((await buy()).status).toBe(409);
    expect(await read(admin.token)).toEqual([]); // refused: nothing happened
    for (const id of ids.slice(1)) {
      await e2e.call('patch', `/drivers/${id}/status`, admin.token, {
        status: 'BLOCKED',
      });
    }
    expect((await buy()).status).toBe(201);

    const log = await read(admin.token);
    expect(log.map(({ action }) => action).sort()).toEqual([
      'DRIVER_DEACTIVATED',
      'DRIVER_DEACTIVATED',
      'SUBSCRIPTION_STARTED',
    ]);
    expect(
      log.find(({ action }) => action === 'SUBSCRIPTION_STARTED'),
    ).toMatchObject({
      targetName: `Small ${n} ${e2e.run}`,
      actor: { name: `Owner${n} Test` },
    });
  });

  it('records package changes for super admins only', async () => {
    const { admin } = await setup();
    const name = `Pack ${e2e.run}`;
    const { id } = (
      await e2e.call('post', '/packages', boss.token, {
        name,
        maxDrivers: 1,
        durationDays: 30,
        priceCents: 100,
      })
    ).data;
    await e2e.call('patch', `/packages/${id}`, boss.token, { maxDrivers: 2 });
    for (const status of ['INACTIVE', 'INACTIVE', 'ACTIVE']) {
      await e2e.call('patch', `/packages/${id}/status`, boss.token, { status });
    }
    expect(await actions(boss.token, `search=${name}`)).toEqual([
      'PACKAGE_TURNED_ON',
      'PACKAGE_TURNED_OFF',
      'PACKAGE_EDITED',
      'PACKAGE_ADDED',
    ]);
    expect(await actions(admin.token)).toEqual([]);
  });

  it('filters by type and time', async () => {
    const { n, admin } = await setup();
    await e2e.call('post', '/drivers', admin.token, driver(`f${n}`));
    await e2e.call('patch', '/companies/mine', admin.token, { address: 'X' });
    expect(await actions(admin.token, 'type=DRIVER')).toEqual(['DRIVER_ADDED']);
    expect(await actions(admin.token, 'type=LOGIN')).toEqual([]);

    const at = new Date((await read(admin.token))[0].createdAt);
    const iso = (ms: number) => new Date(at.getTime() + ms).toISOString();
    expect(await actions(admin.token, `from=${iso(0)}`)).toEqual([
      'COMPANY_EDITED',
    ]);
    expect(await actions(admin.token, `to=${iso(0)}`)).toEqual([
      'DRIVER_ADDED',
    ]);
    for (const bad of ['type=OTHER', 'from=yesterday', 'companyId=x']) {
      const res = await e2e.call('get', `/activity?${bad}`, admin.token);
      expect(res.status).toBe(400);
    }
  });

  it("shows a company only its own activity, and can't be changed", async () => {
    const mine = await setup();
    const theirs = await setup();
    await e2e.call('post', '/drivers', theirs.admin.token, driver('theirs'));
    expect(await read(mine.admin.token)).toEqual([]);
    expect(await read(mine.admin.token, 'search=Zed')).toEqual([]);

    const user = await e2e.addUser('Dan', UserRole.DRIVER, mine.companyId);
    expect((await e2e.call('get', '/activity', user.token)).status).toBe(403);
    expect((await e2e.call('get', '/activity')).status).toBe(401);
    expect((await e2e.call('post', '/activity', boss.token, {})).status).toBe(
      404,
    );
  });
});
