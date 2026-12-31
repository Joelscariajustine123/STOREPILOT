import { API_PREFIX } from '../config/constants.js';

/** OpenAPI 3.1 document served at /api/docs (Swagger UI) and /api/v1/openapi.json. */
export function buildOpenApiDocument(version: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'StorePilot API',
      version,
      description: 'StorePilot supermarket POS and business management API (Veinbit Software Solutions LLP).',
    },
    servers: [{ url: API_PREFIX }],
    tags: [{ name: 'Health', description: 'Service and dependency health' }],
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Application and dependency health',
          responses: {
            '200': { description: 'Service is healthy' },
            '503': { description: 'At least one dependency is down' },
          },
        },
      },
    },
    components: {
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
              },
              required: ['code', 'message'],
            },
          },
          required: ['error'],
        },
      },
    },
  } as const;
}
