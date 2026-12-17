import { z } from 'zod';

const origin = z
  .url({ protocol: /^https?$/ })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    error: 'must be an origin only: scheme, host and port, with no path or trailing slash',
  });

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  FRONTEND_ORIGIN: origin,
  // Reverse proxies whose X-Forwarded-For is believed: IPs, CIDR ranges or the names
  // "loopback", "linklocal", "uniquelocal". Empty means trust none.
  TRUST_PROXY: z.string().default(''),
  DATABASE_URL: postgresUrl,
  R2_ACCOUNT_ID: z.string().regex(/^[0-9a-f]{32}$/, 'must be the 32-character account id'),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'must be a valid bucket name'),
});

export type Env = z.infer<typeof envSchema>;

/** Validates the environment. The error names the bad variables but never their values. */
export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  return result.data;
}
