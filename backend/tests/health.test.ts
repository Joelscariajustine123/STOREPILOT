import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/common/logging/logger.js';

const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
const logger = createLogger({ ...config, LOG_LEVEL: 'silent' });

describe('GET /api/v1/health', () => {
  it('returns 200 and ok status when no dependency is failing', async () => {
    const app = createApp(config, logger, {
      healthChecks: [{ name: 'database', check: async () => 'not_configured' }],
    });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies).toEqual({ database: 'not_configured' });
    expect(res.body).not.toHaveProperty('env');
  });

  it('returns 503 and degraded status when a dependency is down', async () => {
    const app = createApp(config, logger, {
      healthChecks: [
        {
          name: 'database',
          check: async () => {
            throw new Error('connection refused to 10.0.0.5');
          },
        },
      ],
    });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.5');
  });
});

describe('error handling', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const app = createApp(config, logger);
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
