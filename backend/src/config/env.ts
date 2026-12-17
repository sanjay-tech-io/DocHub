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
  // Optional PEM file of the Supabase CA certificate, relative to the repository root.
  // Without it the operating system's trusted CAs are used. Verification is always on.
  DATABASE_CA_PATH: z.string().min(1).optional(),
  // Supabase Storage through its S3-compatible endpoint. Backend access only.
  SUPABASE_S3_ENDPOINT: z.url({ protocol: /^https$/ }),
  SUPABASE_S3_REGION: z.string().min(1),
  SUPABASE_S3_ACCESS_KEY_ID: z.string().min(1),
  SUPABASE_S3_SECRET_ACCESS_KEY: z.string().min(1),
  STORAGE_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'must be a valid bucket name'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1).max(52_428_800).default(52_428_800),
  // Which deployment this is. Written into a marker object in the bucket; the server refuses
  // to start against a bucket marked for a different environment. Use one bucket per environment.
  APP_ENVIRONMENT: z.enum(['development', 'production']),
  // Single admin. Create the hash with `npm run admin:hash-password`.
  ADMIN_PASSWORD_HASH: z
    .string()
    .regex(/^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/, {
      error: 'must be a hash made by `npm run admin:hash-password`',
    }),
  // Derives the CSRF token. Random, at least 32 characters.
  SESSION_SECRET: z.string().min(32),
  // Number of proxies that append to X-Forwarded-For before the request reaches the app,
  // counted from the right. Admin calls go Vercel -> Render (2); public calls go straight
  // to Render (1). Only used when TRUST_PROXY is set.
  ADMIN_IP_HOPS: z.coerce.number().int().min(1).max(5).default(2),
  PUBLIC_IP_HOPS: z.coerce.number().int().min(1).max(5).default(1),
  // Path of the LibreOffice binary. The Docker image has it on the PATH.
  SOFFICE_PATH: z.string().min(1).default('soffice'),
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
