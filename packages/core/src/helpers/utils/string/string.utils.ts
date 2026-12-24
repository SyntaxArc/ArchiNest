import { toEnglishDigits, toPersianDigits } from './digits.js';
import { ARABIC_VOWELS, PERSIAN_LETTERS, PUNCTUATION, PUNCTUATION_TO_SPACE } from './string.constants.js';

export interface NormalizePersianTextOptions {
  removeVowels?: boolean;
  normalizePunctuation?: boolean;
  normalizeNumbers?: boolean;
  normalizePersianChars?: boolean;
  maskUrls?: boolean;
  maskEmails?: boolean;
  maskPhones?: boolean;
  maskCurrencies?: boolean;
  maskAllNumbers?: boolean;
  removeEmojis?: boolean;
  urlMask?: string;
  emailMask?: string;
  phoneMask?: string;
  currencyMask?: string;
  numberMask?: string;
  cleanSpacing?: boolean;
  removePunctuation?: boolean;
  normalizePunctuationSpacing?: boolean;
  keepZwnj?: boolean;
}

type Replacement = readonly [RegExp, string];

function translationTable(groups: readonly (readonly [string, string])[]): ReadonlyMap<string, string> {
  return new Map(groups.flatMap(([target, sources]) => Array.from(sources, (source) => [source, target] as const)));
}

const LETTERS = translationTable(PERSIAN_LETTERS);
const PUNCTUATION_MAP = translationTable(PUNCTUATION);
const VOWELS = new Set(ARABIC_VOWELS);
const MARKS = new Set(PUNCTUATION_TO_SPACE);

const PERSIAN = '\\u0600-\\u06ff\\ufb50-\\ufdff\\ufe70-\\ufeff';

const ASCII_PUNCTUATION: readonly Replacement[] = [
  [new RegExp(`(?<=[${PERSIAN}]),|,(?=\\s*[${PERSIAN}])`, 'g'), '\u060c'],
  [new RegExp(`(?<=[${PERSIAN}\\u061f])\\?`, 'g'), '\u061f'],
  [new RegExp(`(?<=[${PERSIAN}\\u061b]);`, 'g'), '\u061b'],
  [new RegExp(`(?<=[${PERSIAN}])%`, 'g'), '\u066a'],
  [new RegExp(`(?<=[${PERSIAN}])_(?=[${PERSIAN}])`, 'g'), '\u0640'],
];

const SPACING: readonly Replacement[] = [
  [/ +/g, ' '],
  [/\n\n+/g, '\n'],
  [/ ?\.\.\./g, ' \u2026'],
];

const AFTER = ['.', ':', '!', '\u060c', '\u061b', '\u061f', '\u00bb', '\\]', ')', '}'];
const AFTER_CLASS = AFTER.join('');
const BEFORE_CLASS = '\u00ab\\[({';

const PUNCTUATION_SPACING: readonly Replacement[] = [
  [new RegExp(` ([${AFTER_CLASS}])`, 'gu'), '$1'],
  [new RegExp(`([${BEFORE_CLASS}]) `, 'gu'), '$1'],
  [new RegExp(`(?<![A-Za-z0-9])([${AFTER.slice(0, 2).join('')}])([^ ${AFTER_CLASS}\\p{Nd}])`, 'gu'), '$1 $2'],
  [new RegExp(`([${AFTER.slice(2).join('')}])([^ ${AFTER_CLASS}])`, 'gu'), '$1 $2'],
  [new RegExp(`([^ ${BEFORE_CLASS}])([${BEFORE_CLASS}])`, 'gu'), '$1 $2'],
];

const EMOJI =
  /[\u{1f600}-\u{1f64f}\u{1f300}-\u{1f5ff}\u{1f680}-\u{1f6ff}\u{1f1e0}-\u{1f1ff}\u{1f900}-\u{1f9ff}\u{1fa00}-\u{1fa6f}\u{2600}-\u{26ff}\u{2700}-\u{27bf}\u{2190}-\u{21ff}]+/gu;

function translate(text: string, map: (character: string) => string): string {
  return Array.from(text, map).join('');
}

