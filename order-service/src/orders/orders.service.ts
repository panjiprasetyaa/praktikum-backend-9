import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { ProductClientService } from '../product-client/product-client.service.js';

export interface Order {
  id: number;
  productId: number;
  productName: string;
  userId?: number;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  remainingProductStock: number;
  status: 'COMPLETED';
  createdAt: Date;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private orders: Order[] = [];
  private nextId = 1;

  constructor(private readonly productClientService: ProductClientService) {}

  findAll(): Order[] {
    return this.orders;
  }

  findOne(id: number): Order {
    const order = this.orders.find((o) => o.id === id);
    if (!order) {
      throw new NotFoundException(`Order dengan ID ${id} tidak ditemukan`);
    }
    return order;
  }

  async create(createOrderDto: CreateOrderDto): Promise<Order> {
    // 1. Cek produk di Product Service via HTTP
    const product = await this.productClientService.findProductById(
      createOrderDto.productId,
    );

    if (!product) {
      throw new NotFoundException(
        `Produk dengan ID ${createOrderDto.productId} tidak ditemukan di Product Service`,
      );
    }

    // 2. Validasi kecukupan stok sebelum mengurangi stok
    if (product.stock < createOrderDto.quantity) {
      this.logger.warn(
        `Order ditolak: stok produk '${product.name}' tidak mencukupi (tersedia=${product.stock}, diminta=${createOrderDto.quantity})`,
      );
      throw new BadRequestException(
        `Stok produk '${product.name}' tidak mencukupi. Tersedia: ${product.stock}, diminta: ${createOrderDto.quantity}`,
      );
    }

    // 3. Kurangi stok produk melalui Product Service via HTTP PATCH
    const stockResult = await this.productClientService.reduceStock(
      createOrderDto.productId,
      createOrderDto.quantity,
    );

    // 4. Simpan order
    const order: Order = {
      id: this.nextId++,
      productId: product.id,
      productName: product.name,
      userId: createOrderDto.userId,
      quantity: createOrderDto.quantity,
      unitPrice: product.price,
      totalPrice: product.price * createOrderDto.quantity,
      remainingProductStock: stockResult.remainingStock,
      status: 'COMPLETED',
      createdAt: new Date(),
    };

    this.orders.push(order);
    this.logger.log(
      `Order #${order.id} berhasil dibuat untuk produk '${product.name}' (qty=${order.quantity}, sisa stok=${stockResult.remainingStock})`,
    );
    return order;
  }
}
