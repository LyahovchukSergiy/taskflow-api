import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';

// Test-only password: lives in the test DB only, which is wiped before every test.
export const TEST_PASSWORD = 'e2e-password-123';

/** Registers a user through the API and returns a ready `Authorization` header value. */
export async function registerAndLogin(
  app: INestApplication<App>,
  email: string,
): Promise<string> {
  const server = app.getHttpServer();
  await request(server)
    .post('/auth/register')
    .send({ email, password: TEST_PASSWORD })
    .expect(201);

  const res = await request(server)
    .post('/auth/login')
    .send({ email, password: TEST_PASSWORD })
    .expect(200);

  const body = res.body as { accessToken: string };
  return `Bearer ${body.accessToken}`;
}
