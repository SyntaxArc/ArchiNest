import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { BaseConfig } from '../../configs/base.config.js';
import type { FileConfigSection } from '../../configs/sections/file.section.js';
import { InvalidArgumentError, OutOfRangeError } from '../../models/errors/validation.errors.js';
import { DatetimeUtils } from './datetime/datetime.utils.js';

export class FileUtils {
  static createSecureLink(path: string, minutes?: number, fileConfig: FileConfigSection = BaseConfig.globalConfig().FILE): string {
    if (path === '') throw new InvalidArgumentError({ argument: 'path' });
    const expiryMinutes = minutes ?? fileConfig.DEFAULT_EXPIRY_MINUTES;
    if (!(expiryMinutes >= 1)) throw new OutOfRangeError({ fieldName: 'minutes' });
    if (fileConfig.SECRET_KEY === '') throw new InvalidArgumentError({ argument: 'SECRET_KEY' });
    const expiresAt = Math.floor(DatetimeUtils.getDatetimeAfterGivenDatetimeOrNow({ minutes: expiryMinutes }).getTime() / 1000);
    const hash = createHash('md5').update(`${expiresAt}${path} ${fileConfig.SECRET_KEY}`).digest('base64url');
    return `${path}?md5=${hash}&expires_at=${expiresAt}`;
  }

  static validateFileName(fileName: string, fileConfig: FileConfigSection = BaseConfig.globalConfig().FILE): boolean {
    if (fileConfig.ALLOWED_EXTENSIONS.length === 0) throw new InvalidArgumentError({ argument: 'allowedExtensions' });
    const extension = extname(fileName).slice(1).toLowerCase();
    const allowed = new Set(fileConfig.ALLOWED_EXTENSIONS.map((item) => item.replace(/^\.+/, '').toLowerCase()));
    return extension !== '' && allowed.has(extension);
  }
}
