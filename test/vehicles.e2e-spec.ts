/* eslint-disable @typescript-eslint/no-unsafe-member-access --
   response bodies are untyped JSON */
import { UserRole } from './../src/generated/prisma/client';
import { createE2eApp, Method } from './e2e-app';

describe('Vehicles of a company (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({ sendDriverWelcome: () => Promise.resolve() });
  });

  afterAll(() => e2e.app.close());

  const van = (plateNumber: string) => ({
    plateNumber,
    make: 'Ford',
    model: 'Transit',
    year: 2024,
  });

  /** A company with an admin, two drivers and two vehicles. */
  const setup = async () => {
    const n = ++count;
    const companyId = await e2e.addCompany(`Vans ${n}`);
    const subscription = await e2e.addSubscription(companyId, 5);
    const admin = await e2e.addUser(
      `vadmin${n}`,
      UserRole.COMPANY_ADMIN,
      companyId,
    );
    const ann = await e2e.addUser(`Ann${n}`, UserRole.DRIVER, companyId);
    const bob = await e2e.addUser(`Bob${n}`, UserRole.DRIVER, companyId);
    const call = (method: Method, path: string, body?: object) =>
      e2e.call(method, path, admin.token, body);
    const add = async (plate: string) => {
      const res = await call('post', '/vehicles', van(plate));
      expect(res.status).toBe(201);
      return res.data.id as string;
    };
    const one = await add('ONE 1');
    const two = await add('TWO 2');
    const assign = (id: string, driverId: string | null, replace?: boolean) =>
      call('patch', `/vehicles/${id}/driver`, { driverId, replace });
    /** plate → first name of its driver, as the vehicle list shows it. */
    const drivers = async () => {
      const list = (await call('get', '/vehicles')).data as {
        plateNumber: string;
        driver: { firstName: string } | null;
      }[];
      return Object.fromEntries(
        list.map((v) => [v.plateNumber, v.driver?.firstName ?? null]),
      );
    };
    const found = async (query: string) =>
      (
        (await call('get', `/vehicles?${query}`)).data as {
          plateNumber: string;
        }[]
      ).map((v) => v.plateNumber);
    const history = (vehicleId: string) =>
      e2e.prisma.client.vehicleAssignment.findMany({
        where: { vehicleId },
        orderBy: { startedAt: 'asc' },
      });
    return {
      n,
      companyId,
      subscription,
      admin,
      ann,
      bob,
      one,
      two,
      call,
      assign,
      drivers,
      found,
      history,
    };
  };

  it('adds, edits and finds vehicles', async () => {
    const { n, call, one, found, assign, ann } = await setup();
    const edited = await call('patch', `/vehicles/${one}`, {
      ...van('  abc   123 '),
      make: ' Toyota ',
    });
    expect(edited.data).toMatchObject({
      plateNumber: 'ABC 123',
      make: 'Toyota',
      status: 'ACTIVE',
      driver: null,
    });
    await assign(one, ann.id);
    for (const search of ['abc', 'toyota', `ann${n}`]) {
      expect(await found(`search=${search}`)).toEqual(['ABC 123']);
    }
    expect(await found('search=transit')).toHaveLength(2);
    await call('patch', `/vehicles/${one}/status`, {
      status: 'IN_MAINTENANCE',
    });
    expect(await found('status=IN_MAINTENANCE')).toEqual(['ABC 123']);
    expect(await found('status=ACTIVE')).toEqual(['TWO 2']);
  });

  it('refuses a plate the company already has, however it is written', async () => {
    const { call, two } = await setup();
    for (const plate of ['ONE 1', 'one1', 'One-1']) {
      expect((await call('post', '/vehicles', van(plate))).status).toBe(409);
    }
    const taken = await call('patch', `/vehicles/${two}`, van('one-1'));
    expect(taken.status).toBe(409);
    // Its own plate is fine; so is the same plate at another company (every setup uses ONE 1).
    const same = await call('patch', `/vehicles/${two}`, van('TWO-2'));
    expect(same.status).toBe(200);
  });

  it('refuses invalid details', async () => {
    const { call } = await setup();
    const next = new Date().getFullYear() + 1;
    const bad = [
      { plateNumber: ' - ' },
      { plateNumber: 'X'.repeat(21) },
      { make: ' ' },
      { model: null },
      { year: 1949 },
      { year: next + 1 },
      { year: '2024' },
      { status: 'INACTIVE' },
    ];
    for (const part of bad) {
      const res = await call('post', '/vehicles', { ...van('NEW'), ...part });
      expect([part, res.status]).toEqual([part, 400]);
    }
    const ok = await call('post', '/vehicles', { ...van('NEW'), year: next });
    expect(ok.status).toBe(201);
  });

  it('gives a vehicle one driver and a driver one vehicle, moving them only when told to', async () => {
    const t = await setup();
    const [ann, bob] = [`Ann${t.n}`, `Bob${t.n}`];
    expect((await t.assign(t.one, t.ann.id)).data.driver.firstName).toBe(ann);
    expect((await t.assign(t.two, t.bob.id)).status).toBe(200);
    const shown = await t.call('get', `/drivers/${t.ann.id}`);
    expect(shown.data.vehicle).toMatchObject({ plateNumber: 'ONE 1' });

    const refused = await t.assign(t.one, t.bob.id);
    expect(refused.status).toBe(409);
    expect(refused.errorCode).toBe('ALREADY_ASSIGNED');
    expect(refused.message).toBe(
      `ONE 1 is assigned to ${ann} Test. ${bob} Test is assigned to TWO 2.`,
    );
    expect(await t.drivers()).toEqual({ 'ONE 1': ann, 'TWO 2': bob });

    expect((await t.assign(t.one, t.bob.id, true)).status).toBe(200);
    expect(await t.drivers()).toEqual({ 'ONE 1': bob, 'TWO 2': null });

    // Again changes nothing; null takes the driver off. The past stays on record.
    await t.assign(t.one, t.bob.id);
    await t.assign(t.one, null);
    expect(await t.drivers()).toEqual({ 'ONE 1': null, 'TWO 2': null });
    const past = await t.history(t.one);
    expect(past.map(({ driverId }) => driverId)).toEqual([t.ann.id, t.bob.id]);
    expect(past.every(({ endedAt }) => endedAt)).toBe(true);
    expect(
      (await t.call('patch', `/vehicles/${t.one}/driver`, {})).status,
    ).toBe(400);
  });

  it('keeps one driver per vehicle when several are assigned at once', async () => {
    const t = await setup();
    const results = await Promise.all([
      t.assign(t.one, t.ann.id, true),
      t.assign(t.one, t.bob.id, true),
      t.assign(t.two, t.ann.id, true),
      t.assign(t.two, t.bob.id, true),
      t.call('patch', `/drivers/${t.ann.id}`, { phone: '1' }),
      t.call('patch', `/drivers/${t.ann.id}/status`, { status: 'BLOCKED' }),
    ]);
    // 409: Ann may be deactivated before her turn. Never a crash.
    for (const { status } of results) expect([200, 409]).toContain(status);
    const names = Object.values(await t.drivers()).filter(Boolean);
    // Whatever the order: deactivated Ann has none, and Bob at most one.
    expect([[], [`Bob${t.n}`]]).toContainEqual(names);
  });

  it('only assigns active drivers to active vehicles', async () => {
    const t = await setup();
    const status = (path: string, value: string) =>
      t.call('patch', `${path}/status`, { status: value });
    for (const value of ['IN_MAINTENANCE', 'INACTIVE']) {
      await status(`/vehicles/${t.one}`, value);
      expect((await t.assign(t.one, t.ann.id)).status).toBe(409);
    }
    await status(`/drivers/${t.bob.id}`, 'BLOCKED');
    expect((await t.assign(t.two, t.bob.id)).status).toBe(409);
    expect((await t.assign(t.two, t.admin.id)).status).toBe(404); // not a driver
  });

  it('frees the vehicle when it or its driver is deactivated, not for maintenance', async () => {
    const t = await setup();
    await t.assign(t.one, t.ann.id);
    await t.assign(t.two, t.bob.id);
    const vehicle = (id: string, status: string) =>
      t.call('patch', `/vehicles/${id}/status`, { status });

    const repair = await vehicle(t.one, 'IN_MAINTENANCE');
    expect(repair.data.driver.firstName).toBe(`Ann${t.n}`);
    expect((await vehicle(t.one, 'INACTIVE')).data.driver).toBeNull();
    expect((await vehicle(t.one, 'ACTIVE')).data.driver).toBeNull();

    const blocked = await t.call('patch', `/drivers/${t.bob.id}/status`, {
      status: 'BLOCKED',
    });
    expect(blocked.data.vehicle).toBeNull();
    expect(await t.drivers()).toEqual({ 'ONE 1': null, 'TWO 2': null });
  });

  it('frees the vehicle of a driver deactivated to fit a smaller package', async () => {
    const t = await setup();
    await t.assign(t.one, t.ann.id);
    await t.assign(t.two, t.bob.id);
    await e2e.prisma.client.companyPackage.updateMany({
      where: { companyId: t.companyId },
      data: { endsAt: new Date(Date.now() - 1000) },
    });
    const { id: packageId } = await e2e.prisma.client.package.create({
      data: {
        name: `Tiny ${t.n} ${e2e.run}`,
        maxDrivers: 1,
        durationDays: 30,
        priceCents: 1,
      },
    });
    expect((await t.call('get', '/vehicles')).errorCode).toBe(
      'NO_ACTIVE_PACKAGE',
    );
    const buy = () => t.call('post', '/company-packages', { packageId });
    expect((await buy()).status).toBe(409);
    await t.call('patch', `/drivers/${t.bob.id}/status`, { status: 'BLOCKED' });
    expect((await buy()).status).toBe(201);
    expect(await t.drivers()).toEqual({
      'ONE 1': expect.stringContaining('Ann') as string,
      'TWO 2': null,
    });
  });

  it('records vehicle changes in the activity log', async () => {
    const t = await setup();
    await t.call('patch', `/vehicles/${t.one}`, van('ONE 1'));
    await t.assign(t.one, t.ann.id);
    await t.assign(t.one, t.ann.id); // no change, no entry
    await t.assign(t.one, null);
    await t.assign(t.one, t.bob.id);
    for (const status of ['IN_MAINTENANCE', 'INACTIVE', 'INACTIVE', 'ACTIVE']) {
      await t.call('patch', `/vehicles/${t.one}/status`, { status });
    }
    const log = (await t.call('get', '/activity?type=VEHICLE&limit=100'))
      .data as { action: string; targetName: string; detail: string | null }[];
    expect(
      log
        .filter(({ targetName }) => targetName === 'ONE 1')
        .map(({ action, detail }) => [action, detail]),
    ).toEqual([
      ['VEHICLE_ACTIVATED', null],
      ['VEHICLE_DEACTIVATED', `Bob${t.n} Test unassigned`],
      ['VEHICLE_IN_MAINTENANCE', null],
      ['VEHICLE_ASSIGNED', `To Bob${t.n} Test`],
      ['VEHICLE_UNASSIGNED', `From Ann${t.n} Test`],
      ['VEHICLE_ASSIGNED', `To Ann${t.n} Test`],
      ['VEHICLE_EDITED', null],
      ['VEHICLE_ADDED', null],
    ]);
  });

  it('counts vehicles per status: a company its own, a super admin all', async () => {
    const mine = await setup();
    await mine.call('patch', `/vehicles/${mine.one}/status`, {
      status: 'INACTIVE',
    });
    const own = await mine.call('get', '/vehicles/counts');
    expect(own.data).toEqual({ ACTIVE: 1, IN_MAINTENANCE: 0, INACTIVE: 1 });

    const boss = await e2e.addUser('vboss', UserRole.SUPER_ADMIN);
    const all = await e2e.call('get', '/vehicles/counts', boss.token);
    const rows = await e2e.prisma.client.vehicle.count();
    const { ACTIVE, IN_MAINTENANCE, INACTIVE } = all.data as Record<
      string,
      number
    >;
    expect(ACTIVE + IN_MAINTENANCE + INACTIVE).toBe(rows);
    expect(rows).toBeGreaterThan(2);
  });

  it("keeps a company away from another company's vehicles and drivers", async () => {
    const mine = await setup();
    const theirs = await setup();
    const path = `/vehicles/${theirs.one}`;
    const tries = [
      mine.call('patch', path, van('HACK')),
      mine.call('patch', `${path}/status`, { status: 'INACTIVE' }),
      mine.assign(theirs.one, mine.ann.id, true),
      mine.assign(theirs.one, null),
      mine.assign(mine.one, theirs.ann.id, true),
    ];
    for (const res of await Promise.all(tries)) expect(res.status).toBe(404);
    expect(await mine.found(`search=Ann${theirs.n}`)).toEqual([]);
    const { companyId } = theirs;
    const sneaky = { ...van('SNEAKY'), companyId };
    expect((await mine.call('post', '/vehicles', sneaky)).status).toBe(400);
    expect(await theirs.drivers()).toEqual({ 'ONE 1': null, 'TWO 2': null });
  });

  it('is only for company admins', async () => {
    const { ann } = await setup();
    const boss = await e2e.addUser('vboss2', UserRole.SUPER_ADMIN);
    expect((await e2e.call('get', '/vehicles')).status).toBe(401);
    for (const token of [ann.token, boss.token]) {
      expect((await e2e.call('get', '/vehicles', token)).status).toBe(403);
      const add = await e2e.call('post', '/vehicles', token, van('NO'));
      expect(add.status).toBe(403);
    }
    const counts = await e2e.call('get', '/vehicles/counts', ann.token);
    expect(counts.status).toBe(403);
  });
});
