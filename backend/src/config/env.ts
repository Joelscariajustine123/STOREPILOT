import { z } from 'zod';

const duration = z.string().regex(/^\d+[smhd]$/, 'Use a duration such as 15m, 12h or 30d');

/**
 * Environment configuration, validated once at start-up.
 * The process refuses to boot if required values are missing or malformed.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url().optional(),
  JWT_ACCESS_SECRET: z.string().min(32).optional(),
  JWT_ACCESS_TTL: duration.default('15m'),
  REFRESH_TOKEN_TTL: duration.default('30d'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20), // per IP per 15 minutes
  MAX_FAILED_LOGINS: z.coerce.number().int().min(1).max(50).default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  // Swagger UI is on by default outside production; set explicitly to override.
  ENABLE_API_DOCS: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export type AppConfig = z.infer<typeof envSchema> & { ENABLE_API_DOCS: boolean };

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const config = parsed.data;
  if (config.NODE_ENV === 'production' && !config.DATABASE_URL) {
    throw new Error('Invalid environment configuration: DATABASE_URL is required in production');
  }
  if (config.DATABASE_URL && !config.JWT_ACCESS_SECRET) {
    throw new Error('Invalid environment configuration: JWT_ACCESS_SECRET is required when DATABASE_URL is set');
  }

  const docsEnabled = config.ENABLE_API_DOCS ?? config.NODE_ENV !== 'production';
  return { ...config, ENABLE_API_DOCS: docsEnabled };
}
