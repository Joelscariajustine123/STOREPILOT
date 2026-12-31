import { describe, expect, it } from 'vitest';
import { createTestClient } from './helpers.js';

describe('test database guard', () => {
  it('refuses to create a client for a database whose name is not a test database', () => {
    const original = process.env.TEST_DATABASE_URL;
    process.env.TEST_DATABASE_URL = 'postgresql://u:p@localhost:5432/storepilot';
    try {
      expect(() => createTestClient()).toThrow(/non-test database/);
    } finally {
      process.env.TEST_DATABASE_URL = original;
    }
  });
});
