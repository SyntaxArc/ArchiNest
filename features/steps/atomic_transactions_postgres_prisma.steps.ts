import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import { prismaDriver } from '../support/postgres-driver.js';
import { bootPrismaHarness } from '../support/postgres-prisma-app.js';
import type { PrismaHarness, PrismaModuleStyle } from '../support/postgres-prisma-app.js';
import type { ScenarioContext } from '../support/world.js';

export async function startPrisma(world: ScenarioContext, style: PrismaModuleStyle): Promise<PrismaHarness> {
  const harness = await bootPrismaHarness(style);
  world.store('prisma', harness);
  world.store('driver', prismaDriver(harness));
  world.onCleanup(async () => {
    await harness.app.close();
  });
  return harness;
}

export function prisma(world: ScenarioContext): PrismaHarness {
  return world.require<PrismaHarness>('prisma');
}

Given('the Prisma application database is initialized', async function (this: ScenarioContext) {
  await startPrisma(this, 'forRoot');
});

Given('the Prisma application database is initialized through {word}', async function (this: ScenarioContext, style: string) {
  await startPrisma(this, style as PrismaModuleStyle);
});

Then('the PrismaClientRef token should expose the same client', function (this: ScenarioContext) {
  const harness = prisma(this);
  assert.equal(harness.clientRef, harness.client);
});
