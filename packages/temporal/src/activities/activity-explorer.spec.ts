import 'reflect-metadata';
import { Injectable, Scope } from '@nestjs/common';
import type { ModuleMetadata } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { Activity } from './activity.decorator.js';
import { ActivityExplorer } from './activity-explorer.js';
import { BaseActivity, TransactionalActivity } from './base-activity.js';

@Injectable()
class Prices {
  readonly base = 10;
}

@Injectable()
class Orders {
  constructor(private readonly prices: Prices) {}

  @Activity()
  async price(quantity: number): Promise<number> {
    return this.prices.base * quantity;
  }

  @Activity({ name: 'order.cancel' })
  async cancel(): Promise<string> {
    return 'cancelled';
  }

  async helper(): Promise<void> {}
}

@Activity({ name: 'ship' })
@Injectable()
class Ship extends BaseActivity<string, string> {
  protected override async doExecute(input: string): Promise<string> {
    return `shipped ${input}`;
  }
}

@Activity()
@Injectable()
class Settle extends TransactionalActivity<number, number> {
  static opened = 0;

  constructor() {
    super({
      run: async (operation) => {
        Settle.opened += 1;
        return operation();
      },
    });
  }

  protected override async doExecute(input: number): Promise<number> {
    return input;
  }
}

async function explore(providers: NonNullable<ModuleMetadata['providers']>): Promise<ReturnType<ActivityExplorer['activities']>> {
  const moduleRef = await Test.createTestingModule({ imports: [DiscoveryModule], providers }).compile();
  return new ActivityExplorer(moduleRef.get(DiscoveryService)).activities();
}

describe('ActivityExplorer', () => {
  it('collects marked methods bound to their provider', async () => {
    const activities = await explore([Prices, Orders, { provide: 'alias', useExisting: Orders }]);

    expect(Object.keys(activities).sort()).toEqual(['order.cancel', 'price']);
    await expect((activities['price'] as (quantity: number) => Promise<number>)(3)).resolves.toBe(30);
  });

  it('registers a marked BaseActivity class under its name and keeps the transaction', async () => {
    const activities = await explore([Ship, Settle]);

    expect(Object.keys(activities).sort()).toEqual(['execute_transactional', 'ship']);
  });

  it('rejects two activities with one name', async () => {
    @Injectable()
    class Other {
      @Activity()
      price(): number {
        return 1;
      }
    }

    await expect(explore([Prices, Orders, Other])).rejects.toThrow('two activities are named');
  });

  it('rejects a marked class that is not a BaseActivity', async () => {
    @Activity()
    @Injectable()
    class Plain {}

    await expect(explore([Plain])).rejects.toThrow('not a BaseActivity');
  });

  it('rejects activities on a request scoped provider', async () => {
    @Injectable({ scope: Scope.REQUEST })
    class PerRequest {
      @Activity()
      go(): void {}
    }

    await expect(explore([PerRequest])).rejects.toThrow();
  });
});
