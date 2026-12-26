import type { CustomDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const PublicMetadata = Reflector.createDecorator<boolean>({ key: 'archinest:public' });

export const Public = (): CustomDecorator => PublicMetadata(true);
