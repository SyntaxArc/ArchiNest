import { BaseDto } from '@archinest/core';
import type { Order } from '../../entities/order/order.entity.js';

export class CreateOrderCommandDto extends BaseDto {
  userUuid!: string;
  totalCents!: number;
}

export class GetOrderByUuidQueryDto extends BaseDto {
  uuid!: string;
}

export class OrderResponseDto extends BaseDto {
  uuid!: string;
  userUuid!: string;
  totalCents!: number;
  status!: string;
  createdAt!: Date;

  static fromEntity(order: Order): OrderResponseDto {
    return OrderResponseDto.from({
      uuid: order.uuid,
      userUuid: order.userUuid,
      totalCents: order.totalCents,
      status: order.status,
      createdAt: order.createdAt,
    });
  }
}
