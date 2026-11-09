import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, TaskStatus } from '../src/generated/prisma/client';

// Real password hashing arrives with the auth stage. Until then seed users cannot log in.
const PLACEHOLDER_PASSWORD_HASH = 'seed-placeholder-not-a-real-hash';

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

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function seed(): Promise<void> {
  for (const seedUser of SEED_USERS) {
    // upsert keyed by the unique email: the second run updates nothing instead of failing.
    const user = await prisma.user.upsert({
      where: { email: seedUser.email },
      update: {},
      create: {
        email: seedUser.email,
        passwordHash: PLACEHOLDER_PASSWORD_HASH,
      },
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
