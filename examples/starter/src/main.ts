import '@archinest/observability/register';
import 'reflect-metadata';
import { AppUtils } from '@archinest/core';
import { AppModule } from './app.module.js';

const app = await AppUtils.createHttpApp(AppModule);
await AppUtils.listen(app);
