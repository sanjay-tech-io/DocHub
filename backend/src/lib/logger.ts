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
];

export function createLogger(
  env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>,
  destination?: DestinationStream,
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
  if (env.NODE_ENV === 'development') {
    return pino({ ...options, transport: { target: 'pino-pretty' } });
  }
  return pino(options);
}
