import type { ReadyResponse } from '@docstore/shared';
import type { HealthRepository } from './health.repository.js';

export function createHealthService(repository: HealthRepository, timeoutMs: number) {
  return {
    async checkReadiness(): Promise<{ response: ReadyResponse; error?: unknown }> {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`database did not answer within ${timeoutMs} ms`));
        }, timeoutMs);
      });
      try {
        await Promise.race([repository.pingDatabase(), timeout]);
        return { response: { status: 'ready', checks: { database: 'ok' } } };
      } catch (error) {
        return { response: { status: 'unavailable', checks: { database: 'failed' } }, error };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export type HealthService = ReturnType<typeof createHealthService>;
