/* eslint-disable @typescript-eslint/no-unsafe-member-access --
   response bodies are untyped JSON */
import { hashPassword } from './../src/auth/utils/password.util';
import { UserRole, UserStatus } from './../src/generated/prisma/client';
import { createE2eApp } from './e2e-app';

const OLD = 'Old-password-1';
const NEW = 'New-password-2';

describe('Accounts (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;
  const sendPasswordReset = jest.fn<Promise<void>, string[]>();
  const sendCompanyInvitation = jest.fn<Promise<void>, string[]>();

  beforeAll(async () => {
    e2e = await createE2eApp({ sendPasswordReset, sendCompanyInvitation });
  });
  beforeEach(() => {
    sendPasswordReset.mockReset().mockResolvedValue();
    sendCompanyInvitation.mockReset().mockResolvedValue();
  });
  afterAll(() => e2e.app.close());

  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

  /** A user of a new company who can log in with OLD. */
  const setup = async (role: UserRole = UserRole.COMPANY_ADMIN) => {
    const name = `acc${++count}`;
    const companyId =
      role === UserRole.SUPER_ADMIN
        ? undefined
        : await e2e.addCompany(`Accounts ${name}`);
    if (role === UserRole.DRIVER) await e2e.addSubscription(companyId!);
    const { id, token } = await e2e.addUser(name, role, companyId);
    await e2e.prisma.client.user.update({
      where: { id },
      data: { passwordHash: await hashPassword(OLD) },
    });
    if (role === UserRole.SUPER_ADMIN) await e2e.setUpMfa(id);
    return { id, token, companyId: companyId!, email: e2e.email(name), role };
  };
  const PORTAL = {
    SUPER_ADMIN: 'admin',
    COMPANY_ADMIN: 'web',
    DRIVER: 'mobile',
  };
  const loginAt = (portal: string, email: string, password: string) =>
    e2e.call('post', `/auth/${portal}/login`, undefined, { email, password });
  /** Both steps for a super admin. */
  const login = async (
    user: { id?: string; email: string; role: UserRole },
    password: string,
  ) => {
    const first = await loginAt(PORTAL[user.role], user.email, password);
    if (user.role !== UserRole.SUPER_ADMIN || first.status !== 200)
      return first;
    return e2e.call('post', '/auth/admin/login/verify', undefined, {
      mfaToken: (first.data as { mfaToken: string }).mfaToken,
      code: await e2e.mfaCode(user.id!),
    });
  };
  const loginToken = async (user: { email: string; role: UserRole }) =>
    (await login(user, OLD)).data.accessToken as string;
  const forgot = (email: string) =>
    e2e.call('post', '/auth/forgot-password', undefined, { email });
  const reset = (token: string, password = NEW) =>
    e2e.call('post', '/auth/reset-password', undefined, { token, password });
  /** Requests a link and returns the token emailed for it (sent in the background). */
  const requestToken = async (email: string) => {
    const before = sendPasswordReset.mock.calls.length;
    expect((await forgot(email)).status).toBe(200);
    for (let i = 0; i < 100 && sendPasswordReset.mock.calls.length === before;)
      await pause(++i && 20);
    const [to, , link] = sendPasswordReset.mock.calls[before];
    expect(to).toBe(email);
    expect(link).toContain('/reset-password#');
    return link.split('#')[1];
  };
  const endCooldown = (userId: string) =>
    e2e.prisma.client.verificationCode.updateMany({
      where: { userId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
  const status = async (path: string, token: string) =>
    (await e2e.call('get', path, token)).status;

  it.each([UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DRIVER])(
    'resets the password of a %s and signs them out everywhere',
    async (role) => {
      const user = await setup(role);
      const session = await loginToken(user);
      expect(await status('/auth/me', session)).toBe(200);

      const token = await requestToken(user.email);
      const done = await reset(token);
      expect(done).toMatchObject({ status: 200, data: { role } });

      expect(await status('/auth/me', session)).toBe(401); // at once
      expect((await login(user, OLD)).status).toBe(401);
      expect((await login(user, NEW)).status).toBe(200);
      expect((await reset(token, 'Third-password-3')).status).toBe(400); // one use
    },
  );

  it('gives the same reply for an unknown email and sends nothing', async () => {
    const user = await setup();
    const known = await forgot(user.email);
    const unknown = await forgot(e2e.email('nobody'));
    expect(unknown).toEqual(known);
    await pause(300);
    expect(sendPasswordReset).toHaveBeenCalledTimes(1);
  });

  it('refuses expired, replaced and tampered links; limits how often one is sent', async () => {
    const user = await setup();
    const first = await requestToken(user.email);
    await forgot(user.email); // within the cooldown: no second email
    await pause(300);
    expect(sendPasswordReset).toHaveBeenCalledTimes(1);

    await endCooldown(user.id);
    const second = await requestToken(user.email);
    expect((await reset(first)).status).toBe(400); // replaced
    expect((await reset(`${second}x`)).status).toBe(400);
    expect((await reset('nonsense')).status).toBe(400);
    expect((await reset(second, 'short')).status).toBe(400);

    await e2e.prisma.client.verificationCode.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await reset(second)).status).toBe(400); // expired
    expect((await login(user, OLD)).status).toBe(200); // password never changed
  });

  it('lets only one of two simultaneous resets win', async () => {
    const user = await setup();
    const token = await requestToken(user.email);
    const results = await Promise.all([reset(token), reset(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('keeps invitation and reset links apart, and a reset uses up the invitation', async () => {
    const boss = await setup(UserRole.SUPER_ADMIN);
    const email = e2e.email('invited');
    await e2e.call('post', '/companies', boss.token, {
      name: `Invited ${e2e.run}`,
      address: '1 St',
      adminFirstName: 'In',
      adminLastName: 'Vited',
      adminEmail: email,
    });
    const invitation = sendCompanyInvitation.mock.calls[0][3].split('#')[1];
    const accept = () =>
      e2e.call('post', '/auth/accept-invitation', undefined, {
        token: invitation,
        password: 'Other-password-4',
      });
    expect((await reset(invitation)).status).toBe(400);

    expect((await reset(await requestToken(email))).status).toBe(200);
    expect((await accept()).status).toBe(400);
    const user = { email, role: UserRole.COMPANY_ADMIN };
    expect((await login(user, NEW)).status).toBe(200); // email counts as verified
  });

  it('changes the password and signs out only the other devices', async () => {
    const user = await setup();
    const [here, there] = [await loginToken(user), await loginToken(user)];
    const link = await requestToken(user.email);
    const change = (currentPassword: string, newPassword: string) =>
      e2e.call('post', '/auth/change-password', here, {
        currentPassword,
        newPassword,
      });

    expect((await change('Wrong-password', NEW)).status).toBe(400);
    expect((await change(OLD, OLD)).status).toBe(400);
    expect((await change(OLD, 'short')).status).toBe(400);
    expect(await status('/auth/me', there)).toBe(200); // failures change nothing

    expect((await change(OLD, NEW)).status).toBe(200);
    expect(await status('/auth/me', here)).toBe(200);
    expect(await status('/auth/me', there)).toBe(401);
    expect((await reset(link)).status).toBe(400); // sent before the change
    expect((await login(user, OLD)).status).toBe(401);
    expect((await login(user, NEW)).status).toBe(200);
  });

  it('lets a driver change their password, but not their profile', async () => {
    const driver = await setup(UserRole.DRIVER);
    const token = await loginToken(driver);
    const body = { currentPassword: OLD, newPassword: NEW };
    const changed = await e2e.call(
      'post',
      '/auth/change-password',
      token,
      body,
    );
    expect(changed.status).toBe(200);
    const edit = await e2e.call('patch', '/auth/me', token, { firstName: 'X' });
    expect(edit.status).toBe(403);
  });

  it.each([UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN, UserRole.DRIVER])(
    'lets a %s in only through their own login page',
    async (role) => {
      const user = await setup(role);
      for (const portal of Object.values(PORTAL)) {
        const res = await loginAt(portal, user.email, OLD);
        if (portal === PORTAL[role]) expect(res.status).toBe(200);
        // The same answer as a wrong password, so it doesn't reveal the account.
        else
          expect(res).toMatchObject({
            status: 401,
            message: 'Invalid email or password',
          });
      }
    },
  );

  it('ends the access token on logout, and still accepts tokens without a session id', async () => {
    const driver = await setup(UserRole.DRIVER);
    const tokens = (await login(driver, OLD)).data as {
      accessToken: string;
      refreshToken: string;
    };
    await e2e.call('post', '/auth/logout', undefined, {
      refreshToken: tokens.refreshToken,
    });
    expect(await status('/auth/me', tokens.accessToken)).toBe(401);
    expect(await status('/auth/me', driver.token)).toBe(200);
  });

  it('edits only the own name and phone', async () => {
    const user = await setup();
    const edit = (body: object) =>
      e2e.call('patch', '/auth/me', user.token, body);
    const saved = await edit({ firstName: ' Sara ', phone: '555' });
    expect(saved.data).toMatchObject({
      firstName: 'Sara',
      lastName: 'Test',
      phone: '555',
      currentPackage: null,
    });
    expect((await edit({ phone: '' })).data.phone).toBeNull();
    expect((await edit({ firstName: '  ' })).status).toBe(400);
    expect((await edit({ lastName: null })).status).toBe(400);
    expect((await edit({ email: 'new@example.com' })).status).toBe(400);
    expect((await edit({ role: 'SUPER_ADMIN' })).status).toBe(400);
  });

  it('blocks every driver with the company and gives active ones access back', async () => {
    const boss = await setup(UserRole.SUPER_ADMIN);
    const driver = await setup(UserRole.DRIVER);
    const inactive = await e2e.addUser(
      `off${count}`,
      UserRole.DRIVER,
      driver.companyId,
      UserStatus.BLOCKED,
    );
    const session = await loginToken(driver);
    const setCompany = (companyStatus: string) =>
      e2e.call('patch', `/companies/${driver.companyId}/status`, boss.token, {
        status: companyStatus,
      });

    for (const blocked of ['SUSPENDED', 'DEACTIVATED']) {
      await setCompany(blocked);
      expect(await status('/auth/me', session)).toBe(401);
      expect((await login(driver, OLD)).status).toBe(403);
      await setCompany('ACTIVE');
      expect(await status('/auth/me', session)).toBe(200);
      expect((await login(driver, OLD)).status).toBe(200);
      expect(await status('/auth/me', inactive.token)).toBe(401); // still off
    }

    // A reset doesn't get around the block.
    await setCompany('SUSPENDED');
    await reset(await requestToken(driver.email));
    expect((await login(driver, NEW)).status).toBe(403);
  });

  it('lists users with search, role and access filters, for Super Admins only', async () => {
    const boss = await setup(UserRole.SUPER_ADMIN);
    const admin = await setup();
    const tag = `Accounts acc${count} ${e2e.run}`; // the company name
    const plan = await e2e.addSubscription(admin.companyId);
    const add = (name: string, userStatus?: UserStatus) =>
      e2e.addUser(
        `${name}${count}`,
        UserRole.DRIVER,
        admin.companyId,
        userStatus,
      );
    const on = await add('on');
    const off = await add('off-', UserStatus.BLOCKED);
    const pending = await add('pending');
    await e2e.prisma.client.user.update({
      where: { id: pending.id },
      data: { emailVerifiedAt: null },
    });
    const list = async (query = '') => {
      const res = await e2e.call(
        'get',
        `/users?search=${encodeURIComponent(tag)}${query}`,
        boss.token,
      );
      expect(JSON.stringify(res.data)).not.toContain('passwordHash');
      return (res.data as { id: string }[]).map((u) => u.id).sort();
    };
    const all = [admin.id, on.id, off.id, pending.id];

    expect(await list()).toEqual([...all].sort());
    expect(await list('&role=COMPANY_ADMIN')).toEqual([admin.id]);
    expect(await list('&access=ACTIVE')).toEqual([admin.id, on.id].sort());
    expect(await list('&access=DEACTIVATED')).toEqual([off.id]);
    expect(await list('&access=PENDING')).toEqual([pending.id]);
    expect(await list('&access=COMPANY_BLOCKED')).toEqual([]);
    expect(await list('&access=NO_SUBSCRIPTION')).toEqual([]);

    // Without a running subscription the active driver is locked out, the admin isn't.
    await e2e.prisma.client.companyPackage.update({
      where: { id: plan.id },
      data: { pausedAt: new Date() },
    });
    expect(await list('&access=NO_SUBSCRIPTION')).toEqual([on.id]);
    expect(await list('&access=ACTIVE')).toEqual([admin.id]);

    await e2e.call(
      'patch',
      `/companies/${admin.companyId}/status`,
      boss.token,
      {
        status: 'SUSPENDED',
      },
    );
    expect(await list('&access=COMPANY_BLOCKED')).toEqual([...all].sort());
    expect(await list('&access=ACTIVE')).toEqual([]);

    const self = await e2e.call(
      'get',
      `/users?search=${boss.email}`,
      boss.token,
    );
    expect(self.data).toMatchObject([{ access: 'ACTIVE', company: null }]);
    expect(await status('/users?role=NOPE', boss.token)).toBe(400);
    const other = await setup();
    expect(await status('/users', other.token)).toBe(403);
    expect((await e2e.call('get', '/users')).status).toBe(401);
  });
});