function replaceAll(text: string, replacements: readonly Replacement[]): string {
  return replacements.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

function masked(text: string, pattern: RegExp, mask: string): string {
  return text.replace(pattern, () => ` ${mask} `);
}

export class StringUtils {
  static removeArabicVowels(text: string): string {
    return translate(text, (character) => (VOWELS.has(character) ? '' : character));
  }

  static normalizePersianChars(text: string): string {
    return translate(text, (character) => LETTERS.get(character) ?? character);
  }

  static normalizePunctuation(text: string): string {
    return translate(replaceAll(text, ASCII_PUNCTUATION), (character) => PUNCTUATION_MAP.get(character) ?? character);
  }

  static normalizeNumbers(text: string): string {
    return toEnglishDigits(text);
  }

  static cleanSpacing(text: string, options: { keepZwnj?: boolean } = {}): string {
    const joined = options.keepZwnj === true ? text : text.replaceAll('\u200c', ' ');
    return replaceAll(joined.replaceAll('\u00a0', ' '), SPACING);
  }

  static normalizePunctuationSpacing(text: string): string {
    return replaceAll(text, PUNCTUATION_SPACING);
  }

  static removePunctuationMarks(text: string): string {
    return translate(text, (character) => (MARKS.has(character) ? ' ' : character));
  }

  static maskUrls(text: string, mask?: string): string {
    return masked(text, /https?:\/\/\S+|www\.\S+/g, mask || 'MASK_URL');
  }

  static maskEmails(text: string, mask?: string): string {
    return masked(text, /\S+@\S+\.\S+/g, mask || 'MASK_EMAIL');
  }

  static maskPhones(text: string, mask?: string): string {
    return masked(text, /(?:\+98|0)?(?:\p{Nd}{3}\s*?\p{Nd}{3}\s*?\p{Nd}{4})/gu, mask || 'MASK_PHONE');
  }

  static convertEnglishNumberToPersian(text: string): string {
    return toPersianDigits(text);
  }

  static convertNumbersToEnglish(text: string): string {
    return toEnglishDigits(text);
  }

  static convertAdd3digitDelimiter(value: unknown): string {
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isInteger(value))) {
      return value.toLocaleString('en-US');
    }
    return String(value);
  }

  static removeEmoji(text: string): string {
    return text.replace(EMOJI, '');
  }

  static replaceCurrenciesWithMask(text: string, mask?: string): string {
    return masked(text, /(z\u0142|\u00a3|\$|\u20a1|\u20a6|\u00a5|\u20a9|\u20aa|\u20ab|\u20ac|\u20b1|\u20b2|\u20b4|\u20b9|\ufdfc)+/g, mask || 'MASK_CURRENCIES');
  }

  static replaceNumbersWithMask(text: string, mask?: string): string {
    return masked(text, /[0-9]+/g, mask || 'MASK_NUMBERS');
  }

  static isStringNoneOrEmpty(text: string | null | undefined): boolean {
    return text === null || text === undefined || text.trim() === '';
  }

  static normalizePersianText(text: string, options: NormalizePersianTextOptions = {}): string {
    if (text === '') return text;
    let result = options.removeEmojis === true ? StringUtils.removeEmoji(text) : text;
    if (options.removeVowels !== false) result = StringUtils.removeArabicVowels(result);
    if (options.normalizePersianChars !== false) result = StringUtils.normalizePersianChars(result);
    if (options.normalizePunctuation !== false) result = StringUtils.normalizePunctuation(result);
    if (options.removePunctuation === true) result = StringUtils.removePunctuationMarks(result);
    if (options.normalizeNumbers !== false) result = StringUtils.normalizeNumbers(result);
    if (options.maskUrls === true) result = StringUtils.maskUrls(result, options.urlMask);
    if (options.maskEmails === true) result = StringUtils.maskEmails(result, options.emailMask);
    if (options.maskPhones === true) result = StringUtils.maskPhones(result, options.phoneMask);
    if (options.maskCurrencies === true) result = StringUtils.replaceCurrenciesWithMask(result, options.currencyMask);
    if (options.maskAllNumbers === true) result = StringUtils.replaceNumbersWithMask(result, options.numberMask);
    if (options.cleanSpacing !== false) result = StringUtils.cleanSpacing(result, { keepZwnj: options.keepZwnj === true });
    if (options.normalizePunctuationSpacing === true) result = StringUtils.normalizePunctuationSpacing(result);
    return result.trim();
  }

  static snakeToCamelCase(text: string): string {
    if (StringUtils.isStringNoneOrEmpty(text)) return text;
    const [first = '', ...rest] = text.split('_');
    return first + rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('');
  }

  static camelToSnakeCase(text: string): string {
    if (StringUtils.isStringNoneOrEmpty(text)) return text;
    return text
      .replace(/(.)([A-Z][a-z]+)/g, '$1_$2')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase();
  }
}
