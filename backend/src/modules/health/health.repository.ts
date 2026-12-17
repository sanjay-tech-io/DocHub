import type { Database } from '../../lib/db.js';

export function createHealthRepository(db: Database) {
  return {
    pingDatabase: () => db.ping(),
  };
}

export type HealthRepository = ReturnType<typeof createHealthRepository>;
