import { Injectable } from '@nestjs/common';
import {
  CreateOrderCommandDto,
  GetOrderByUuidQueryDto,
  OrderResponseDto,
} from '@/models/dtos/order/order-repository.dto.js';
import { OrderPersistencePort } from './adapters/order-persistence.port.js';

@Injectable()
export class OrderRepository {
  constructor(private readonly persistence: OrderPersistencePort) {}

  async create(command: CreateOrderCommandDto): Promise<OrderResponseDto> {
    return OrderResponseDto.fromEntity(await this.persistence.insert(command));
  }

  async findByUuid(query: GetOrderByUuidQueryDto): Promise<OrderResponseDto | null> {
    const order = await this.persistence.findByUuid(query.uuid);
    return order === null ? null : OrderResponseDto.fromEntity(order);
  }
}
