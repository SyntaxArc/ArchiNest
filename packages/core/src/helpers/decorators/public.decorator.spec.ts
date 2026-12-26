import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { Public, PublicMetadata } from './public.decorator.js';

@Public()
class OpenController {
  list(this: void): string {
    return 'open';
  }
}

class MixedController {
  @Public()
  open(this: void): string {
    return 'open';
  }

  closed(this: void): string {
    return 'closed';
  }
}

describe('Public', () => {
  const reflector = new Reflector();

  it('marks a class', () => {
    expect(reflector.get(PublicMetadata, OpenController)).toBe(true);
  });

  it('marks one handler and leaves the others', () => {
    expect(reflector.get(PublicMetadata, MixedController.prototype.open)).toBe(true);
    expect(reflector.get(PublicMetadata, MixedController.prototype.closed)).toBeUndefined();
  });

  it('lets a guard prefer the handler over the class', () => {
    const targets = [MixedController.prototype.closed, MixedController];

    expect(reflector.getAllAndOverride(PublicMetadata, targets)).toBeUndefined();
    expect(reflector.getAllAndOverride(PublicMetadata, [OpenController.prototype.list, OpenController])).toBe(true);
  });
});
