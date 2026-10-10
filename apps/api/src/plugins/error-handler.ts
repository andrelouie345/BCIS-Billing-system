import { FastifyInstance, FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { ERROR_CODES, ErrorCode } from '@bcis/shared';

export function setupErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) => {
    request.log.error({ err: error, reqId: request.id }, 'API Request Error');

    // Handle Zod Validation Errors
    if (error instanceof ZodError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Input validation failed',
          details: error.flatten(),
        },
      });
    }

    // Handle Fastify standard validation errors
    if ('validation' in error && error.validation) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: error.message,
          details: error.validation,
        },
      });
    }

    const statusCode = 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;

    let errorCode: ErrorCode = ERROR_CODES.INTERNAL_SERVER_ERROR;
    if (statusCode === 400) errorCode = ERROR_CODES.BAD_REQUEST;
    if (statusCode === 401) errorCode = ERROR_CODES.UNAUTHORIZED;
    if (statusCode === 403) errorCode = ERROR_CODES.FORBIDDEN;
    if (statusCode === 404) errorCode = ERROR_CODES.NOT_FOUND;
    if (statusCode === 409) errorCode = ERROR_CODES.CONFLICT;

    return reply.status(statusCode).send({
      success: false,
      error: {
        code: errorCode,
        message: statusCode === 500 ? 'An unexpected internal error occurred.' : error.message,
      },
    });
  });
}
