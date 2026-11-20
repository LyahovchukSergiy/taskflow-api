import { PrismaService } from '../../src/prisma/prisma.service';

/** Empties all tables and restarts id sequences, so every test starts from zero. */
export async function resetDb(prisma: PrismaService): Promise<void> {
  // CASCADE: tasks reference users. RESTART IDENTITY: ids start from 1 again.
  await prisma.$executeRaw`TRUNCATE TABLE "tasks", "users" RESTART IDENTITY CASCADE`;
}
