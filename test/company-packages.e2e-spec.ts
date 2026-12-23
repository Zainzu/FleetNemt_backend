/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   response bodies are untyped JSON */
import { UserRole, UserStatus } from './../src/generated/prisma/client';
import { createE2eApp } from './e2e-app';

describe('Package changes and driver limits (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({
      sendDriverWelcome: () => Promise.resolve(),
    });
  });

  afterAll(() => e2e.app.close());

  const addPackage = async (maxDrivers: number) =>
    (
      await e2e.prisma.client.package.create({
        data: {
          name: `Max ${maxDrivers} #${++count} ${e2e.run}`,
          maxDrivers,
          durationDays: 30,
          priceCents: 1000,
        },
      })
    ).id;

  /** A company on a package for `drivers` drivers, with every seat used. */
  const setup = async (drivers: number) => {
    const n = ++count;
    const companyId = await e2e.addCompany(`Company ${n}`);
    const { token } = await e2e.addUser(
      `admin${n}`,
      UserRole.COMPANY_ADMIN,
      companyId,
    );
    const buy = (packageId: string) =>
      e2e.call('post', '/company-packages', token, { packageId });
    const setStatus = (id: string, status: UserStatus) =>
      e2e.call('patch', `/drivers/${id}/status`, token, { status });
    const usage = async () =>
      (await e2e.call('get', '/company-packages/driver-usage', token)).data
        .activeDrivers as number;
    const expire = () =>
      e2e.prisma.client.companyPackage.updateMany({
        where: { companyId, isCurrent: true },
        data: { endsAt: new Date(Date.now() - 1000) },
      });

    expect((await buy(await addPackage(drivers))).status).toBe(201);
    const ids: string[] = [];
    for (let i = 0; i < drivers; i++) {
      const name = `driver${n}-${i}`;
      ids.push((await e2e.addUser(name, UserRole.DRIVER, companyId)).id);
    }
    return { n, companyId, token, ids, buy, setStatus, usage, expire };
  };

  it('refuses a smaller package until enough drivers are deactivated', async () => {
    const c = await setup(4);
    const small = await addPackage(2);

    const refused = await c.buy(small);
    expect(refused).toMatchObject({
      status: 409,
      errorCode: 'TOO_MANY_ACTIVE_DRIVERS',
      message:
        'You have 4 active drivers and this package allows 2. Deactivate 2 first.',
    });
    expect(await c.usage()).toBe(4); // nobody was blocked
    const current = await e2e.call('get', '/company-packages/current', c.token);
    expect(current.data.maxDrivers).toBe(4); // still on the old package

    await c.setStatus(c.ids[0], UserStatus.BLOCKED);
    expect((await c.buy(small)).status).toBe(409); // 3 active: still one too many
    await c.setStatus(c.ids[1], UserStatus.BLOCKED);
    const bought = await c.buy(small);
    expect(bought.status).toBe(201);
    expect(bought.data.deactivatedDrivers).toBe(0);

    // No third driver, by activating or by adding; swapping one for another is fine.
    expect((await c.setStatus(c.ids[0], UserStatus.ACTIVE)).status).toBe(409);
    const added = await e2e.call('post', '/drivers', c.token, {
      firstName: 'New',
      lastName: 'Driver',
      email: e2e.email(`extra${c.n}`),
    });
    expect(added.status).toBe(409);
    expect((await c.setStatus(c.ids[2], UserStatus.BLOCKED)).status).toBe(200);
    expect((await c.setStatus(c.ids[0], UserStatus.ACTIVE)).status).toBe(200);
    expect(await c.usage()).toBe(2);
  });

  it('after expiry, blocks just enough drivers of that company and logs them out', async () => {
    const c = await setup(5);
    const other = await setup(2);
    await e2e.prisma.client.session.createMany({
      data: c.ids.map((userId) => ({
        userId,
        clientType: 'MOBILE' as const,
        tokenHash: 'x',
        expiresAt: new Date(Date.now() + 60_000),
      })),
    });
    await c.expire();
    expect((await e2e.call('get', '/drivers', c.token)).status).toBe(403);
    expect(await c.usage()).toBe(5); // readable without an active package

    const bought = await c.buy(await addPackage(2));
    expect(bought.status).toBe(201);
    expect(bought.data.deactivatedDrivers).toBe(3);
    expect(await c.usage()).toBe(2);
    expect(await other.usage()).toBe(2);

    const drivers = await e2e.prisma.client.user.findMany({
      where: { id: { in: c.ids } },
      select: { status: true, sessions: { select: { revokedAt: true } } },
    });
    for (const { status, sessions } of drivers) {
      expect(!!sessions[0].revokedAt).toBe(status === UserStatus.BLOCKED);
    }

    // The admin sees the blocked drivers and can swap them in.
    const blocked = await e2e.call('get', '/drivers?status=BLOCKED', c.token);
    expect(blocked.meta.total).toBe(3);
  });

  it('after expiry, blocks nobody when everyone fits', async () => {
    const c = await setup(2);
    await c.expire();
    const bought = await c.buy(await addPackage(2));
    expect(bought.data.deactivatedDrivers).toBe(0);
    expect(await c.usage()).toBe(2);
  });

  it('never passes the limit when a driver is activated during the change', async () => {
    for (let round = 0; round < 5; round++) {
      const c = await setup(3);
      const small = await addPackage(2);
      await c.setStatus(c.ids[0], UserStatus.BLOCKED); // 2 active: the change fits
      const [bought, activated] = await Promise.all([
        c.buy(small),
        c.setStatus(c.ids[0], UserStatus.ACTIVE),
      ]);
      // Whichever comes first wins; the other is refused.
      expect([bought.status, activated.status].sort()).not.toEqual([200, 201]);
      expect(await c.usage()).toBe(activated.status === 200 ? 3 : 2);
      const { data } = await e2e.call(
        'get',
        '/company-packages/current',
        c.token,
      );
      expect(await c.usage()).toBeLessThanOrEqual(data.maxDrivers as number);
    }
  });

  it('shows driver usage only to company admins', async () => {
    const { token } = await e2e.addUser('boss', UserRole.SUPER_ADMIN);
    const path = '/company-packages/driver-usage';
    expect((await e2e.call('get', path, token)).status).toBe(403);
    expect((await e2e.call('get', path)).status).toBe(401);
  });
});
