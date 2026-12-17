import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'backend',
    // Starting PGlite and applying the migration takes a few seconds.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
