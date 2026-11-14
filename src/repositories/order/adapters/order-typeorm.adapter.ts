import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';
import { Order } from '@/models/entities/order/order.entity.js';
import { OrderRecord } from '@/models/entities/order/order.typeorm.js';
import { OrderStatus } from '@/models/types/order.types.js';
import { OrderPersistencePort } from './order-persistence.port.js';
import type { NewOrderData } from './order-persistence.port.js';

@Injectable()
export class OrderTypeOrmAdapter extends OrderPersistencePort {
  constructor(private readonly typeorm: TypeOrmAdapter) {
    super();
  }

  async insert(data: NewOrderData): Promise<Order> {
    const record = Object.assign(new OrderRecord(), {
      uuid: randomUUID(),
      userUuid: data.userUuid,
      totalCents: data.totalCents,
      status: OrderStatus.Placed,
      updatedAt: new Date(),
    });
    return Order.fromRow(await this.typeorm.create(record));
  }

  findByUuid(uuid: string): Promise<Order | null> {
    return this.typeorm.guard(async () => {
      const row = await this.typeorm.repository(OrderRecord).findOneBy({ uuid });
      return row === null ? null : Order.fromRow(row);
    });
  }
}
