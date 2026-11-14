import { PrismaPg } from '@prisma/adapter-pg';
import { hash } from 'argon2';
import { PrismaClient, TaskStatus } from '../src/generated/prisma/client';

type SeedTask = {
  title: string;
  description?: string;
  status: TaskStatus;
};

type SeedUser = {
  email: string;
  tasks: SeedTask[];
};

// Two users, so ownership rules (a user sees only own tasks) can be checked by hand.
const SEED_USERS: SeedUser[] = [
  {
    email: 'alice@example.com',
    tasks: [
      {
        title: 'Read Prisma docs',
        description: 'Schema, migrations, client',
        status: TaskStatus.DONE,
      },
      { title: 'Write auth module', status: TaskStatus.IN_PROGRESS },
      {
        title: 'Add Swagger',
        description: 'OpenAPI for all endpoints',
        status: TaskStatus.TODO,
      },
    ],
  },
  {
    email: 'bob@example.com',
    tasks: [
      { title: 'Set up Docker Compose', status: TaskStatus.DONE },
      {
        title: 'Write e2e tests',
        description: 'At least 3 scenarios',
        status: TaskStatus.IN_PROGRESS,
      },
      { title: 'Prepare demo', status: TaskStatus.TODO },
    ],
  },
];

/**
 * Reads a required variable. `prisma db seed` loads .env via prisma7.config.ts;
 * the Nest env validation does not run here, so the check is local.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Copy it from .env.example to .env`);
  }
  return value;
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: requireEnv('DATABASE_URL') }),
});

// The demo password comes from .env, not from the code: no passwords in git.
const seedPassword = requireEnv('SEED_USER_PASSWORD');

async function seed(): Promise<void> {
  // Hash once: argon2 is slow on purpose, and all demo users share the password.
  const passwordHash = await hash(seedPassword);

  for (const seedUser of SEED_USERS) {
    // upsert keyed by the unique email: a second run updates instead of failing.
    const user = await prisma.user.upsert({
      where: { email: seedUser.email },
      // Refresh the hash on every run: fixes users created with the old
      // placeholder and picks up a changed SEED_USER_PASSWORD.
      update: { passwordHash },
      create: { email: seedUser.email, passwordHash },
    });

    // Tasks have no natural unique key, so replace them as a whole.
    // One transaction: if createMany fails, the old tasks are not lost.
    const [, created] = await prisma.$transaction([
      prisma.task.deleteMany({ where: { ownerId: user.id } }),
      prisma.task.createMany({
        data: seedUser.tasks.map((task) => ({ ...task, ownerId: user.id })),
      }),
    ]);

    console.log(`${user.email}: ${created.count} tasks`);
  }
}

async function main(): Promise<void> {
  try {
    await seed();
  } catch (error) {
    console.error('Seed failed:', error);
    // exitCode instead of process.exit(1): lets finally run and close the connection.
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
