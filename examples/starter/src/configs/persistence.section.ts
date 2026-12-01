import { buildConfig } from '@archinest/core';
import type { EnvSource } from '@archinest/core';

export enum PersistenceDriver {
  Prisma = 'prisma',
  TypeOrm = 'typeorm',
}

export class PersistenceConfigSection {
  DRIVER: string = PersistenceDriver.Prisma;

  validate(): string[] {
    const allowed: string[] = Object.values(PersistenceDriver);
    return allowed.includes(this.DRIVER)
      ? []
      : [`PERSISTENCE__DRIVER must be one of ${allowed.join(', ')}`];
  }

  get driver(): PersistenceDriver {
    return this.DRIVER === String(PersistenceDriver.TypeOrm) ? PersistenceDriver.TypeOrm : PersistenceDriver.Prisma;
  }
}

class PersistenceSelection {
  PERSISTENCE = new PersistenceConfigSection();

  customize(): void {}
}

export function selectPersistenceDriver(env?: EnvSource): PersistenceDriver {
  return buildConfig(PersistenceSelection, env).PERSISTENCE.driver;
}
