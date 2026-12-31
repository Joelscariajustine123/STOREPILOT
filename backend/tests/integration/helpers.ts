import { PrismaClient } from '@prisma/client';

/** Returns a Prisma client bound to the test database, refusing any non-test database. */
export function createTestClient(): PrismaClient {
  // Read at call time so the guard always inspects the current value.
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  const dbName = new URL(url).pathname.replace('/', '');
  if (!/test/i.test(dbName)) {
    throw new Error(`Refusing to run integration tests against non-test database "${dbName}"`);
  }
  return new PrismaClient({ datasources: { db: { url } } });
}

/** Removes all rows from every application table (never run against a non-test database). */
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
