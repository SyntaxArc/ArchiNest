import { describe, expect, it } from 'vitest';
import { BusinessRuleViolationError, InternalError, InvalidPhoneNumberError, NotFoundError } from '../../models/errors/index.js';
import { LanguageType } from '../../models/types/language.type.js';
import { errorMessageFor, localizeError } from './localization.js';

class OrderAlreadyShippedError extends BusinessRuleViolationError {
  static override readonly code: string = 'ORDER_ALREADY_SHIPPED';
  static override readonly messageEn: string = 'Order {orderNumber} has already shipped';
  static override readonly messageFa: string = 'سفارش {orderNumber} ارسال شده است';
}

class OrderOnHoldError extends BusinessRuleViolationError {
  static override readonly code: string = 'ORDER_ON_HOLD';
  static override readonly messageEn: string = 'The order is on hold';
}

describe('errorMessageFor', () => {
  it('reads the message of a class in either language', () => {
    expect(errorMessageFor(InternalError, LanguageType.En)).toBe(InternalError.messageEn);
    expect(errorMessageFor(InternalError, LanguageType.Fa)).toBe(InternalError.messageFa);
  });

  it('leaves out a value the class message names', () => {
    expect(errorMessageFor(NotFoundError, LanguageType.En)).toBe('Requested resource not found');
    expect(errorMessageFor(NotFoundError, LanguageType.Fa)).toBe('منبع درخواستی یافت نشد');
  });
});

describe('localizeError', () => {
  it('answers in English with the message of the error', () => {
    expect(localizeError(new NotFoundError({ resourceType: 'user' }), LanguageType.En)).toBe('Requested resource not found: user');
    expect(localizeError(new NotFoundError(undefined, { message: 'No such user' }), LanguageType.En)).toBe('No such user');
  });

  it('fills the Persian message with the details in Persian digits', () => {
    const error = new InvalidPhoneNumberError({ phoneNumber: '09123456789' });

    expect(localizeError(error, LanguageType.Fa)).toBe('شماره تلفن همراه ایران نامعتبر است: ۰۹۱۲۳۴۵۶۷۸۹');
  });

  it('uses the Persian message an application error declares', () => {
    const error = new OrderAlreadyShippedError({ orderNumber: 42 });

    expect(error.message).toBe('Order 42 has already shipped');
    expect(localizeError(error, LanguageType.Fa)).toBe('سفارش ۴۲ ارسال شده است');
  });

  it('falls back to the Persian message of the parent class', () => {
    expect(localizeError(new OrderOnHoldError(), LanguageType.Fa)).toBe(BusinessRuleViolationError.messageFa);
  });
});
