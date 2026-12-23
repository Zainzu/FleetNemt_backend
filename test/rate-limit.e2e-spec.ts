import request from 'supertest';
import { createE2eApp } from './e2e-app';

/** The test client connects from loopback, like a reverse proxy on a private network. */
describe('Login limit behind a proxy (e2e)', () => {
  let e2e: Awaited<ReturnType<typeof createE2eApp>>;

  beforeEach(async () => {
    e2e = await createE2eApp({}); // a new app, so counters start at zero
  });

  afterEach(() => e2e.app.close());

  const login = async (path: string, forwardedFor: string) =>
    (
      await request(e2e.app.getHttpServer())
        .post(`/api/auth/${path}`)
        .set('X-Forwarded-For', forwardedFor)
        .send({ email: e2e.email('nobody'), password: 'Wrong-pass-1' })
    ).status;

  it.each(['web/login', 'admin/login', 'mobile/login'])(
    'counts each client separately on %s',
    async (path) => {
      for (let i = 0; i < 5; i++) {
        expect(await login(path, '203.0.113.1')).toBe(401);
      }
      expect(await login(path, '203.0.113.1')).toBe(429);
      expect(await login(path, '203.0.113.2')).toBe(401);
    },
  );

  it('ignores addresses the client adds itself', async () => {
    // The proxy appends the real address last; anything before it is the client's own claim.
    for (let i = 0; i < 5; i++) {
      expect(await login('web/login', `198.51.100.${i}, 203.0.113.3`)).toBe(
        401,
      );
    }
    expect(await login('web/login', '198.51.100.9, 203.0.113.3')).toBe(429);
  });
});
