import { Injectable } from '@nestjs/common';
import { PostgresAdapter } from '@archinest/postgres-prisma';
import { Order } from '@/models/entities/order/order.entity.js';
import { OrderStatus } from '@/models/types/order.types.js';
import type { PrismaClient } from '../../../generated/client.js';
import { OrderPersistencePort } from './order-persistence.port.js';
import type { NewOrderData } from './order-persistence.port.js';

@Injectable()
export class OrderPostgresAdapter extends OrderPersistencePort {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {
    super();
  }

  async insert(data: NewOrderData): Promise<Order> {
    const row = await this.postgres.client.order.create({
      data: { ...data, status: OrderStatus.Placed },
    });
    return Order.fromRow(row);
  }

  async findByUuid(uuid: string): Promise<Order | null> {
    const row = await this.postgres.client.order.findUnique({ where: { uuid } });
    return row === null ? null : Order.fromRow(row);
  }
}
