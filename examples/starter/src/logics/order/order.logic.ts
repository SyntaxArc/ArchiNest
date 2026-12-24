import { Injectable } from '@nestjs/common';
import { Transactional } from '@archinest/core';
import {
  CreateOrderCommandDto,
  GetOrderByUuidQueryDto,
} from '@/models/dtos/order/order-repository.dto.js';
import { OrderOutputDto } from '@/models/dtos/order/v1/order-domain.dto.js';
import type { CreateOrderInputDto, GetOrderInputDto } from '@/models/dtos/order/v1/order-domain.dto.js';
import { GetUserInputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { OrderNotFoundError } from '@/models/errors/order.errors.js';
import { OrderRepository } from '@/repositories/order/order.repository.js';
import { UserLogic } from '../user/user.logic.js';

@Injectable()
export class OrderLogic {
  constructor(
    private readonly orders: OrderRepository,
    private readonly users: UserLogic,
  ) {}

  @Transactional()
  async createOrder(input: CreateOrderInputDto): Promise<OrderOutputDto> {
    const user = await this.users.getUser(GetUserInputDto.from({ uuid: input.userUuid }));
    const order = await this.orders.create(
      CreateOrderCommandDto.from({ userUuid: user.uuid, totalCents: input.totalCents }),
    );
    return OrderOutputDto.from({
      uuid: order.uuid,
      userUuid: order.userUuid,
      userEmail: user.email,
      totalCents: order.totalCents,
      status: order.status,
      createdAt: order.createdAt,
    });
  }

  async getOrder(input: GetOrderInputDto): Promise<OrderOutputDto> {
    const order = await this.orders.findByUuid(GetOrderByUuidQueryDto.from({ uuid: input.uuid }));
    if (order === null) throw new OrderNotFoundError({ uuid: input.uuid });
    const user = await this.users.getUser(GetUserInputDto.from({ uuid: order.userUuid }));
    return OrderOutputDto.from({
      uuid: order.uuid,
      userUuid: order.userUuid,
      userEmail: user.email,
      totalCents: order.totalCents,
      status: order.status,
      createdAt: order.createdAt,
    });
  }
}
