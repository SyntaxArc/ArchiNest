import type { EntitySchemaOptions } from 'typeorm';

export class OrderRecord {
  uuid!: string;
  userUuid!: string;
  totalCents!: number;
  status!: string;
  createdAt!: Date;
  updatedAt!: Date;
}

export const orderSchema: EntitySchemaOptions<OrderRecord> = {
  name: 'Order',
  target: OrderRecord,
  tableName: 'orders',
  columns: {
    uuid: { type: 'uuid', primary: true },
    userUuid: { name: 'user_uuid', type: 'uuid' },
    totalCents: { name: 'total_cents', type: 'int' },
    status: { type: 'text' },
    createdAt: { name: 'created_at', type: 'timestamptz', precision: 3, createDate: true },
    updatedAt: { name: 'updated_at', type: 'timestamptz', precision: 3, updateDate: true },
  },
};
