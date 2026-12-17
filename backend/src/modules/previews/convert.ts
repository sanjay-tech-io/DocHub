import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Converter = (input: Buffer, extension: string) => Promise<Buffer>;

export class ConversionError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

/**
 * LibreOffice settings for an untrusted file: macros off at the highest security level, and
 * links to other files never refreshed. Written into a throwaway profile for every conversion.
 */
export const PROFILE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="ShowTipOfTheDay" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
`;

const SAFE_EXTENSION = /^[a-z0-9]{1,5}$/;

/** Converts with headless LibreOffice, one file at a time, in a temporary folder, with a time limit. */
export function createLibreOfficeConverter(options: {
  sofficePath: string;
  timeoutMs: number;
}): Converter {
  return async (input, extension) => {
    if (!SAFE_EXTENSION.test(extension)) throw new ConversionError('Unsupported file type.', true);
    const dir = await mkdtemp(join(tmpdir(), 'docstore-convert-'));
    try {
      const profile = join(dir, 'profile');
      await mkdir(join(profile, 'user'), { recursive: true });
      await writeFile(join(profile, 'user', 'registrymodifications.xcu'), PROFILE_SETTINGS);
      const source = join(dir, `input.${extension}`);
      await writeFile(source, input);

      await run(
        options.sofficePath,
        [
          `-env:UserInstallation=file://${profile.replaceAll('\\', '/')}`,
          '--headless',
          '--invisible',
          '--norestore',
          '--nolockcheck',
          '--nodefault',
          '--nologo',
          '--nofirststartwizard',
          '--convert-to',
          'pdf',
          '--outdir',
          dir,
          source,
        ],
        dir,
        options.timeoutMs,
      );
      try {
        return await readFile(join(dir, 'input.pdf'));
      } catch {
        throw new ConversionError('The file could not be converted to PDF.', true);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}

function run(command: string, args: string[], home: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: home,
      stdio: 'ignore',
      // Own process group, so the helper processes LibreOffice starts die with it.
      detached: process.platform !== 'win32',
      env: { PATH: process.env['PATH'] ?? '', HOME: home, LANG: 'C.UTF-8' },
    });
    const timer = setTimeout(() => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        // Already gone.
      }
      reject(new ConversionError('Converting the file took too long.', false));
    }, timeoutMs);
    child.once('error', () => {
      clearTimeout(timer);
      reject(new ConversionError('The converter is not available.', false));
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new ConversionError('The file could not be converted to PDF.', true));
    });
  });
}
