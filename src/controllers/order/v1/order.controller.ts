import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { OrderLogic } from '@/logics/order/order.logic.js';
import { CreateOrderInputDto, GetOrderInputDto } from '@/models/dtos/order/v1/order-domain.dto.js';
import type { OrderOutputDto } from '@/models/dtos/order/v1/order-domain.dto.js';

@Controller({ path: 'orders', version: '1' })
export class OrderV1Controller {
  constructor(private readonly orders: OrderLogic) {}

  @Post()
  create(@Body() body: CreateOrderInputDto): Promise<OrderOutputDto> {
    return this.orders.createOrder(body);
  }

  @Get(':uuid')
  get(@Param('uuid', ParseUUIDPipe) uuid: string): Promise<OrderOutputDto> {
    return this.orders.getOrder(GetOrderInputDto.from({ uuid }));
  }
}
