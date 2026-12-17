import { S3Client } from '@aws-sdk/client-s3';
import type { Env } from '../config/env.js';

type StorageEnv = Pick<
  Env,
  | 'SUPABASE_S3_ENDPOINT'
  | 'SUPABASE_S3_REGION'
  | 'SUPABASE_S3_ACCESS_KEY_ID'
  | 'SUPABASE_S3_SECRET_ACCESS_KEY'
>;

/** S3 client for the private Supabase Storage bucket. These keys bypass RLS: backend only. */
export function createStorageClient(env: StorageEnv): S3Client {
  return new S3Client({
    region: env.SUPABASE_S3_REGION,
    endpoint: env.SUPABASE_S3_ENDPOINT,
    // Supabase's S3 endpoint expects path-style requests.
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.SUPABASE_S3_ACCESS_KEY_ID,
      secretAccessKey: env.SUPABASE_S3_SECRET_ACCESS_KEY,
    },
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}
