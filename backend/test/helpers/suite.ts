import { afterAll, beforeAll, beforeEach } from 'vitest';
import { startTestDatabase, type TestDatabase } from './db.js';
import { createHarness, type Harness, type Session } from './harness.js';

export interface Suite {
  db: TestDatabase;
  h: Harness;
  session: Session;
}

/** One database per test file; every test starts with empty tables, a fresh app and a signed-in admin. */
export function useSuite(): Suite {
  const suite = {} as Suite;
  beforeAll(async () => {
    suite.db = await startTestDatabase();
  });
  afterAll(async () => {
    await suite.db.close();
  });
  beforeEach(async () => {
    await suite.db.pg.exec('TRUNCATE documents, document_files, uploads, admin_sessions CASCADE');
    suite.h = await createHarness(suite.db);
    suite.session = await suite.h.login();
  });
  return suite;
}

export const isWebp = (buffer: Buffer): boolean =>
  buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP';
