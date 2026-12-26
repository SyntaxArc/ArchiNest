import { BaseError } from './base.error.js';
import type { ErrorOptions } from './base.error.js';

export class InvalidArgumentError extends BaseError {
  static override readonly code: string = 'INVALID_ARGUMENT';
  static override readonly httpStatus: number = 400;
  static override readonly grpcStatus: number = 3;
  static override readonly messageEn: string = 'Invalid argument provided: {argument}';
  static override readonly messageFa: string = 'پارامتر ورودی نامعتبر است: {argument}';
}

export class InvalidFormatError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_FORMAT';
  static override readonly messageEn: string = 'Invalid data format';
  static override readonly messageFa: string = 'فرمت داده نامعتبر است';
}

export class InvalidEmailError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_EMAIL';
  static override readonly messageEn: string = 'Invalid email format: {email}';
  static override readonly messageFa: string = 'فرمت ایمیل نامعتبر است: {email}';
}

export class InvalidPhoneNumberError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_PHONE';
  static override readonly messageEn: string = 'Invalid Iranian phone number: {phoneNumber}';
  static override readonly messageFa: string = 'شماره تلفن همراه ایران نامعتبر است: {phoneNumber}';
}

export class InvalidLandlineNumberError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_LANDLINE';
  static override readonly messageEn: string = 'Invalid Iranian landline number: {landlineNumber}';
  static override readonly messageFa: string = 'شماره تلفن ثابت ایران نامعتبر است: {landlineNumber}';
}

export class InvalidNationalCodeError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_NATIONAL_CODE';
  static override readonly messageEn: string = 'Invalid national code format: {nationalCode}';
  static override readonly messageFa: string = 'فرمت کد ملی وارد شده اشتباه است: {nationalCode}';
}

export class InvalidPasswordError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_PASSWORD';
  static override readonly messageEn: string = 'Password does not meet the security requirements';
  static override readonly messageFa: string = 'رمز عبور الزامات امنیتی را برآورده نمی‌کند.';

  constructor(requirements: readonly string[], options?: ErrorOptions) {
    super({ requirements }, options);
  }
}

export class InvalidDateError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_DATE';
  static override readonly messageEn: string = 'Invalid date format';
  static override readonly messageFa: string = 'فرمت تاریخ نامعتبر است';
}

export class InvalidUrlError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_URL';
  static override readonly messageEn: string = 'Invalid URL format: {url}';
  static override readonly messageFa: string = 'فرمت URL نامعتبر است: {url}';
}

export class InvalidIpError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_IP';
  static override readonly messageEn: string = 'Invalid IP address format: {ip}';
  static override readonly messageFa: string = 'فرمت آدرس IP نامعتبر است: {ip}';
}

export class InvalidJsonError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_JSON';
  static override readonly messageEn: string = 'Invalid JSON format';
  static override readonly messageFa: string = 'فرمت JSON نامعتبر است';
}

export class InvalidTimestampError extends InvalidArgumentError {
  static override readonly code: string = 'INVALID_TIMESTAMP';
  static override readonly messageEn: string = 'Invalid timestamp format';
  static override readonly messageFa: string = 'فرمت زمان نامعتبر است';
}

export class OutOfRangeError extends InvalidArgumentError {
  static override readonly grpcStatus: number = 11;
  static override readonly code: string = 'OUT_OF_RANGE';
  static override readonly messageEn: string = 'Value is out of acceptable range';
  static override readonly messageFa: string = 'مقدار خارج از محدوده مجاز است.';
}

export class RequestValidationError extends InvalidArgumentError {
  static override readonly code: string = 'VALIDATION_ERROR';
  static override readonly httpStatus: number = 422;
  static override readonly messageEn: string = 'Request validation failed';
  static override readonly messageFa: string = 'خطای اعتبارسنجی';
}
