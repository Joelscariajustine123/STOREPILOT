import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../../src/database/prisma-client.js';

/** Returns a Prisma client bound to the test database, refusing any non-test database. */
export function createTestClient(): PrismaClient {
  // Read at call time so the guard always inspects the current value.
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  const dbName = new URL(url).pathname.replace('/', '');
  if (!/test/i.test(dbName)) {
    throw new Error(`Refusing to run integration tests against non-test database "${dbName}"`);
  }
  return createPrismaClient(url);
}

/** Removes all rows from every application table (never run against a non-test database). */
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  // One interactive transaction keeps the foreign-key switch on the same connection.
  await prisma.$transaction(async (tx) => {
    const tables = await tx.$queryRaw<{ table_name: string }[]>`
      SELECT CAST(TABLE_NAME AS CHAR) AS table_name FROM information_schema.tables
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
    if (tables.length === 0) return;
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const t of tables) {
        await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t.table_name.replace(/`/g, '')}\``);
      }
    } finally {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
    }
  });
}
