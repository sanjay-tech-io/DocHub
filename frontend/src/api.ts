import { healthResponseSchema, type HealthResponse } from '@docstore/shared';

const configured = import.meta.env['VITE_API_URL'] as string | undefined;
if (import.meta.env.PROD && !configured) throw new Error('VITE_API_URL must be set at build time');

export const API_URL = configured ?? 'http://localhost:3000';

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_URL}/health`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  });
  if (!response.ok) throw new Error(`health check returned ${response.status}`);
  return healthResponseSchema.parse(await response.json());
}
