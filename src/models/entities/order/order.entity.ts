import { UpdatableEntity } from '@archinest/core';
import { OrderStatus } from '../../types/order.types.js';

export interface OrderRow {
  uuid: string;
  userUuid: string;
  totalCents: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export class Order extends UpdatableEntity {
  readonly userUuid: string;
  readonly totalCents: number;
  readonly status: OrderStatus;

  private constructor(row: OrderRow, status: OrderStatus) {
    super(row);
    this.userUuid = row.userUuid;
    this.totalCents = row.totalCents;
    this.status = status;
  }

  static fromRow(row: OrderRow): Order {
    const status = Object.values(OrderStatus).find((candidate) => candidate === row.status);
    if (status === undefined) throw new RangeError(`Unknown order status "${row.status}"`);
    return new Order(row, status);
  }

  isOpen(): boolean {
    return this.status === OrderStatus.Placed;
  }
}
