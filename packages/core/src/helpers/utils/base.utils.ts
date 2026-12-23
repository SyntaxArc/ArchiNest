import {
  InvalidLandlineNumberError,
  InvalidNationalCodeError,
  InvalidPhoneNumberError,
} from '../../models/errors/validation.errors.js';

export class BaseUtils {
  static sanitizeIranianLandlineOrPhoneNumber(landlineOrPhoneNumber: string): string {
    let cleaned = landlineOrPhoneNumber.replace(/\P{Nd}/gu, '');
    if (cleaned.startsWith('0098')) cleaned = `0${cleaned.slice(4)}`;
    else if (cleaned.startsWith('98')) cleaned = `0${cleaned.slice(2)}`;
    return cleaned.length === 10 && cleaned.startsWith('9') ? `0${cleaned}` : cleaned;
  }

  static validateIranianPhoneNumber(phoneNumber: string): void {
    if (!/^09\p{Nd}{9}$/u.test(BaseUtils.sanitizeIranianLandlineOrPhoneNumber(phoneNumber))) {
      throw new InvalidPhoneNumberError({ phoneNumber });
    }
  }

  static validateIranianLandlineNumber(landlineNumber: string): void {
    if (!/^0\p{Nd}{2,4}\p{Nd}{7,8}$/u.test(BaseUtils.sanitizeIranianLandlineOrPhoneNumber(landlineNumber))) {
      throw new InvalidLandlineNumberError({ landlineNumber });
    }
  }

  static validateIranianNationalCodePattern(nationalCode: string): void {
    if (!/^[0-9]{10}$/.test(nationalCode) || new Set(nationalCode).size === 1) {
      throw new InvalidNationalCodeError({ nationalCode });
    }
    const digits = Array.from(nationalCode, Number);
    const sum = digits.slice(0, 9).reduce((total, digit, index) => total + digit * (10 - index), 0);
    const remainder = sum % 11;
    if ((remainder < 2 ? remainder : 11 - remainder) !== digits[9]) throw new InvalidNationalCodeError({ nationalCode });
  }
}
