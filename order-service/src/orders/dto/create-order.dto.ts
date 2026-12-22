import { IsInt, IsOptional, IsPositive } from 'class-validator';

export class CreateOrderDto {
  @IsInt({ message: 'productId harus berupa bilangan bulat' })
  @IsPositive({ message: 'productId harus lebih dari 0' })
  readonly productId: number;

  @IsInt({ message: 'quantity harus berupa bilangan bulat' })
  @IsPositive({ message: 'quantity harus lebih dari 0' })
  readonly quantity: number;

  @IsOptional()
  @IsInt({ message: 'userId harus berupa bilangan bulat' })
  @IsPositive({ message: 'userId harus lebih dari 0' })
  readonly userId?: number;
}
