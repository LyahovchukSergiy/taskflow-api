import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './utils/app';
import { registerAndLogin } from './utils/auth';
import { resetDb } from './utils/db';

interface TaskBody {
  id: number;
  title: string;
  status: string;
}

describe('Tasks (e2e)', () => {
  let app: INestApplication<App>;
  let alice: string; // Authorization header values
  let bob: string;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDb(app.get(PrismaService));
    alice = await registerAndLogin(app, 'alice@example.com');
    bob = await registerAndLogin(app, 'bob@example.com');
  });

  afterAll(async () => {
    await app.close();
  });

  /** Creates a task as the given user and returns it. */
  async function createTask(
    auth: string,
    title = 'Buy milk',
  ): Promise<TaskBody> {
    const res = await request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', auth)
      .send({ title })
      .expect(201);
    return res.body as TaskBody;
  }

  it('rejects requests without a token', () => {
    return request(app.getHttpServer()).get('/tasks').expect(401);
  });

  it('creates, reads, updates and deletes own task', async () => {
    const server = app.getHttpServer();
    const task = await createTask(alice);
    expect(task.status).toBe('TODO');

    await request(server)
      .get(`/tasks/${task.id}`)
      .set('Authorization', alice)
      .expect(200);

    const updated = await request(server)
      .patch(`/tasks/${task.id}`)
      .set('Authorization', alice)
      .send({ status: 'DONE' })
      .expect(200);
    expect((updated.body as TaskBody).status).toBe('DONE');

    await request(server)
      .delete(`/tasks/${task.id}`)
      .set('Authorization', alice)
      .expect(204);
    await request(server)
      .get(`/tasks/${task.id}`)
      .set('Authorization', alice)
      .expect(404);
  });

  it('lists only own tasks', async () => {
    await createTask(alice, 'Alice task');
    await createTask(bob, 'Bob task');

    const res = await request(app.getHttpServer())
      .get('/tasks')
      .set('Authorization', alice)
      .expect(200);

    const titles = (res.body as TaskBody[]).map((t) => t.title);
    expect(titles).toEqual(['Alice task']);
  });

  it("returns 404 for another user's task on GET, PATCH and DELETE", async () => {
    const server = app.getHttpServer();
    const task = await createTask(alice);

    await request(server)
      .get(`/tasks/${task.id}`)
      .set('Authorization', bob)
      .expect(404);
    await request(server)
      .patch(`/tasks/${task.id}`)
      .set('Authorization', bob)
      .send({ title: 'hacked' })
      .expect(404);
    await request(server)
      .delete(`/tasks/${task.id}`)
      .set('Authorization', bob)
      .expect(404);

    // And the task is untouched for its owner.
    const res = await request(server)
      .get(`/tasks/${task.id}`)
      .set('Authorization', alice)
      .expect(200);
    expect((res.body as TaskBody).title).toBe('Buy milk');
  });

  it('returns 400 for an invalid body', () => {
    return request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', alice)
      .send({ title: '' })
      .expect(400);
  });

  it('does not accept ownerId from the client', () => {
    return request(app.getHttpServer())
      .post('/tasks')
      .set('Authorization', alice)
      .send({ title: 'Sneaky', ownerId: 999 })
      .expect(400);
  });

  it('returns 400 for a non-numeric id', () => {
    return request(app.getHttpServer())
      .get('/tasks/abc')
      .set('Authorization', alice)
      .expect(400);
  });

  // Guards step 8.2: without it, null reaches Prisma and the client gets a 500.
  it('returns 400, not 500, for null in NOT NULL fields', async () => {
    const server = app.getHttpServer();
    const task = await createTask(alice);

    for (const body of [{ title: null }, { status: null }]) {
      await request(server)
        .patch(`/tasks/${task.id}`)
        .set('Authorization', alice)
        .send(body)
        .expect(400);
    }
    await request(server)
      .post('/tasks')
      .set('Authorization', alice)
      .send({ title: 'No status', status: null })
      .expect(400);
  });
});
