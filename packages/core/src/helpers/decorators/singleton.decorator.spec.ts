import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ClassDeprecationWarning } from './deprecation.decorators.js';
import { Singleton } from './singleton.decorator.js';

@Injectable()
class Clock {
  readonly zone = 'UTC';
}

@Singleton()
@Injectable()
class Settings {
  constructor(readonly clock: Clock) {}
}

@Injectable()
@Singleton()
class Registry {
  constructor(readonly clock: Clock) {}
}

@ClassDeprecationWarning('use Settings')
@Injectable()
class OldSettings {
  constructor(readonly clock: Clock) {}
}

describe('class decorators on Nest providers', () => {
  it('keep the constructor metadata that injection needs', async () => {
    const moduleRef = await Test.createTestingModule({ providers: [Clock, Settings, Registry, OldSettings] }).compile();

    for (const provider of [Settings, Registry, OldSettings]) {
      expect(moduleRef.get<{ clock: Clock }>(provider).clock.zone).toBe('UTC');
    }
    expect(Settings.name).toBe('Settings');
  });
});
