import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './utils/app';
import { registerAndLogin, TEST_PASSWORD } from './utils/auth';
import { resetDb } from './utils/db';

describe('Auth (e2e)', () => {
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

  it('registers a user without exposing the password hash', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'alice@example.com', password: TEST_PASSWORD })
      .expect(201);

    const body = res.body as Record<string, unknown>;
    expect(body.email).toBe('alice@example.com');
    expect(body).not.toHaveProperty('passwordHash');
  });

  it('logs in and reads the current user with the token', async () => {
    const auth = await registerAndLogin(app, 'alice@example.com');

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', auth)
      .expect(200);

    const body = res.body as { id: number; email: string };
    expect(body.email).toBe('alice@example.com');
    expect(typeof body.id).toBe('number');
  });

  it('rejects /auth/me without a token', () => {
    return request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('returns 409 for an already registered email', async () => {
    await registerAndLogin(app, 'alice@example.com');

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'alice@example.com', password: TEST_PASSWORD })
      .expect(409);
  });

  it('answers the same 401 for a wrong password and an unknown email', async () => {
    await registerAndLogin(app, 'alice@example.com');
    const server = app.getHttpServer();

    const wrongPassword = await request(server)
      .post('/auth/login')
      .send({ email: 'alice@example.com', password: 'not-the-password' })
      .expect(401);
    const unknownEmail = await request(server)
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: TEST_PASSWORD })
      .expect(401);

    // Same body: the API must not reveal which emails are registered.
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it('treats email case-insensitively', async () => {
    await registerAndLogin(app, 'alice@example.com');

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: '  Alice@Example.COM ', password: TEST_PASSWORD })
      .expect(200);
  });
});
