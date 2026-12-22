import { IsInt, IsPositive } from 'class-validator';

export class ReduceStockDto {
  @IsInt({ message: 'quantity harus berupa bilangan bulat' })
  @IsPositive({ message: 'quantity harus lebih dari 0' })
  readonly quantity: number;
}
