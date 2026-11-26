import { BaseError } from './base.error.js';
import type { ErrorOptions } from './base.error.js';

export class InvalidArgumentError extends BaseError {
  static override readonly code: string = 'INVALID_ARGUMENT';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid argument provided';
}

export class InvalidFormatError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_FORMAT';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid data format';
}

export class InvalidEmailError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_EMAIL';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid email format';
}

export class InvalidPhoneNumberError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_PHONE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid Iranian phone number';
}

export class InvalidLandlineNumberError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_LANDLINE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid Iranian landline number';
}

export class InvalidNationalCodeError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_NATIONAL_CODE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid national code format';
}

export class InvalidPasswordError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_PASSWORD';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Password does not meet the security requirements';

  constructor(requirements: readonly string[], options?: ErrorOptions) {
    super({ requirements }, options);
  }
}

export class InvalidDateError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_DATE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid date format';
}

export class InvalidUrlError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_URL';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid URL format';
}

export class InvalidIpError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_IP';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid IP address format';
}

export class InvalidJsonError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_JSON';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid JSON format';
}

export class InvalidTimestampError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_TIMESTAMP';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Invalid timestamp format';
}

export class OutOfRangeError extends InvalidArgumentError {
  static override readonly code: string = 'OUT_OF_RANGE';
  static override readonly httpStatus: number = 400;
  static override readonly defaultMessage: string = 'Value is out of acceptable range';
}
