import { Injectable } from '@nestjs/common';
import { PostgresAdapter } from '@archinest/postgres-prisma';
import { Order } from '@/models/entities/order/order.entity.js';
import { OrderStatus } from '@/models/types/order.types.js';
import type { PrismaClient } from '../../../generated/client.js';

@Injectable()
export class OrderPostgresAdapter {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {}

  async insert(data: { userUuid: string; totalCents: number }): Promise<Order> {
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
