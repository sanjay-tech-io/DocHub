/**
 * Signed preview URLs and the cache lifetime of the responses that carry them.
 *
 * The redirect to a preview may be cached for PREVIEW_CACHE_SECONDS. A signature made at the
 * start of the current hour is valid for two hours, so a URL handed out at any moment still has
 * more than an hour left, always longer than the cached response that contains it. The same URL
 * is also returned all hour, which lets browsers and CDNs reuse the image.
 */
export const PREVIEW_CACHE_SECONDS = 300;
const BUCKET_SECONDS = 3_600;
export const SIGNED_URL_SECONDS = 2 * BUCKET_SECONDS;

export function previewSigning(now: Date): { signingDate: Date; expiresInSeconds: number } {
  const bucketStart = Math.floor(now.getTime() / 1000 / BUCKET_SECONDS) * BUCKET_SECONDS;
  return { signingDate: new Date(bucketStart * 1000), expiresInSeconds: SIGNED_URL_SECONDS };
}

/** Seconds a URL signed by previewSigning(now) is still valid at `now`. */
export function remainingValiditySeconds(now: Date): number {
  const { signingDate, expiresInSeconds } = previewSigning(now);
  return (signingDate.getTime() - now.getTime()) / 1000 + expiresInSeconds;
}

export const SAMPLE_URL_SECONDS = 120;
