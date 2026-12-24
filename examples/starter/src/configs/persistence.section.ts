export enum PersistenceDriver {
  Prisma = 'prisma',
  TypeOrm = 'typeorm',
}

export class PersistenceConfigSection {
  DRIVER: PersistenceDriver = PersistenceDriver.Prisma;

  validate(): string[] {
    const allowed: string[] = Object.values(PersistenceDriver);
    return allowed.includes(this.DRIVER) ? [] : [`PERSISTENCE__DRIVER must be one of ${allowed.join(', ')}`];
  }
}
