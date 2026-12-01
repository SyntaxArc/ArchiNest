import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { BaseDto } from '@archinest/core';

export class CreateOrderInputDto extends BaseDto {
  @IsUUID()
  userUuid!: string;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  totalCents!: number;
}

export class OrderOutputDto extends BaseDto {
  uuid!: string;
  userUuid!: string;
  userEmail!: string;
  totalCents!: number;
  status!: string;
  createdAt!: Date;
}

export class GetOrderInputDto extends BaseDto {
  uuid!: string;
}
