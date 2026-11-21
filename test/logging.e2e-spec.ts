import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './utils/app';
import { registerAndLogin, TEST_PASSWORD } from './utils/auth';
import { resetDb } from './utils/db';

// The unit test of RequestLoggingMiddleware guards its own allowlist. This file
// checks the whole chain of a real register/login, with every logger of the app.
describe('Request logging (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDb(app.get(PrismaService));
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns the incoming X-Request-Id', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'demo-123')
      .expect(200);
    expect(res.headers['x-request-id']).toBe('demo-123');
  });

  it('never writes the password to the log', async () => {
    // Logger instances share prototype methods, so this sees every log call.
    // The spy catches the call before TestingLogger would silence it.
    const spies = (['log', 'warn', 'error'] as const).map((level) =>
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );

    await registerAndLogin(app, 'alice@example.com');

    const written = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    spies.forEach((s) => s.mockRestore());
    // First check keeps the test honest: an empty spy would pass the second one.
    expect(written).toContain('/auth/login'); // the request was logged…
    expect(written).not.toContain(TEST_PASSWORD); // …but not its secret
  });
});
