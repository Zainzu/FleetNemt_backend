/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   response bodies are untyped JSON */
import { UserRole } from './../src/generated/prisma/client';
import { createE2eApp, Method } from './e2e-app';

describe('Drivers of a company (e2e)', () => {
  const sendDriverWelcome = jest.fn();
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({ sendDriverWelcome });
  });

  beforeEach(() => {
    sendDriverWelcome.mockReset().mockResolvedValue(undefined);
  });

  afterAll(() => e2e.app.close());

  /** A company with an admin, one driver and seats for two. */
  const setup = async () => {
    const n = ++count;
    const companyId = await e2e.addCompany(`Fleet ${n}`);
    await e2e.addSubscription(companyId, 2);
    const admin = await e2e.addUser(
      `admin${n}`,
      UserRole.COMPANY_ADMIN,
      companyId,
    );
    const driver = await e2e.addUser(`driver${n}`, UserRole.DRIVER, companyId);
    const call = (method: Method, path: string, body?: object) =>
      e2e.call(method, path, admin.token, body);
    const found = async (query: string) => {
      const list = await call('get', `/drivers?${query}`);
      return (list.data as { id: string }[]).map(({ id }) => id);
    };
    return { n, companyId, driver, call, found };
  };

  const newDriver = (name: string) => ({
    firstName: 'Zed',
    lastName: 'Quill',
    email: e2e.email(name),
    phone: '555 0777',
  });

  it('adds, shows and edits a driver, and emails them once', async () => {
    const { call } = await setup();
    const added = await call('post', '/drivers', newDriver('zed'));
    expect(added.status).toBe(201);
    expect(added.data.welcomeEmailSent).toBe(true);
    expect(added.data).not.toHaveProperty('passwordHash');
    expect(sendDriverWelcome).toHaveBeenCalledTimes(1);

    const path = `/drivers/${added.data.id}`;
    const edited = await call('patch', path, { firstName: 'Zoe' });
    expect(edited.status).toBe(200);
    expect((await call('get', path)).data).toMatchObject({
      firstName: 'Zoe',
      lastName: 'Quill',
      phone: '555 0777',
    });
    // The email is their login, so it can't be changed.
    const email = e2e.email('other');
    expect((await call('patch', path, { email })).status).toBe(400);
  });

  it('refuses a driver over the limit or with a taken email', async () => {
    const { n, call } = await setup();
    const taken = await call('post', '/drivers', {
      ...newDriver('unused'),
      email: e2e.email(`driver${n}`),
    });
    expect(taken.status).toBe(409);
    expect(taken.errorCode).not.toBe('DRIVER_LIMIT_REACHED');

    expect((await call('post', '/drivers', newDriver('last'))).status).toBe(
      201,
    );
    const over = await call('post', '/drivers', newDriver('over'));
    expect(over.status).toBe(409);
    expect(over.errorCode).toBe('DRIVER_LIMIT_REACHED');
  });

  it('finds drivers by name, email, phone and status', async () => {
    const { call, found, driver } = await setup();
    const { id } = (await call('post', '/drivers', newDriver('find'))).data;
    for (const search of ['zed', 'QUILL', 'find-', '0777']) {
      expect(await found(`search=${search}`)).toEqual([id]);
    }
    await call('patch', `/drivers/${id}/status`, { status: 'BLOCKED' });
    expect(await found('status=BLOCKED')).toEqual([id]);
    expect(await found('status=ACTIVE')).toEqual([driver.id]);
  });

  it("keeps a company away from another company's drivers and package", async () => {
    const mine = await setup();
    const theirs = await setup();
    const path = `/drivers/${theirs.driver.id}`;

    expect((await mine.call('get', path)).status).toBe(404);
    expect((await mine.call('patch', path, { firstName: 'X' })).status).toBe(
      404,
    );
    const block = { status: 'BLOCKED' };
    expect((await mine.call('patch', `${path}/status`, block)).status).toBe(
      404,
    );
    expect(await mine.found(`search=driver${theirs.n}-`)).toEqual([]);

    // Naming the other company in the request is refused, not ignored.
    const { companyId } = theirs;
    const sneaky = { ...newDriver('sneaky'), companyId };
    expect((await mine.call('post', '/drivers', sneaky)).status).toBe(400);
    expect(
      (await mine.call('get', `/drivers?companyId=${companyId}`)).status,
    ).toBe(400);

    const current = await mine.call('get', '/company-packages/current');
    expect(current.data.companyId).toBe(mine.companyId);
    const all = await mine.call('get', '/company-packages');
    expect(all.data).toHaveLength(1);

    expect((await theirs.call('get', path)).data).toMatchObject({
      firstName: `driver${theirs.n}`,
      status: 'ACTIVE',
    });
  });

  it('is only for company admins', async () => {
    const { driver } = await setup();
    const boss = await e2e.addUser('boss', UserRole.SUPER_ADMIN);
    expect((await e2e.call('get', '/drivers')).status).toBe(401);
    expect((await e2e.call('get', '/drivers', driver.token)).status).toBe(403);
    expect((await e2e.call('get', '/drivers', boss.token)).status).toBe(403);
  });
});
