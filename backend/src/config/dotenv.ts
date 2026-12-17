import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Loads the repository's .env for local runs. Real environment variables win. */
export function loadDotEnv(): void {
  // Works from both src/config and dist/config.
  const path = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}
