/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument --
   response bodies are untyped JSON */
import { randomUUID } from 'node:crypto';
import { UserRole, UserStatus } from './../src/generated/prisma/client';
import { createE2eApp, Method } from './e2e-app';

describe('Companies (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let superAdmin: { id: string; token: string };
  let companyAdmin: { id: string; token: string; companyId: string };
  const sendCompanyInvitation = jest.fn<Promise<void>, string[]>();

  const call: typeof e2e.call = (...args) => e2e.call(...args);
  const addUser: typeof e2e.addUser = (...args) => e2e.addUser(...args);
  const addCompany: typeof e2e.addCompany = (name) => e2e.addCompany(name);
  const email = (name: string) => e2e.email(name);

  const newCompany = (admin: string) => ({
    name: `Invited ${e2e.run}`,
    address: '5 Oak Ave',
    adminFirstName: 'Ivy',
    adminLastName: 'Lee',
    adminEmail: email(admin),
  });

  /** The token at the end of the last emailed link. */
  const lastToken = () =>
    sendCompanyInvitation.mock.calls.at(-1)![3].split('#')[1];

  beforeAll(async () => {
    e2e = await createE2eApp({ sendCompanyInvitation });
    superAdmin = await addUser('super', UserRole.SUPER_ADMIN);
    const companyId = await addCompany('Acme');
    companyAdmin = {
      ...(await addUser('owner', UserRole.COMPANY_ADMIN, companyId)),
      companyId,
    };
  });

  beforeEach(() => {
    sendCompanyInvitation.mockReset().mockResolvedValue(undefined);
  });

  afterAll(() => e2e.app.close());

  it('lets only super admins use any company endpoint', async () => {
    const id = companyAdmin.companyId;
    const endpoints: [Method, string, object?][] = [
      ['get', '/companies'],
      ['post', '/companies', newCompany('nope')],
      ['get', `/companies/${id}`],
      ['patch', `/companies/${id}`, { name: 'Hacked' }],
      ['get', `/companies/${id}/packages`],
      ['get', `/companies/${id}/status-history`],
      ['post', `/companies/${id}/packages`, { packageId: id }],
      ['patch', `/companies/${id}/subscription`, { action: 'PAUSED' }],
      ['get', `/companies/${id}/subscription-history`],
      ['patch', `/companies/${id}/status`, { status: 'SUSPENDED' }],
      ['post', `/companies/${id}/invitation`],
    ];
    for (const [method, path, body] of endpoints) {
      expect((await call(method, path, undefined, body)).status).toBe(401);
      expect((await call(method, path, companyAdmin.token, body)).status).toBe(
        403,
      );
    }
  });

  it('counts only active, undeleted drivers of that company', async () => {
    const id = await addCompany('Seats');
    const other = await addCompany('Other');
    await addUser('d1', UserRole.DRIVER, id);
    await addUser('d2', UserRole.DRIVER, id);
    await addUser('d3', UserRole.DRIVER, id, UserStatus.BLOCKED);
    const deleted = await addUser('d4', UserRole.DRIVER, id);
    await e2e.prisma.client.user.delete({ where: { id: deleted.id } });
    await addUser('d5', UserRole.DRIVER, other);

    const detail = await call('get', `/companies/${id}`, superAdmin.token);
    expect(detail.data.activeDrivers).toBe(2);
    const list = await call(
      'get',
      `/companies?search=Seats ${e2e.run}`,
      superAdmin.token,
    );
    expect(list.data).toHaveLength(1);
    expect(list.data[0].activeDrivers).toBe(2);
    expect(list.data[0].address).toBe('1 Main St');
  });

  it('edits the name and address, and rejects bad input', async () => {
    const id = await addCompany('Edit');
    const patch = (body: object) =>
      call('patch', `/companies/${id}`, superAdmin.token, body);

    const saved = await patch({ name: '  Renamed  ' });
    expect(saved.status).toBe(200);
    expect(saved.data).toMatchObject({ name: 'Renamed', address: '1 Main St' });

    for (const body of [
      {},
      { name: '   ' },
      { name: null },
      { address: '' },
      { name: 'x'.repeat(101) },
      { status: 'SUSPENDED' },
    ]) {
      expect((await patch(body)).status).toBe(400);
    }
    const missing = await call(
      'patch',
      `/companies/${randomUUID()}`,
      superAdmin.token,
      { name: 'X' },
    );
    expect(missing.status).toBe(404);
  });

  it('lets a company admin edit only their own company', async () => {
    const id = await addCompany('Mine');
    const other = await addCompany('Not mine');
    const admin = await addUser('mine', UserRole.COMPANY_ADMIN, id);
    const driver = await addUser('minedriver', UserRole.DRIVER, id);
    await e2e.addSubscription(id); // so the driver is refused for the role
    const patch = (body: object, token?: string) =>
      call('patch', '/companies/mine', token, body);

    const saved = await patch({ name: ' New name ' }, admin.token);
    expect(saved.status).toBe(200);
    expect(saved.data).toMatchObject({ id, name: 'New name' });
    await patch({ address: '2 Side St' }, admin.token);
    expect(
      (await call('get', '/auth/me', admin.token)).data.company,
    ).toMatchObject({ name: 'New name', address: '2 Side St' });

    for (const body of [
      {},
      { name: ' ' },
      { address: null },
      { name: 'X', status: 'ACTIVE' },
      { name: 'X', id: other },
    ]) {
      expect((await patch(body, admin.token)).status).toBe(400);
    }
    expect((await patch({ name: 'X' })).status).toBe(401);
    expect((await patch({ name: 'X' }, driver.token)).status).toBe(403);
    expect((await patch({ name: 'X' }, superAdmin.token)).status).toBe(403);

    const untouched = await call(
      'get',
      `/companies/${other}`,
      superAdmin.token,
    );
    expect(untouched.data).toMatchObject({
      name: `Not mine ${e2e.run}`,
      address: '1 Main St',
    });
  });

  it('changes status, blocks the users and records the history', async () => {
    const { companyId: id, token } = companyAdmin;
    const change = (status: string, reason?: string) =>
      call('patch', `/companies/${id}/status`, superAdmin.token, {
        status,
        reason,
      });

    expect((await call('get', '/auth/me', token)).status).toBe(200);

    expect((await change('SUSPENDED', ' Late payment ')).status).toBe(200);
    expect(await call('get', '/auth/me', token)).toMatchObject({
      status: 401,
      message: 'Your company account is suspended',
    });

    expect((await change('DEACTIVATED', 'Closed down')).status).toBe(200);
    expect(await call('get', '/auth/me', token)).toMatchObject({
      status: 401,
      message: 'Your company account is deactivated',
    });

    expect((await change('SUSPENDED')).status).toBe(409); // must be reactivated first
    expect((await change('ACTIVE')).status).toBe(200);
    expect((await change('ACTIVE')).status).toBe(200); // no change, no history row
    expect((await call('get', '/auth/me', token)).status).toBe(200);
    expect((await change('CLOSED')).status).toBe(400);
    expect((await change('SUSPENDED', 'x'.repeat(501))).status).toBe(400);

    const history = await call(
      'get',
      `/companies/${id}/status-history`,
      superAdmin.token,
    );
    expect(history.meta.total).toBe(3);
    expect(
      (history.data as Record<string, string>[]).map((change) => [
        change.fromStatus,
        change.toStatus,
        change.reason,
      ]),
    ).toEqual([
      ['DEACTIVATED', 'ACTIVE', null],
      ['SUSPENDED', 'DEACTIVATED', 'Closed down'],
      ['ACTIVE', 'SUSPENDED', 'Late payment'],
    ]);
    expect(history.data[0].changedBy).toEqual({
      id: superAdmin.id,
      firstName: 'super',
      lastName: 'Test',
    });
  });

  it('creates a company whose admin sets a password from a one-time link', async () => {
    const created = await call(
      'post',
      '/companies',
      superAdmin.token,
      newCompany('invitee'),
    );
    expect(created.status).toBe(201);
    expect(created.data.invitationEmailSent).toBe(true);
    const id = created.data.id as string;
    const oldToken = lastToken();

    const pending = await call('get', `/companies/${id}`, superAdmin.token);
    expect(pending.data.admins[0].invitationPending).toBe(true);
    expect(pending.data.admins[0].verificationCodes).toBeUndefined();

    // A resend replaces the first link.
    const resent = await call(
      'post',
      `/companies/${id}/invitation`,
      superAdmin.token,
    );
    expect(resent.data.invitationEmailSent).toBe(true);
    const token = lastToken();
    const password = `pw-${randomUUID()}`;
    const accept = (body: object) =>
      call('post', '/auth/accept-invitation', undefined, body);

    expect((await accept({ token: oldToken, password })).status).toBe(400);
    expect((await accept({ token: `${token}x`, password })).status).toBe(400);
    expect((await accept({ token, password: 'short' })).status).toBe(400);

    const accepted = await accept({ token, password });
    expect(accepted.status).toBe(200);
    expect(accepted.data.user.companyId).toBe(id);
    expect(
      (await call('get', '/auth/me', accepted.data.accessToken)).status,
    ).toBe(200);
    expect((await accept({ token, password })).status).toBe(400); // used

    const login = await call('post', '/auth/web/login', undefined, {
      email: email('invitee'),
      password,
    });
    expect(login.status).toBe(200);

    const after = await call('get', `/companies/${id}`, superAdmin.token);
    expect(after.data.admins[0].invitationPending).toBe(false);
    const again = await call(
      'post',
      `/companies/${id}/invitation`,
      superAdmin.token,
    );
    expect(again.status).toBe(409);
  });

  it('rejects an expired link, and any link of a blocked company', async () => {
    const { data } = await call(
      'post',
      '/companies',
      superAdmin.token,
      newCompany('late'),
    );
    const body = { token: lastToken(), password: `pw-${randomUUID()}` };

    await call('patch', `/companies/${data.id}/status`, superAdmin.token, {
      status: 'SUSPENDED',
    });
    expect(
      (await call('post', '/auth/accept-invitation', undefined, body)).status,
    ).toBe(403);

    await call('patch', `/companies/${data.id}/status`, superAdmin.token, {
      status: 'ACTIVE',
    });
    await e2e.prisma.client.verificationCode.updateMany({
      where: { user: { companyId: data.id } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (await call('post', '/auth/accept-invitation', undefined, body)).status,
    ).toBe(400);
  });

  it('keeps the company when the invitation email fails, and rejects a taken email', async () => {
    sendCompanyInvitation.mockRejectedValue(new Error('SMTP down'));
    const created = await call(
      'post',
      '/companies',
      superAdmin.token,
      newCompany('nomail'),
    );
    expect(created.status).toBe(201);
    expect(created.data.invitationEmailSent).toBe(false);

    const before = await e2e.prisma.client.company.count();
    const taken = await call(
      'post',
      '/companies',
      superAdmin.token,
      newCompany('nomail'),
    );
    expect(taken.status).toBe(409);
    expect(await e2e.prisma.client.company.count()).toBe(before); // nothing half-created
  });

  it('rejects registering with a blank company name', async () => {
    const res = await call('post', '/auth/register', undefined, {
      firstName: 'A',
      lastName: 'B',
      email: email('blank'),
      password: 'long-enough',
      companyName: '   ',
      companyAddress: '1 St',
    });
    expect(res.status).toBe(400);
  });
});
