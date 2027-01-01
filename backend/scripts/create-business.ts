/**
 * Bootstrap a tenant: business, main branch and owner account.
 *
 * Pass values through environment variables so the password never appears in shell history:
 *   BUSINESS_CODE=fresh-mart BUSINESS_NAME="Fresh Mart" \
 *   OWNER_EMAIL=owner@freshmart.example OWNER_NAME="Owner" OWNER_PASSWORD='...' \
 *   npm run db:bootstrap
 *
 * Refuses to run if the business code already exists. Requires the RBAC seed (npm run db:seed).
 */
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../src/database/prisma-client.js';
import { hashPassword } from '../src/common/security/password.js';
import { emailSchema, passwordSchema } from '../src/modules/auth/auth.schemas.js';
import { z } from 'zod';

const input = z
  .object({
    BUSINESS_CODE: z.string().trim().toLowerCase().min(2).max(40).regex(/^[a-z0-9-]+$/),
    BUSINESS_NAME: z.string().trim().min(1).max(160),
    OWNER_EMAIL: emailSchema,
    OWNER_NAME: z.string().trim().min(1).max(120),
    OWNER_PASSWORD: passwordSchema,
  })
  .parse(process.env);

async function main(): Promise<void> {
  const prisma = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    const existing = await prisma.business.findUnique({ where: { code: input.BUSINESS_CODE } });
    if (existing) throw new Error(`Business code "${input.BUSINESS_CODE}" already exists; nothing changed.`);

    const ownerRole = await prisma.role.findFirst({ where: { businessId: null, key: 'OWNER' } });
    if (!ownerRole) throw new Error('System roles are missing. Run "npm run db:seed" first.');

    const passwordHash = await hashPassword(input.OWNER_PASSWORD);
    const result = await prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: { code: input.BUSINESS_CODE, name: input.BUSINESS_NAME },
      });
      await tx.branch.create({ data: { businessId: business.id, code: 'MAIN', name: 'Main branch' } });
      const owner = await tx.user.create({
        data: {
          businessId: business.id,
          roleId: ownerRole.id,
          email: input.OWNER_EMAIL,
          name: input.OWNER_NAME,
          passwordHash,
        },
      });
      return { business, owner };
    });

    console.log(`Created business "${result.business.name}" (code: ${result.business.code}).`);
    console.log(`Owner account: ${input.OWNER_EMAIL}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
