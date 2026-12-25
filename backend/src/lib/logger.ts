import { createRequire } from 'node:module';
import { pino, stdSerializers, type DestinationStream, type Logger } from 'pino';
import type { Env } from '../config/env.js';
import { scrub } from './scrub.js';

const SECRET_KEYS = [
  'password',
  'token',
  'accessToken',
  'secret',
  'authorization',
  'cookie',
  'signature',
  'email',
  'buyerEmail',
  'buyer_email',
  'apiKey',
  'accessKeyId',
  'secretAccessKey',
  'databaseUrl',
  'DATABASE_URL',
  'connectionString',
];

// pino-pretty is a development tool and is not installed in production images.
const resolvePrettyTransport = (): string => createRequire(import.meta.url).resolve('pino-pretty');

/** The pretty transport for local development, or undefined to log plain JSON. */
function prettyTarget(
  env: Pick<Env, 'NODE_ENV'> & Partial<Pick<Env, 'APP_ENVIRONMENT'>>,
  resolvePretty: () => string,
): string | undefined {
  if (env.NODE_ENV !== 'development' || env.APP_ENVIRONMENT === 'production') return undefined;
  try {
    return resolvePretty();
  } catch {
    return undefined;
  }
}

export function createLogger(
  env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'> & Partial<Pick<Env, 'APP_ENVIRONMENT'>>,
  destination?: DestinationStream,
  resolvePretty: () => string = resolvePrettyTransport,
): Logger {
  const options = {
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        ...SECRET_KEYS,
        ...SECRET_KEYS.map((key) => `*.${key}`),
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-razorpay-signature"]',
        '["set-cookie"]',
        '*["set-cookie"]',
        'res.headers["set-cookie"]',
      ],
      censor: '[redacted]',
    },
    serializers: {
      // Query strings can carry tokens, so only the path is logged.
      req: (req: { method: string; url: string; ip?: string }) => ({
        method: req.method,
        url: req.url.split('?')[0],
        ip: req.ip,
      }),
      err: (error: Error) => {
        const serialized = stdSerializers.err(error);
        return {
          type: serialized.type,
          message: scrub(serialized.message),
          stack: scrub(serialized.stack),
        };
      },
    },
  };

  if (destination) return pino(options, destination);
  const target = prettyTarget(env, resolvePretty);
  return target ? pino({ ...options, transport: { target } }) : pino(options);
}
