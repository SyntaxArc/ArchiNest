import { InvalidArgumentError } from '@archinest/core';

export const PRISMA_BASE_ENTITY_FIELDS: readonly string[] = [
  'uuid String @id @default(uuid()) @db.Uuid',
  'createdAt DateTime @default(now()) @db.Timestamptz(6)',
];

export const PRISMA_UPDATABLE_FIELDS: readonly string[] = ['updatedAt DateTime @default(now()) @updatedAt @db.Timestamptz(6)'];

export const PRISMA_DELETABLE_FIELDS: readonly string[] = ['deletedAt DateTime? @db.Timestamptz(6)'];

export const PRISMA_ADMIN_FIELDS: readonly string[] = ['createdByAdminUuid String @db.Uuid'];

export const PRISMA_UPDATABLE_ADMIN_FIELDS: readonly string[] = ['updatedByAdminUuid String @db.Uuid'];

export const PRISMA_MANAGER_FIELDS: readonly string[] = ['createdByUuid String @db.Uuid'];

export const PRISMA_UPDATABLE_MANAGER_FIELDS: readonly string[] = ['updatedByUuid String @db.Uuid'];

export interface PrismaEntityOptions {
  updatable?: boolean;
  deletable?: boolean;
  archivable?: boolean;
  admin?: boolean;
  manager?: boolean;
  fields?: readonly string[];
}

const MODEL_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

function checkModelName(model: string): void {
  if (!MODEL_NAME.test(model)) throw new InvalidArgumentError({ argumentName: 'model' });
}

export function prismaArchivableFields(model: string): string[] {
  checkModelName(model);
  const relation = `"${model}Origin"`;
  return [
    'isArchived Boolean @default(false)',
    'originUuid String? @db.Uuid',
    `origin ${model}? @relation(${relation}, fields: [originUuid], references: [uuid])`,
    `archives ${model}[] @relation(${relation})`,
  ];
}

export function prismaEntityModel(model: string, options: PrismaEntityOptions = {}): string {
  checkModelName(model);
  const { deletable = false, archivable = false, admin = false, manager = false, fields = [] } = options;
  const updatable = options.updatable === true || deletable || archivable;
  const lines = [
    ...PRISMA_BASE_ENTITY_FIELDS,
    ...(updatable ? PRISMA_UPDATABLE_FIELDS : []),
    ...(deletable ? PRISMA_DELETABLE_FIELDS : []),
    ...(archivable ? prismaArchivableFields(model) : []),
    ...(admin ? PRISMA_ADMIN_FIELDS : []),
    ...(admin && updatable ? PRISMA_UPDATABLE_ADMIN_FIELDS : []),
    ...(manager ? PRISMA_MANAGER_FIELDS : []),
    ...(manager && updatable ? PRISMA_UPDATABLE_MANAGER_FIELDS : []),
    ...fields,
  ];
  return `model ${model} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;
}
