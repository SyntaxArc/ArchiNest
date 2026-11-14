import { NotFoundError } from '@archinest/core';
import type { ErrorDetails, ErrorOptions } from '@archinest/core';

export class OrderNotFoundError extends NotFoundError {
  constructor(details?: ErrorDetails, options?: ErrorOptions) {
    super(details, { code: 'ORDER_NOT_FOUND', message: 'Order not found', ...options });
  }
}
