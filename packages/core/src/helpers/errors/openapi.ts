import type { BaseError, ErrorDetails, ErrorOptions } from '../../models/errors/base.error.js';
import { fillMessage } from '../../models/errors/message-template.js';

export type ErrorClass = (abstract new (details?: ErrorDetails, options?: ErrorOptions) => BaseError) & {
  readonly code: string;
  readonly httpStatus: number;
  readonly defaultMessage: string;
};

export type OpenApiSchema = Record<string, unknown>;

export interface OpenApiErrorResponse {
  description: string;
  content: { 'application/json': { schema: OpenApiSchema } };
}

function text(example: string, description: string): OpenApiSchema {
  return { type: 'string', example, description };
}

const DETAIL_PROPERTIES: Readonly<Record<string, Record<string, OpenApiSchema>>> = {
  InvalidPhoneNumberError: { phoneNumber: text('1234567890', 'The invalid phone number') },
  InvalidLandlineNumberError: { landlineNumber: text('02112345678', 'The invalid landline number') },
  NotFoundError: { resourceType: text('user', 'Type of resource that was not found') },
  AlreadyExistsError: { resourceType: text('user', 'Type of resource that already exists') },
  InvalidNationalCodeError: { nationalCode: text('1234567890', 'The invalid national code') },
  InvalidArgumentError: { argument: text('mobileNumber', 'Argument that was invalid') },
};

const VALIDATION_DETAILS: Record<string, OpenApiSchema> = {
  validationErrors: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        field: text('email', 'Field name that failed validation'),
        message: text('email must be an email', 'Validation error message'),
        type: text('isEmail', 'Failed constraint'),
      },
    },
  },
  errorCount: { type: 'integer', example: 1 },
};

function response(
  status: number,
  code: string,
  message: string,
  details: Record<string, OpenApiSchema> | undefined,
): OpenApiErrorResponse {
  const properties: Record<string, OpenApiSchema> = {
    statusCode: { type: 'integer', example: status, description: 'HTTP status code' },
    code: text(code, 'Error code identifier'),
    message: text(message, 'Error message'),
  };
  if (details !== undefined) properties['details'] = { type: 'object', properties: details };
  return {
    description: message,
    content: {
      'application/json': {
        schema: { type: 'object', properties, required: ['statusCode', 'code', 'message'] },
      },
    },
  };
}

export function getNestExceptionResponses(errors: readonly ErrorClass[]): Record<number, OpenApiErrorResponse> {
  const responses: Record<number, OpenApiErrorResponse> = {
    422: response(422, 'VALIDATION_ERROR', 'Request validation failed', VALIDATION_DETAILS),
  };
  for (const error of errors) {
    const isInternal = error.httpStatus >= 500;
    responses[error.httpStatus] = response(
      error.httpStatus,
      error.code,
      isInternal ? 'Internal server error' : fillMessage(error.defaultMessage),
      isInternal ? undefined : DETAIL_PROPERTIES[error.name],
    );
  }
  return responses;
}
