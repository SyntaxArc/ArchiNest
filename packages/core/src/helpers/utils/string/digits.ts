const PERSIAN_DIGITS = '\u06f0\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6\u06f7\u06f8\u06f9\u060c';
const ENGLISH_DIGITS = '0123456789,';

export function toPersianDigits(text: string): string {
  return text.replace(/[0-9,]/g, (character) => PERSIAN_DIGITS.charAt(ENGLISH_DIGITS.indexOf(character)));
}

export function toEnglishDigits(text: string): string {
  return text.replace(/[\u06f0-\u06f9\u0660-\u0669]/g, (character) => String(character.charCodeAt(0) & 0xf));
}
