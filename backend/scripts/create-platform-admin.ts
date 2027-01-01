/**
 * Creates or resets a platform operator account. Pass values through environment variables
 * so the password never appears in shell history:
 *   ADMIN_EMAIL=ops@example.com ADMIN_NAME="Ops" ADMIN_PASSWORD='...' npm run admin:bootstrap
 */
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../src/database/prisma-client.js';
import { hashPassword } from '../src/common/security/password.js';
import { emailSchema, passwordSchema } from '../src/modules/auth/auth.schemas.js';
import { z } from 'zod';

const input = z
  .object({
    ADMIN_EMAIL: emailSchema,
    ADMIN_NAME: z.string().trim().min(1).max(120),
    ADMIN_PASSWORD: passwordSchema,
  })
  .parse(process.env);

async function main(): Promise<void> {
  const prisma = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    const passwordHash = await hashPassword(input.ADMIN_PASSWORD);
    const admin = await prisma.platformAdmin.upsert({
      where: { email: input.ADMIN_EMAIL },
      update: { name: input.ADMIN_NAME, passwordHash, isActive: true, failedLoginAttempts: 0, lockedUntil: null },
      create: { email: input.ADMIN_EMAIL, name: input.ADMIN_NAME, passwordHash },
    });
    console.log(`Platform admin ready: ${admin.email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
