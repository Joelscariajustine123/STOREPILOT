import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Creates the Prisma client over the MySQL driver adapter. The client runs in-process,
 * with no separate query-engine process, so it needs no extra OS threads per connection.
 * A small, fixed connection pool keeps the process within shared-host limits.
 */
export function createPrismaClient(
  databaseUrl: string,
  options: { connectionLimit?: number; log?: Prisma.LogDefinition[] } = {},
): PrismaClient {
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const url = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    connectionLimit: options.connectionLimit ?? 5,
    // MySQL 8 caching_sha2_password needs the server's RSA key over a plain connection. Allowed only
    // on loopback, where the database and the app share a host; remote hosts must use TLS.
    allowPublicKeyRetrieval: LOOPBACK_HOSTS.has(url.hostname),
  });
  return new PrismaClient({ adapter, log: options.log });
}
