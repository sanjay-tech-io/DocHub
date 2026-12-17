import type { ErrorResponse } from '@docstore/shared';
import type { FastifyError, FastifyInstance, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

const CLIENT_ERRORS: Record<number, [code: string, message: string]> = {
  400: ['BAD_REQUEST', 'The request could not be understood.'],
  404: ['NOT_FOUND', 'Resource not found.'],
  413: ['PAYLOAD_TOO_LARGE', 'The request body is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'That content type is not supported.'],
  429: ['RATE_LIMITED', 'Too many requests. Try again shortly.'],
};

function body(
  request: FastifyRequest,
  code: string,
  message: string,
  details?: ErrorResponse['error']['details'],
): ErrorResponse {
  return { error: { code, message, requestId: request.id, ...(details ? { details } : {}) } };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof ZodError) {
      const details = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return reply
        .code(400)
        .send(body(request, 'VALIDATION_ERROR', 'The request is not valid.', details));
    }

    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(body(request, error.code, error.message));
    }

    const status = 'statusCode' in error ? (error.statusCode ?? 500) : 500;
    if (status >= 400 && status < 500) {
      const [code, message] = CLIENT_ERRORS[status] ?? [
        'REQUEST_REJECTED',
        'The request was rejected.',
      ];
      return reply.code(status).send(body(request, code, message));
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send(body(request, 'INTERNAL_ERROR', 'Something went wrong.'));
  });

  // Rate limited too, so that scanning for paths is throttled.
  app.setNotFoundHandler({ preHandler: app.rateLimit() }, (request, reply) =>
    reply.code(404).send(body(request, 'NOT_FOUND', 'Resource not found.')),
  );
}
