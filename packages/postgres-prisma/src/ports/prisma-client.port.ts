export interface PrismaClientLike {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  $transaction: (fn: (client: any) => Promise<any>, options?: any) => any;
}

export abstract class PrismaClientRef {}
