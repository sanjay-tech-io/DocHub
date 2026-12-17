import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

export interface RenderOutcomeOk {
  ok: true;
  pageCount: number;
  webp: Buffer;
  width: number;
  height: number;
}
export type RenderOutcome = RenderOutcomeOk | { ok: false; permanent: boolean; reason: string };

export type Renderer = (kind: 'pdf' | 'image', bytes: Buffer) => Promise<RenderOutcome>;

const compiled = new URL('./render.worker.js', import.meta.url);
// Under tsx or vitest only the TypeScript file exists; Node runs it directly.
const workerUrl = existsSync(compiled) ? compiled : new URL('./render.worker.ts', import.meta.url);

export function createWorkerRenderer(options: { timeoutMs: number; maxHeapMb: number }): Renderer {
  return (kind, bytes) =>
    new Promise<RenderOutcome>((resolve) => {
      const worker = new Worker(workerUrl, {
        workerData: { kind, bytes },
        resourceLimits: { maxOldGenerationSizeMb: options.maxHeapMb },
      });
      let settled = false;
      const finish = (outcome: RenderOutcome): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        resolve(outcome);
      };
      // A file that makes rendering hang or use too much memory is a failure of that file.
      const timer = setTimeout(() => {
        finish({ ok: false, permanent: false, reason: 'Rendering took too long.' });
      }, options.timeoutMs);
      worker.once(
        'message',
        (message: { ok: boolean; webp?: Uint8Array } & Record<string, unknown>) => {
          if (message.ok && message.webp) {
            finish({ ...(message as unknown as RenderOutcomeOk), webp: Buffer.from(message.webp) });
          } else finish(message as unknown as RenderOutcome);
        },
      );
      worker.once('error', () => {
        finish({ ok: false, permanent: false, reason: 'Rendering ran out of memory or crashed.' });
      });
      worker.once('exit', () => {
        finish({ ok: false, permanent: false, reason: 'Rendering stopped unexpectedly.' });
      });
    });
}
