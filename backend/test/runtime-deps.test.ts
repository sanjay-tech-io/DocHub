import { readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// The production image installs without devDependencies, so an import of one crashes at startup.
// This covers static and literal dynamic imports, not package names passed around as strings
// (the pino transport is covered in logger.test.ts).
const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

const production = new Set(
  ['backend', 'shared'].flatMap((workspace) =>
    Object.keys(
      (JSON.parse(read(`${workspace}/package.json`)) as { dependencies: object }).dependencies,
    ),
  ),
);

const sources = ['backend/src/', 'shared/src/'].flatMap((folder) =>
  readdirSync(fileURLToPath(new URL(folder, root)), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => folder + file.replaceAll('\\', '/')),
);

function packagesImportedBy(path: string): string[] {
  // Transpiling first drops type-only imports, which do not exist at runtime.
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ESNext,
      verbatimModuleSyntax: true,
    },
  });
  return ts
    .preProcessFile(outputText, true, true)
    .importedFiles.map((imported) => imported.fileName)
    .filter((name) => !name.startsWith('.') && !isBuiltin(name))
    .map((name) =>
      name
        .split('/')
        .slice(0, name.startsWith('@') ? 2 : 1)
        .join('/'),
    );
}

describe('runtime dependencies', () => {
  it('imports only production dependencies from the code the image runs', () => {
    const files = [...sources, 'backend/prisma.config.ts', 'backend/scripts/measure-lo-memory.mjs'];
    expect(files).toContain('backend/src/server.ts');
    // Guards against a parser change that finds nothing and passes.
    expect(packagesImportedBy('backend/src/lib/logger.ts')).toContain('pino');
    const missing = files.flatMap((file) =>
      packagesImportedBy(file)
        .filter((name) => !production.has(name))
        .map((name) => `${file}: ${name}`),
    );
    expect(missing).toEqual([]);
  });
});
