import type { Order } from '@/models/entities/order/order.entity.js';

export interface NewOrderData {
  userUuid: string;
  totalCents: number;
}

export abstract class OrderPersistencePort {
  abstract insert(data: NewOrderData): Promise<Order>;
  abstract findByUuid(uuid: string): Promise<Order | null>;
}
