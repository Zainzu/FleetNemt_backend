/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   response bodies are untyped JSON */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { UserRole } from './../src/generated/prisma/client';
import { CHECKPOINT_KEYS } from './../src/inspections/checklist';
import { createE2eApp } from './e2e-app';

const JPEG = Buffer.from('ffd8ffe000104a46494600', 'hex');
const ANGLES = ['FRONT', 'LEFT', 'RIGHT', 'REAR'];
const HOUR = 3_600_000;

describe('Driver app (e2e)', () => {
  const sendVerificationCode = jest.fn();
  const sendPasswordResetCode = jest.fn();
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;

  beforeAll(async () => {
    e2e = await createE2eApp({
      sendVerificationCode,
      sendPasswordResetCode,
    });
  });

  beforeEach(() => {
    sendVerificationCode.mockReset().mockResolvedValue(undefined);
    sendPasswordResetCode.mockReset().mockResolvedValue(undefined);
  });

  afterAll(() => e2e.app.close());

  type Driver = { id: string; token: string };

  const upload = async (
    method: 'post' | 'put',
    path: string,
    { token }: Driver,
    photo = JPEG,
  ): Promise<{ status: number; data: { photoId: string } }> => {
    const res = await request(e2e.app.getHttpServer())
      [method](`/api${path}`)
      .set('Authorization', `Bearer ${token}`)
      .attach('photo', photo, 'photo.jpg');
    return {
      status: res.status,
      data: (res.body as { data: { photoId: string } }).data,
    };
  };

  /** A company on a running package, with a driver who has a vehicle. */
  const setup = async () => {
    const n = ++count;
    const companyId = await e2e.addCompany(`App ${n}`);
    await e2e.addSubscription(companyId);
    const driver = await e2e.addUser(`app${n}`, UserRole.DRIVER, companyId);
    const { id: vehicleId } = await e2e.prisma.client.vehicle.create({
      data: {
        companyId,
        plateNumber: `APP ${n}`,
        make: 'Ford',
        model: 'Transit',
        year: 2024,
        assignments: { create: { driverId: driver.id } },
      },
    });
    const name = `app${n} Test`;
    return { n, companyId, driver, vehicleId, name };
  };

  /** Uploads the four sides and returns a complete inspection, everything Good. */
  const newInspection = async (
    driver: Driver,
    vehicleId: string,
    by: string,
  ) => {
    const photos = ANGLES.map((angle) => ({ id: randomUUID(), angle }));
    for (const { id } of photos) {
      const path = `/driver/inspections/photos/${id}`;
      expect((await upload('put', path, driver)).status).toBe(200);
    }
    return {
      id: randomUUID(),
      vehicleId,
      checks: CHECKPOINT_KEYS.map((checkpoint) => ({
        checkpoint,
        condition: 'GOOD',
      })) as { checkpoint: string; condition: string; note?: string }[],
      photos: photos as { id: string; angle?: string; checkpoint?: string }[],
      signedName: by,
      signedAt: new Date().toISOString(),
      confirmed: true,
    };
  };

  const submit = (driver: Driver, body: object) =>
    e2e.call('post', '/driver/inspections', driver.token, body);

  describe('email verification', () => {
    const unverified = async (role: UserRole) => {
      const { n, companyId } = await setup();
      const name = `unverified${n}`;
      const { id } = await e2e.addUser(name, role, companyId);
      await e2e.prisma.client.user.update({
        where: { id },
        data: { emailVerifiedAt: null },
      });
      const email = e2e.email(name);
      await e2e.call('post', '/auth/resend-verification', undefined, { email });
      const code = (sendVerificationCode.mock.calls as string[][])[0][1];
      return { email, code };
    };

    it('logs a driver in on the phone, with the refresh token in the body', async () => {
      const body = await unverified(UserRole.DRIVER);
      const path = '/auth/mobile/verify-email';
      const wrong = { ...body, code: body.code === '111111' ? '2' : '111111' };
      expect((await e2e.call('post', path, undefined, wrong)).status).toBe(400);

      const verified = await e2e.call('post', path, undefined, body);
      expect(verified.status).toBe(200);
      expect(verified.data.user.email).toBe(body.email);
      const { refreshToken, accessToken } = verified.data as Record<
        string,
        string
      >;
      expect((await e2e.call('get', '/auth/me', accessToken)).status).toBe(200);
      const refreshed = await e2e.call('post', '/auth/refresh', undefined, {
        refreshToken,
      });
      expect(refreshed.data.refreshToken).toEqual(expect.any(String));
    });

    it('keeps drivers and company admins to their own login', async () => {
      const driver = await unverified(UserRole.DRIVER);
      expect(
        (await e2e.call('post', '/auth/verify-email', undefined, driver))
          .status,
      ).toBe(400);
      sendVerificationCode.mockClear();
      const admin = await unverified(UserRole.COMPANY_ADMIN);
      const path = '/auth/mobile/verify-email';
      expect((await e2e.call('post', path, undefined, admin)).status).toBe(400);
    });
  });

  describe('forgotten password', () => {
    const path = (step: string) => `/auth/mobile/${step}`;
    const post = (url: string, body: object) =>
      e2e.call('post', url, undefined, body);
    const wrongCode = (code: string) =>
      code === '111111' ? '222222' : '111111';

    /** The code is emailed in the background, so the reply can't give the account away. */
    const requestCode = async () => {
      const { n, driver } = await setup();
      const email = e2e.email(`app${n}`);
      const before = sendPasswordResetCode.mock.calls.length;
      expect((await post(path('forgot-password'), { email })).status).toBe(200);
      for (let i = 0; i < 100; i++) {
        if (sendPasswordResetCode.mock.calls.length > before) break;
        await new Promise((done) => setTimeout(done, 20));
      }
      const [, , code] = sendPasswordResetCode.mock.calls[before] as string[];
      return { driver, email, code };
    };

    it('swaps the emailed code for a token that sets a new password', async () => {
      const { driver, email, code } = await requestCode();
      const verify = path('verify-reset-code');
      const wrong = { email, code: wrongCode(code) };
      expect((await post(verify, wrong)).status).toBe(400);

      const { status, data } = await post(verify, { email, code });
      expect(status).toBe(200);
      expect((await post(verify, { email, code })).status).toBe(400); // works once

      const password = 'New-password-1';
      const token = data.token as string;
      const done = await post('/auth/reset-password', { token, password });
      expect(done.status).toBe(200);
      expect((await e2e.call('get', '/auth/me', driver.token)).status).toBe(
        401,
      );
      expect((await post(path('login'), { email, password })).status).toBe(200);
    });

    it('stops guessing after five tries, also when sent at once', async () => {
      const { email, code } = await requestCode();
      const verify = path('verify-reset-code');
      const guess = { email, code: wrongCode(code) };
      await Promise.all(Array.from({ length: 8 }, () => post(verify, guess)));
      expect((await post(verify, { email, code })).status).toBe(400);
    });

    it('says nothing about accounts that are not drivers', async () => {
      const { n, companyId } = await setup();
      await e2e.addUser(`resetadmin${n}`, UserRole.COMPANY_ADMIN, companyId);
      for (const name of [`resetadmin${n}`, 'nobody']) {
        const email = e2e.email(name);
        const asked = await post(path('forgot-password'), { email });
        expect(asked.status).toBe(200);
        const code = '123456';
        const checked = await post(path('verify-reset-code'), { email, code });
        expect(checked.status).toBe(400);
      }
      expect(sendPasswordResetCode).not.toHaveBeenCalled();
    });
  });

  describe('profile', () => {
    const path = '/driver/profile';

    it('starts empty, saves a section at a time and shows the vehicle', async () => {
      const { n, driver, vehicleId } = await setup();
      const { token } = driver;
      expect((await e2e.call('get', path, token)).data).toMatchObject({
        phone: null,
        licenceNumber: null,
        photoId: null,
        vehicle: { id: vehicleId, plateNumber: `APP ${n}`, status: 'ACTIVE' },
      });

      const licence = { licenceNumber: 'D-1', licenceExpiresOn: '2029-08-31' };
      expect((await e2e.call('patch', path, token, licence)).status).toBe(200);
      const contact = {
        phone: '+1 555 123 4567',
        emergencyName: 'Sara',
        emergencyPhone: '555 0101',
      };
      const saved = await e2e.call('patch', path, token, contact);
      expect(saved.data).toMatchObject({ ...licence, ...contact });

      const cleared = await e2e.call('patch', path, token, { phone: '' });
      expect(cleared.data).toMatchObject({ ...licence, phone: null });
    });

    it.each([
      [{ licenceExpiresOn: '2027-02-31' }],
      [{ licenceExpiresOn: '31/08/2029' }],
      [{ dateOfBirth: '2999-01-01' }],
      [{ phone: 'call me' }],
      [{ phone: null }],
      [{ firstName: 'Other' }], // the company manages names
    ])('refuses %j', async (body) => {
      const { driver } = await setup();
      expect((await e2e.call('patch', path, driver.token, body)).status).toBe(
        400,
      );
    });

    it('keeps one picture, which only its driver can open', async () => {
      const { driver } = await setup();
      const other = await setup();
      const fake = Buffer.from('<svg onload="x">');
      expect((await upload('post', `${path}/photo`, driver, fake)).status).toBe(
        400,
      );

      const first = await upload('post', `${path}/photo`, driver);
      const second = await upload('post', `${path}/photo`, driver);
      const open = async (id: string, by: Driver) =>
        (await e2e.call('get', `${path}/photo/${id}`, by.token)).status;
      expect(await open(second.data.photoId, driver)).toBe(200);
      expect(await open(first.data.photoId, driver)).toBe(404);
      expect(await open(second.data.photoId, other.driver)).toBe(404);
    });
  });

  describe('inspections and the work timer', () => {
    it('only starts the timer after a signed inspection', async () => {
      const { driver, vehicleId, name } = await setup();
      const { token } = driver;
      const refused = await e2e.call('post', '/driver/shift/start', token);
      expect(refused.status).toBe(409);
      expect(refused.errorCode).toBe('INSPECTION_REQUIRED');

      const inspection = await newInspection(driver, vehicleId, name);
      expect((await submit(driver, inspection)).status).toBe(201);

      const started = await e2e.call('post', '/driver/shift/start', token);
      expect(started.status).toBe(200);
      const again = await e2e.call('post', '/driver/shift/start', token);
      expect(again.data.id).toBe(started.data.id);
      const { data } = await e2e.call('get', '/driver/shift', token);
      expect(data.shift.id).toBe(started.data.id);
      expect(data.inspection.id).toBe(inspection.id);

      const ended = await e2e.call('post', '/driver/shift/end', token);
      expect(ended.data.endedAt).toEqual(expect.any(String));
      expect((await e2e.call('post', '/driver/shift/end', token)).status).toBe(
        409,
      );
    });

    it('starts one shift when tapped twice at once', async () => {
      const { driver, vehicleId, name } = await setup();
      await submit(driver, await newInspection(driver, vehicleId, name));
      const taps = await Promise.all(
        [1, 2, 3].map(() =>
          e2e.call('post', '/driver/shift/start', driver.token),
        ),
      );
      expect(taps.map(({ status }) => status)).toEqual([200, 200, 200]);
      expect(new Set(taps.map(({ data }) => data.id as string)).size).toBe(1);
    });

    it('does not accept an old inspection, or one of another vehicle', async () => {
      const old = await setup();
      const inspection = await newInspection(
        old.driver,
        old.vehicleId,
        old.name,
      );
      const signedAt = new Date(Date.now() - 13 * HOUR).toISOString();
      const late = await submit(old.driver, { ...inspection, signedAt });
      expect(late.status).toBe(201);

      const moved = await setup();
      await submit(
        moved.driver,
        await newInspection(moved.driver, moved.vehicleId, moved.name),
      );
      const { vehicle, vehicleAssignment } = e2e.prisma.client;
      await vehicleAssignment.updateMany({
        where: { driverId: moved.driver.id },
        data: { endedAt: new Date() },
      });
      const start = (driver: Driver) =>
        e2e.call('post', '/driver/shift/start', driver.token);
      expect((await start(moved.driver)).errorCode).toBe('NO_VEHICLE');
      await vehicle.create({
        data: {
          companyId: moved.companyId,
          plateNumber: `NEW ${moved.n}`,
          make: 'Ford',
          model: 'Transit',
          year: 2024,
          assignments: { create: { driverId: moved.driver.id } },
        },
      });
      for (const { driver } of [old, moved]) {
        expect((await start(driver)).errorCode).toBe('INSPECTION_REQUIRED');
      }
    });

    it('saves an inspection once, however often the phone sends it', async () => {
      const { driver, vehicleId, name } = await setup();
      const inspection = await newInspection(driver, vehicleId, name);
      const sent = await Promise.all([
        submit(driver, inspection),
        submit(driver, inspection),
      ]);
      expect(sent.map(({ status }) => status)).toEqual([201, 201]);
      const photo = `/driver/inspections/photos/${inspection.photos[0].id}`;
      expect((await upload('put', photo, driver)).status).toBe(200);
      expect((await submit(driver, inspection)).status).toBe(201);
      const saved = { where: { driverId: driver.id } };
      expect(await e2e.prisma.client.inspection.count(saved)).toBe(1);

      const other = await setup();
      expect((await submit(other.driver, inspection)).status).toBe(409);
      expect((await upload('put', photo, other.driver)).status).toBe(409);
    });

    it('accepts one signed offline before the vehicle was taken away', async () => {
      const { driver, vehicleId, name } = await setup();
      const inspection = await newInspection(driver, vehicleId, name);
      await e2e.prisma.client.vehicleAssignment.updateMany({
        where: { driverId: driver.id },
        data: { endedAt: new Date(Date.now() + 1000) },
      });
      expect((await submit(driver, inspection)).status).toBe(201);
    });

    it('needs a note for damage, and takes photos of it', async () => {
      const { driver, vehicleId, name } = await setup();
      const inspection = await newInspection(driver, vehicleId, name);
      const [first] = inspection.checks;
      first.condition = 'DAMAGED';
      expect((await submit(driver, inspection)).status).toBe(400);
      first.note = '   ';
      expect((await submit(driver, inspection)).status).toBe(400);
      first.note = 'Pedal feels soft';

      const id = randomUUID();
      inspection.photos.push({ id, checkpoint: first.checkpoint });
      expect((await submit(driver, inspection)).status).toBe(400); // not uploaded
      await upload('put', `/driver/inspections/photos/${id}`, driver);
      expect((await submit(driver, inspection)).status).toBe(201);
    });

    it('refuses an incomplete or wrongly signed inspection', async () => {
      const { driver, vehicleId, name } = await setup();
      const other = await setup();
      const good = await newInspection(driver, vehicleId, name);
      const [check, ...checks] = good.checks;
      const [photo, ...photos] = good.photos;
      const wrong = [
        { checks },
        { checks: [...checks, checks[0]] },
        { checks: [...checks, { ...check, checkpoint: 'made.up' }] },
        { photos },
        { photos: [...photos, { ...photo, angle: 'REAR' }] },
        {
          photos: [
            ...good.photos,
            { id: randomUUID(), checkpoint: check.checkpoint },
          ],
        },
        { signedName: 'Someone Else' },
        { confirmed: false },
        { vehicleId: other.vehicleId },
      ];
      for (const part of wrong) {
        expect((await submit(driver, { ...good, ...part })).status).toBe(400);
      }
      const spaced = `  ${name.toUpperCase().replace(' ', '   ')} `;
      const fine = await submit(driver, { ...good, signedName: spaced });
      expect(fine.status).toBe(201);
    });
  });

  it('is only for drivers', async () => {
    const { n, companyId } = await setup();
    const admin = await e2e.addUser(
      `appadmin${n}`,
      UserRole.COMPANY_ADMIN,
      companyId,
    );
    for (const path of ['/driver/profile', '/driver/shift']) {
      expect((await e2e.call('get', path)).status).toBe(401);
      expect((await e2e.call('get', path, admin.token)).status).toBe(403);
    }
    expect((await submit(admin, {})).status).toBe(403);
  });
});
