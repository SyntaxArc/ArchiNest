import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { TransactionRunner } from '@archinest/core';
import { UserLogic } from '@/logics/user/user.logic.js';
import { OrderResponseDto } from '@/models/dtos/order/order-repository.dto.js';
import { CreateOrderInputDto, GetOrderInputDto } from '@/models/dtos/order/v1/order-domain.dto.js';
import { GetUserOutputDto } from '@/models/dtos/user/v1/user-domain.dto.js';
import { OrderNotFoundError } from '@/models/errors/order.errors.js';
import { UserNotFoundError } from '@/models/errors/user.errors.js';
import { OrderRepository } from '@/repositories/order/order.repository.js';
import { OrderLogic } from './order.logic.js';

const user = GetUserOutputDto.from({
  uuid: '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11',
  email: 'ada@example.com',
  username: 'ada',
  createdAt: new Date('2026-01-01T00:00:00Z'),
});

const order = OrderResponseDto.from({
  uuid: '5a1c5b0e-0b9d-4d5e-8f0e-2c1a7e4f9b22',
  userUuid: user.uuid,
  totalCents: 2500,
  status: 'PLACED',
  createdAt: new Date('2026-01-03T00:00:00Z'),
});

async function build(users: Partial<Record<keyof UserLogic, unknown>>, orders: Partial<Record<keyof OrderRepository, unknown>>) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      OrderLogic,
      { provide: UserLogic, useValue: users },
      { provide: OrderRepository, useValue: orders },
      { provide: TransactionRunner, useValue: { run: <T>(work: () => Promise<T>) => work() } },
    ],
  }).compile();
  return moduleRef.get(OrderLogic);
}

describe('OrderLogic', () => {
  it('reads the owner through UserLogic and returns the owner email', async () => {
    const getUser = vi.fn().mockResolvedValue(user);
    const logic = await build({ getUser }, { create: vi.fn().mockResolvedValue(order) });

    const output = await logic.createOrder(CreateOrderInputDto.from({ userUuid: user.uuid, totalCents: 2500 }));

    expect(getUser).toHaveBeenCalledOnce();
    expect(output.toPlain()).toMatchObject({ userEmail: 'ada@example.com', totalCents: 2500, status: 'PLACED' });
  });

  it('creates no order when the user does not exist', async () => {
    const create = vi.fn();
    const logic = await build({ getUser: vi.fn().mockRejectedValue(new UserNotFoundError()) }, { create });

    await expect(
      logic.createOrder(CreateOrderInputDto.from({ userUuid: user.uuid, totalCents: 100 })),
    ).rejects.toBeInstanceOf(UserNotFoundError);
    expect(create).not.toHaveBeenCalled();
  });

  it('throws not found for an unknown order', async () => {
    const logic = await build({}, { findByUuid: vi.fn().mockResolvedValue(null) });

    await expect(logic.getOrder(GetOrderInputDto.from({ uuid: 'missing' }))).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
