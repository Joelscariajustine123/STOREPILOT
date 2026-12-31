import { createRequire } from 'node:module';

export type DependencyStatus = 'up' | 'down' | 'not_configured';

export interface HealthCheck {
  name: string;
  check: () => Promise<DependencyStatus>;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
  dependencies: Record<string, DependencyStatus>;
}

const require = createRequire(import.meta.url);
const pkg = require('../../../package.json') as { name: string; version: string };

/**
 * Aggregates dependency checks. Only coarse status values are exposed:
 * no hostnames, versions of dependencies, credentials or stack traces.
 */
export class HealthService {
  constructor(private readonly checks: HealthCheck[] = []) {}

  async getReport(): Promise<HealthReport> {
    const dependencies: Record<string, DependencyStatus> = {};
    for (const { name, check } of this.checks) {
      try {
        dependencies[name] = await check();
      } catch {
        dependencies[name] = 'down';
      }
    }

    const degraded = Object.values(dependencies).includes('down');
    return {
      status: degraded ? 'degraded' : 'ok',
      service: pkg.name,
      version: pkg.version,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies,
    };
  }
}
