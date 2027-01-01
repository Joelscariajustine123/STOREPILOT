import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../src/database/prisma-client.js';
import { PERMISSIONS, SYSTEM_ROLES } from '../src/database/seed-catalog.js';

/** Upserts the permission catalogue and the system roles. Idempotent. */
export async function seedSystemRbac(prisma: PrismaClient): Promise<void> {
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { description: p.description },
      create: { key: p.key, description: p.description },
    });
  }

  const allPermissions = await prisma.permission.findMany();
  for (const role of SYSTEM_ROLES) {
    const existing = await prisma.role.findFirst({ where: { businessId: null, key: role.key } });
    const dbRole =
      existing ??
      (await prisma.role.create({ data: { key: role.key, name: role.name, isSystem: true } }));

    const wanted = role.permissions === '*' ? allPermissions : allPermissions.filter((p) => (role.permissions as string[]).includes(p.key));
    await prisma.rolePermission.deleteMany({ where: { roleId: dbRole.id } });
    await prisma.rolePermission.createMany({
      data: wanted.map((p) => ({ roleId: dbRole.id, permissionId: p.id })),
    });
  }
}

async function main(): Promise<void> {
  const prisma = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    await seedSystemRbac(prisma);
    console.log('System RBAC seeded');
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
