import { defineConfig } from 'vitest/config';

// Integration tests run against a real PostgreSQL database (TEST_DATABASE_URL).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
