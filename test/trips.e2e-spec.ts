/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment --
   response bodies are untyped JSON */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { UserRole } from './../src/generated/prisma/client';
import {
  CHECKPOINT_KEYS,
  checkpointLabel,
} from './../src/inspections/checklist';
import { createE2eApp } from './e2e-app';

const JPEG = Buffer.from('ffd8ffe000104a46494600', 'hex');
const HOUR = 3_600_000;
const DAMAGED_TYRES = {
  checkpoint: CHECKPOINT_KEYS[0],
  condition: 'DAMAGED',
  note: 'Flat',
};

type User = { id: string; token: string };

describe('Trips (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;
  let count = 0;
  const push = jest.spyOn(global, 'fetch');

  beforeAll(async () => {
    e2e = await createE2eApp({});
  });
  beforeEach(() => {
    push
      .mockReset()
      .mockImplementation(() =>
        Promise.resolve(Response.json({ data: [{ status: 'ok' }] })),
      );
  });
  afterAll(() => e2e.app.close());

  const addVehicle = async (companyId: string) =>
    (
      await e2e.prisma.client.vehicle.create({
        data: {
          companyId,
          plateNumber: `TRIP ${++count}`,
          make: 'Ford',
          model: 'Transit',
          year: 2024,
        },
      })
    ).id;

  /** A company on a package with an admin, two drivers and two vehicles. */
  const setup = async () => {
    const n = ++count;
    const companyId = await e2e.addCompany(`Trips ${n}`);
    await e2e.addSubscription(companyId);
    const [admin, driver, other] = [
      await e2e.addUser(`tadmin${n}`, UserRole.COMPANY_ADMIN, companyId),
      await e2e.addUser(`tdriver${n}`, UserRole.DRIVER, companyId),
      await e2e.addUser(`tother${n}`, UserRole.DRIVER, companyId),
    ];
    const vehicleId = await addVehicle(companyId);
    const otherVehicleId = await addVehicle(companyId);
    return {
      companyId,
      admin,
      driver,
      other,
      vehicleId,
      otherVehicleId,
      name: `tdriver${n} Test`,
    };
  };

  const newTrip = (hours = 2, extra: object = {}) => ({
    customerName: 'Mary Johnson',
    customerPhone: '+1 555 123 4567',
    pickupAddress: '1 Home St',
    dropoffAddress: '9 Clinic Rd',
    pickupAt: new Date(Date.now() + hours * HOUR).toISOString(),
    durationMinutes: 60,
    timeZone: 'America/Chicago',
    waitForCustomer: false,
    ...extra,
  });

  const addTrip = async (admin: User, hours?: number, extra?: object) => {
    const res = await e2e.call(
      'post',
      '/trips',
      admin.token,
      newTrip(hours, extra),
    );
    expect(res.status).toBe(201);
    return res.data as { id: string; number: number };
  };
  const act = (user: User, id: string, action: string, body: object = {}) =>
    e2e.call('post', `/trips/${id}/${action}`, user.token, body);
  const step = (driver: User, id: string, status: string) =>
    e2e.call('post', `/driver/trips/${id}/status`, driver.token, { status });
  const statusOf = async (admin: User, id: string) =>
    (await e2e.call('get', `/trips/${id}`, admin.token)).data.status as string;
  const notesOf = async (user: User) =>
    (await e2e.call('get', '/notifications', user.token)).data as {
      type: string;
      body: string;
      tripId: string;
    }[];

  const inspect = async (
    driver: User,
    signedName: string,
    vehicleId: string,
    tripId: string | undefined,
    damaged?: object,
    extra: object = {},
  ) => {
    const photos = ['FRONT', 'LEFT', 'RIGHT', 'REAR'].map((angle) => ({
      id: randomUUID(),
      angle,
    }));
    for (const { id } of photos) {
      await request(e2e.app.getHttpServer())
        .put(`/api/driver/inspections/photos/${id}`)
        .set('Authorization', `Bearer ${driver.token}`)
        .attach('photo', JPEG, 'photo.jpg');
    }
    return e2e.call('post', '/driver/inspections', driver.token, {
      id: randomUUID(),
      vehicleId,
      tripId,
      suitable: tripId ? !damaged : undefined,
      checks: CHECKPOINT_KEYS.map((checkpoint, i) =>
        i === 0 && damaged ? damaged : { checkpoint, condition: 'GOOD' },
      ),
      photos,
      signedName,
      signedAt: new Date().toISOString(),
      confirmed: true,
      ...extra,
    });
  };

  /** A trip whose driver may start it. */
  const readyTrip = async (extra?: object) => {
    const s = await setup();
    const { id } = await addTrip(s.admin, 2, extra);
    const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
    expect((await act(s.admin, id, 'assign', pair)).status).toBe(200);
    expect((await inspect(s.driver, s.name, s.vehicleId, id)).status).toBe(201);
    return { ...s, id };
  };

  it('goes from planning to the return journey, with its whole history', async () => {
    const s = await setup();
    const { id, number } = await addTrip(s.admin, 2, {
      waitForCustomer: true,
      waitMinutes: 45,
      appointment: 'Dialysis',
      instructions: 'Uses a wheelchair',
    });
    expect(number).toBe(1001);
    expect((await addTrip(s.admin, 9)).number).toBe(1002);
    expect(await statusOf(s.admin, id)).toBe('PENDING');

    const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
    await act(s.admin, id, 'assign', pair);
    const [note] = await notesOf(s.driver);
    expect(note).toMatchObject({ type: 'TRIP_ASSIGNED', tripId: id });
    for (const text of [
      'Mary Johnson',
      '+1 555 123 4567',
      '1 Home St',
      '9 Clinic Rd',
      '45 min',
      'Dialysis',
      'Ford Transit',
      'wheelchair',
    ]) {
      expect(note.body).toContain(text);
    }

    // Can't start before the inspection.
    expect((await step(s.driver, id, 'IN_PROGRESS')).status).toBe(409);
    const opened = await e2e.call(
      'post',
      `/driver/trips/${id}/open`,
      s.driver.token,
    );
    expect(opened.data.status).toBe('INSPECTION_REQUIRED');
    await inspect(s.driver, s.name, s.vehicleId, id);
    expect(await statusOf(s.admin, id)).toBe('READY_TO_START');

    // Not in the wrong order, and the same step twice is fine.
    expect((await step(s.driver, id, 'CUSTOMER_PICKED_UP')).status).toBe(409);
    for (const status of [
      'IN_PROGRESS',
      'IN_PROGRESS',
      'CUSTOMER_PICKED_UP',
      'CUSTOMER_DROPPED_OFF',
      'WAITING_FOR_CUSTOMER',
      'RETURN_JOURNEY',
      'COMPLETED',
    ]) {
      expect(await step(s.driver, id, status)).toMatchObject({
        status: 200,
        data: { status },
      });
    }

    const { data } = await e2e.call('get', `/trips/${id}`, s.admin.token);
    expect(
      (data.events as { status: string }[]).map((e) => e.status).reverse(),
    ).toEqual([
      'PENDING',
      'ASSIGNED',
      'INSPECTION_REQUIRED',
      'READY_TO_START',
      'IN_PROGRESS',
      'CUSTOMER_PICKED_UP',
      'CUSTOMER_DROPPED_OFF',
      'WAITING_FOR_CUSTOMER',
      'RETURN_JOURNEY',
      'COMPLETED',
    ]);
    expect(data.inspections).toHaveLength(1);
    expect(data.assignments[0].endedAt).not.toBeNull();
    expect((await notesOf(s.admin)).map(({ type }) => type)).toEqual([
      'TRIP_COMPLETED',
      'TRIP_STARTED',
    ]);
    // Driving it made the vehicle theirs, which the vehicle's history shows.
    const history = await e2e.call(
      'get',
      `/vehicles/${s.vehicleId}/drivers`,
      s.admin.token,
    );
    expect(history.data[0].driver.id).toBe(s.driver.id);

    const { data: past } = await e2e.call(
      'get',
      '/driver/trips?show=past',
      s.driver.token,
    );
    expect(past).toHaveLength(1);
    expect(
      (await act(s.admin, id, 'cancel', { reason: 'Too late' })).status,
    ).toBe(409);
  });

  it('skips waiting when the driver does not wait', async () => {
    const { driver, id } = await readyTrip();
    await step(driver, id, 'IN_PROGRESS');
    await step(driver, id, 'CUSTOMER_PICKED_UP');
    await step(driver, id, 'CUSTOMER_DROPPED_OFF');
    expect((await step(driver, id, 'WAITING_FOR_CUSTOMER')).status).toBe(409);
    expect((await step(driver, id, 'COMPLETED')).status).toBe(200);
  });

  describe('availability', () => {
    it('never gives a driver or vehicle two trips at the same time', async () => {
      const s = await setup();
      const first = await addTrip(s.admin, 2);
      const overlapping = await addTrip(s.admin, 2.5);
      const later = await addTrip(s.admin, 5);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, first.id, 'assign', pair);

      for (const clash of [
        { ...pair, driverId: s.other.id },
        { ...pair, vehicleId: s.otherVehicleId },
      ]) {
        expect(
          await act(s.admin, overlapping.id, 'assign', clash),
        ).toMatchObject({ status: 409, errorCode: 'NOT_AVAILABLE' });
      }
      const free = { driverId: s.other.id, vehicleId: s.otherVehicleId };
      expect((await act(s.admin, overlapping.id, 'assign', free)).status).toBe(
        200,
      );
      expect((await act(s.admin, later.id, 'assign', pair)).status).toBe(200);

      // Nor by moving a trip onto another one.
      const { status } = await e2e.call(
        'patch',
        `/trips/${later.id}`,
        s.admin.token,
        newTrip(2.2),
      );
      expect(status).toBe(409);

      const from = new Date(Date.now() + 2 * HOUR).toISOString();
      const to = new Date(Date.now() + 3 * HOUR).toISOString();
      const { data } = await e2e.call(
        'get',
        `/trips/availability?from=${from}&to=${to}&tripId=${first.id}`,
        s.admin.token,
      );
      type Resource = { id: string; unavailable: string };
      const why = (list: Resource[], id: string) =>
        list.find((item) => item.id === id)!.unavailable;
      const { drivers, vehicles } = data as Record<string, Resource[]>;
      expect(why(drivers, s.driver.id)).toBeNull();
      expect(why(drivers, s.other.id)).toMatch(/^On trip TRP-/);
      expect(why(vehicles, s.otherVehicleId)).toMatch(/^On trip TRP-/);
    });

    it('lets one of two admins win when both assign at the same moment', async () => {
      const s = await setup();
      const trips = [await addTrip(s.admin, 2), await addTrip(s.admin, 2)];
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      const results = await Promise.all(
        trips.map(({ id }) => act(s.admin, id, 'assign', pair)),
      );
      expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    });

    it('refuses vehicles out of service, drivers on leave and other companies', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin, 30);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      const leaves = `/drivers/${s.driver.id}/leaves`;
      const leave = await e2e.call('post', leaves, s.admin.token, {
        startsAt: new Date(Date.now() + 24 * HOUR).toISOString(),
        endsAt: new Date(Date.now() + 48 * HOUR).toISOString(),
        reason: 'Vacation',
      });
      expect(leave.status).toBe(201);
      expect((await act(s.admin, id, 'assign', pair)).message).toContain(
        'On leave',
      );
      await e2e.call('delete', `${leaves}/${leave.data.id}`, s.admin.token);

      await e2e.prisma.client.vehicle.update({
        where: { id: s.vehicleId },
        data: { status: 'IN_MAINTENANCE' },
      });
      expect((await act(s.admin, id, 'assign', pair)).message).toContain(
        'In maintenance',
      );

      const stranger = await setup();
      expect(
        (
          await act(s.admin, id, 'assign', {
            driverId: stranger.driver.id,
            vehicleId: s.otherVehicleId,
          })
        ).status,
      ).toBe(404);
      expect((await act(stranger.admin, id, 'assign', pair)).status).toBe(404);
      expect(
        (await e2e.call('get', `/trips/${id}`, stranger.admin.token)).status,
      ).toBe(404);
    });

    it('lists trips that can no longer go ahead as needing attention', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin, 30);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);
      const attention = async () =>
        (await e2e.call('get', '/trips?view=ATTENTION', s.admin.token))
          .data as { problem: string }[];
      expect(await attention()).toHaveLength(0);

      await e2e.call('post', `/drivers/${s.driver.id}/leaves`, s.admin.token, {
        startsAt: new Date(Date.now() + 24 * HOUR).toISOString(),
        endsAt: new Date(Date.now() + 48 * HOUR).toISOString(),
      });
      expect((await attention())[0].problem).toBe('Driver is on leave');
      const { data } = await e2e.call('get', '/trips/summary', s.admin.token);
      expect(data).toMatchObject({ total: 1, upcoming: 1, attention: 1 });

      await act(s.admin, id, 'assign', { ...pair, driverId: s.other.id });
      expect(await attention()).toHaveLength(0);
    });

    it('keeps a driver to one trip on the road, and their vehicle with them', async () => {
      const s = await readyTrip();
      await step(s.driver, s.id, 'IN_PROGRESS');
      const second = await addTrip(s.admin, 6);
      await act(s.admin, second.id, 'assign', {
        driverId: s.driver.id,
        vehicleId: s.otherVehicleId,
      });
      await inspect(s.driver, s.name, s.otherVehicleId, second.id);
      expect((await step(s.driver, second.id, 'IN_PROGRESS')).status).toBe(409);

      expect(
        (
          await e2e.call(
            'patch',
            `/vehicles/${s.vehicleId}/driver`,
            s.admin.token,
            { driverId: s.other.id, replace: true },
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await e2e.call(
            'patch',
            `/drivers/${s.driver.id}/status`,
            s.admin.token,
            { status: 'BLOCKED' },
          )
        ).status,
      ).toBe(409);
    });
  });

  describe('inspection', () => {
    it('stops the trip on damage until an admin decides', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);

      expect(
        (await inspect(s.driver, s.name, s.vehicleId, id, DAMAGED_TYRES))
          .status,
      ).toBe(201);
      expect(await statusOf(s.admin, id)).toBe('INSPECTION_FAILED');
      expect((await notesOf(s.admin))[0]).toMatchObject({
        type: 'INSPECTION_FAILED',
        tripId: id,
      });

      // The admin sees which part it is, and is warned before giving the vehicle to a trip.
      const { data: trip } = await e2e.call(
        'get',
        `/trips/${id}`,
        s.admin.token,
      );
      expect(trip.inspections[0].checks).toEqual([
        {
          checkpoint: DAMAGED_TYRES.checkpoint,
          label: checkpointLabel(DAMAGED_TYRES.checkpoint),
          note: DAMAGED_TYRES.note,
        },
      ]);
      const from = new Date(Date.now() + 9 * HOUR).toISOString();
      const to = new Date(Date.now() + 10 * HOUR).toISOString();
      const { data: free } = await e2e.call(
        'get',
        `/trips/availability?from=${from}&to=${to}`,
        s.admin.token,
      );
      expect(free.vehicles).toContainEqual(
        expect.objectContaining({
          id: s.vehicleId,
          openIssues: 1,
          unavailable: null,
        }),
      );
      expect(free.vehicles).toContainEqual(
        expect.objectContaining({ id: s.otherVehicleId, openIssues: 0 }),
      );
      expect((await step(s.driver, id, 'IN_PROGRESS')).status).toBe(409);

      // A better second opinion from the driver doesn't clear it.
      await inspect(s.driver, s.name, s.vehicleId, id);
      expect(await statusOf(s.admin, id)).toBe('INSPECTION_FAILED');

      await act(s.admin, id, 'inspection-review', { decision: 'REINSPECT' });
      expect(await statusOf(s.admin, id)).toBe('INSPECTION_REQUIRED');
      await inspect(s.driver, s.name, s.vehicleId, id, DAMAGED_TYRES);
      const approved = await act(s.admin, id, 'inspection-review', {
        decision: 'APPROVE',
        note: 'Spare is fine',
      });
      expect(approved.data.status).toBe('READY_TO_START');
      expect((await notesOf(s.driver))[0].type).toBe('TRIP_READY');
      expect((await step(s.driver, id, 'IN_PROGRESS')).status).toBe(200);

      // The same damage reported twice is one issue; it is resolved once.
      const issues = await e2e.call('get', '/vehicle-issues', s.admin.token);
      expect(issues.data).toHaveLength(1);
      expect(issues.data[0]).toMatchObject({ description: 'Flat' });
      const resolve = `/vehicle-issues/${issues.data[0].id}/resolve`;
      const fixed = { resolution: 'New tyre' };
      expect(
        (await e2e.call('post', resolve, s.admin.token, fixed)).status,
      ).toBe(200);
      expect(
        (await e2e.call('post', resolve, s.admin.token, fixed)).status,
      ).toBe(409);

      const reports = await e2e.call(
        'get',
        '/inspections?result=DAMAGED',
        s.admin.token,
      );
      expect(reports.data).toHaveLength(2);
      const report = await e2e.call(
        'get',
        `/inspections/${reports.data[0].id}`,
        s.admin.token,
      );
      const photo = `/api/inspections/photos/${report.data.photos[0].id}`;
      const read = (user: User) =>
        request(e2e.app.getHttpServer())
          .get(photo)
          .set('Authorization', `Bearer ${user.token}`);
      expect((await read(s.admin)).status).toBe(200);
      expect((await read((await setup()).admin)).status).toBe(404);
    });

    it('starts over with another vehicle, and ignores the late report of the first', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);
      const signedAt = new Date().toISOString(); // offline
      await act(s.admin, id, 'assign', {
        ...pair,
        vehicleId: s.otherVehicleId,
      });

      const late = await inspect(
        s.driver,
        s.name,
        s.vehicleId,
        id,
        DAMAGED_TYRES,
        { signedAt },
      );
      expect(late.status).toBe(201);
      expect(await statusOf(s.admin, id)).toBe('ASSIGNED');
      expect((await inspect(s.driver, s.name, s.vehicleId, id)).status).toBe(
        400,
      );
    });

    it('must be complete, honest, recent and of their own trip', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin);
      const far = await addTrip(s.admin, 40);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);
      await act(s.admin, far.id, 'assign', pair);
      const refused = async (tripId: string, extra: object = {}) =>
        (await inspect(s.driver, s.name, s.vehicleId, tripId, undefined, extra))
          .status;

      expect(await refused(id, { suitable: undefined })).toBe(400);
      expect(await refused(id, { suitable: false })).toBe(400);
      expect(await refused(far.id)).toBe(400); // too early
      expect((await inspect(s.other, 'x Test', s.vehicleId, id)).status).toBe(
        400,
      );

      await inspect(s.driver, s.name, s.vehicleId, id);
      await e2e.prisma.client.inspection.updateMany({
        where: { tripId: id },
        data: { signedAt: new Date(Date.now() - 13 * HOUR) },
      });
      expect(await step(s.driver, id, 'IN_PROGRESS')).toMatchObject({
        status: 409,
        errorCode: 'INSPECTION_EXPIRED',
      });
      await inspect(s.driver, s.name, s.vehicleId, id);
      expect((await step(s.driver, id, 'IN_PROGRESS')).status).toBe(200);
    });
  });

  describe('changes', () => {
    it('tells the driver about a new time, a takeover and a cancellation', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);
      const edited = await e2e.call(
        'patch',
        `/trips/${id}`,
        s.admin.token,
        newTrip(4),
      );
      expect(edited.status).toBe(200);
      await act(s.admin, id, 'assign', { ...pair, driverId: s.other.id });
      expect((await notesOf(s.driver)).map(({ type }) => type)).toEqual([
        'TRIP_UNASSIGNED',
        'TRIP_UPDATED',
        'TRIP_ASSIGNED',
      ]);
      expect(
        (await e2e.call('get', `/driver/trips/${id}`, s.driver.token)).status,
      ).toBe(404);

      await act(s.admin, id, 'cancel', { reason: 'Customer is ill' });
      expect((await notesOf(s.other))[0].body).toContain('Customer is ill');
      const { data } = await e2e.call('get', `/trips/${id}`, s.admin.token);
      expect(data).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Customer is ill',
      });
      expect(data.assignments).toHaveLength(2);
    });

    it('can cancel a trip on the road but no longer edit or reassign it', async () => {
      const s = await readyTrip();
      await step(s.driver, s.id, 'IN_PROGRESS');
      const path = `/trips/${s.id}`;
      expect(
        (await e2e.call('patch', path, s.admin.token, newTrip(3))).status,
      ).toBe(409);
      expect((await act(s.admin, s.id, 'unassign')).status).toBe(409);
      expect(
        (await act(s.driver, s.id, 'cancel', { reason: 'No' })).status,
      ).toBe(403);
      expect(
        (await act(s.admin, s.id, 'cancel', { reason: 'Hospital closed' }))
          .status,
      ).toBe(200);
      expect((await step(s.driver, s.id, 'CUSTOMER_PICKED_UP')).status).toBe(
        409,
      );
    });

    it('refuses a pickup in the past', async () => {
      const { admin } = await setup();
      const { status } = await e2e.call(
        'post',
        '/trips',
        admin.token,
        newTrip(-2),
      );
      expect(status).toBe(400);
    });

    it('finds trips by number, customer, driver and plate', async () => {
      const s = await setup();
      const { id } = await addTrip(s.admin);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      await act(s.admin, id, 'assign', pair);
      await addTrip(s.admin, 5, { customerName: 'Someone Else' });
      const search = async (text: string) =>
        (await e2e.call('get', `/trips?search=${text}`, s.admin.token)).meta
          .total as number;
      expect(await search('TRP-1001')).toBe(1);
      expect(await search('mary')).toBe(1);
      expect(await search('tdriver')).toBe(1);
      expect(await search('TRIP')).toBe(1);
      expect(await search('nobody')).toBe(0);
    });
  });

  describe('notifications', () => {
    const TOKEN = () => `ExponentPushToken[${randomUUID()}]`;
    const savePhone = async (driver: User, token: string) => {
      expect(
        (
          await e2e.call('put', '/notifications/push-token', driver.token, {
            token,
          })
        ).status,
      ).toBe(200);
      await e2e.prisma.client.session.updateMany({
        where: { userId: driver.id },
        data: { clientType: 'MOBILE' },
      });
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
    const sentTo = () =>
      push.mock.calls.flatMap(([, init]) =>
        (JSON.parse(init!.body as string) as { to: string }[]).map(
          ({ to }) => to,
        ),
      );
    const assignNew = async (s: Awaited<ReturnType<typeof setup>>) => {
      const { id } = await addTrip(s.admin, 2 + 2 * ++count);
      const pair = { driverId: s.driver.id, vehicleId: s.vehicleId };
      expect((await act(s.admin, id, 'assign', pair)).status).toBe(200);
      await settle();
    };

    it('reaches the phone while the driver is logged in, and forgets dead phones', async () => {
      const s = await setup();
      const token = TOKEN();
      await savePhone(s.driver, token);
      await assignNew(s);
      expect(sentTo()).toEqual([token]);

      push.mockImplementation(() =>
        Promise.resolve(
          Response.json({
            data: [
              { status: 'error', details: { error: 'DeviceNotRegistered' } },
            ],
          }),
        ),
      );
      await assignNew(s);
      push.mockClear();
      await assignNew(s);
      expect(push).not.toHaveBeenCalled();
    });

    it('stops after logging out, moves with the phone, and never breaks a trip', async () => {
      const s = await setup();
      const token = TOKEN();
      await savePhone(s.other, token);
      await savePhone(s.driver, token);
      expect(
        await e2e.prisma.client.session.count({ where: { pushToken: token } }),
      ).toBe(1);
      push.mockRejectedValue(new Error('offline'));
      await assignNew(s);
      expect(await notesOf(s.driver)).toHaveLength(1);

      push.mockClear();
      await e2e.prisma.client.session.updateMany({
        where: { userId: s.driver.id },
        data: { revokedAt: new Date() },
      });
      await assignNew(s);
      expect(push).not.toHaveBeenCalled();
    });

    it('counts what is unread', async () => {
      const s = await setup();
      await assignNew(s);
      const unread = async () =>
        (await e2e.call('get', '/notifications/unread-count', s.driver.token))
          .data.count as number;
      expect(await unread()).toBe(1);
      await e2e.call('post', '/notifications/read', s.other.token, {});
      expect(await unread()).toBe(1);
      await e2e.call('post', '/notifications/read', s.driver.token, {});
      expect(await unread()).toBe(0);
    });
  });

  it('tells open dashboards of the same company that something changed', async () => {
    const s = await setup();
    const stranger = await setup();
    await e2e.app.listen(0);
    const url = `${await e2e.app.getUrl()}/api/events`.replace(
      '[::1]',
      'localhost',
    );
    push.mockRestore();
    const open = async (user: User) => {
      const stop = new AbortController();
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${user.token}` },
        signal: stop.signal,
      });
      let text = '';
      void (async () => {
        for await (const chunk of res.body!) {
          text += Buffer.from(chunk as Uint8Array).toString();
        }
      })().catch(() => undefined);
      return { read: () => text, stop: () => stop.abort() };
    };
    const [mine, theirs] = [await open(s.admin), await open(stranger.admin)];
    await addTrip(s.admin);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(mine.read()).toContain('data: changed');
    expect(theirs.read()).not.toContain('data: changed');
    mine.stop();
    theirs.stop();
  });
});
