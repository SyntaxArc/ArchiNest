import { AppConfig } from '@/configs/app.config.js';

export const driver = AppConfig.load().PERSISTENCE.DRIVER;
