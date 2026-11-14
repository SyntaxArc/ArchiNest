import { Injectable } from '@nestjs/common';
import {
  CreateOrderCommandDto,
  GetOrderByUuidQueryDto,
  OrderResponseDto,
} from '@/models/dtos/order/order-repository.dto.js';
import { OrderPostgresAdapter } from './adapters/order-postgres.adapter.js';

@Injectable()
export class OrderRepository {
  constructor(private readonly postgres: OrderPostgresAdapter) {}

  async create(command: CreateOrderCommandDto): Promise<OrderResponseDto> {
    return OrderResponseDto.fromEntity(await this.postgres.insert(command));
  }

  async findByUuid(query: GetOrderByUuidQueryDto): Promise<OrderResponseDto | null> {
    const order = await this.postgres.findByUuid(query.uuid);
    return order === null ? null : OrderResponseDto.fromEntity(order);
  }
}
