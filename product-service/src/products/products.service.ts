import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ProductResponseDto } from './dto/product-response.dto';
import { UserClientService } from '../user-client/user-client.service';

export interface Product {
  id: number;
  name: string;
  slug: string;
  price: number;
  stock: number;
  description?: string;
  createdBy: number;
  createdAt: Date;
}

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);
  private products: Product[] = [
    {
      id: 1,
      name: 'Laptop',
      slug: 'laptop',
      price: 15000000,
      stock: 10,
      description: 'Laptop gaming',
      createdBy: 1,
      createdAt: new Date(),
    },
    {
      id: 2,
      name: 'Headset Wireless',
      slug: 'headset-wireless',
      price: 750000,
      stock: 5,
      description: 'Headset bluetooth noise cancelling',
      createdBy: 1,
      createdAt: new Date(),
    },
  ];
  private nextId = 3;

  constructor(private readonly userClientService: UserClientService) {}

  private async enrichWithCreator(product: Product): Promise<ProductResponseDto> {
    const { user, source } = await this.userClientService.getUserDetailWithFallback(
      product.createdBy,
    );
    return plainToInstance(
      ProductResponseDto,
      {
        ...product,
        creator: user,
        creatorSource: source,
      },
      { excludeExtraneousValues: true },
    );
  }

  async findAll(): Promise<ProductResponseDto[]> {
    return Promise.all(this.products.map((p) => this.enrichWithCreator(p)));
  }

  async findOne(id: number): Promise<ProductResponseDto> {
    const product = this.products.find((p) => p.id === id);
    if (!product) {
      throw new NotFoundException(`Produk dengan ID ${id} tidak ditemukan`);
    }
    return this.enrichWithCreator(product);
  }

  async create(createProductDto: CreateProductDto): Promise<ProductResponseDto> {
    // Validasi user via User Service (strict: throw 503/504 jika User Service bermasalah)
    const user = await this.userClientService.findUserById(
      createProductDto.createdBy,
    );

    if (!user) {
      throw new BadRequestException(
        `User dengan ID ${createProductDto.createdBy} tidak ditemukan`,
      );
    }

    const product: Product = {
      id: this.nextId++,
      name: createProductDto.name,
      slug: createProductDto.slug,
      price: createProductDto.price,
      stock: createProductDto.stock,
      description: createProductDto.description,
      createdBy: createProductDto.createdBy,
      createdAt: new Date(),
    };

    this.products.push(product);
    return plainToInstance(
      ProductResponseDto,
      {
        ...product,
        creator: user,
        creatorSource: 'live',
      },
      { excludeExtraneousValues: true },
    );
  }

  async update(
    id: number,
    updateProductDto: UpdateProductDto,
  ): Promise<ProductResponseDto> {
    const index = this.products.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new NotFoundException(`Produk dengan ID ${id} tidak ditemukan`);
    }

    const current = this.products[index];
    this.products[index] = {
      ...current,
      name: updateProductDto.name ?? current.name,
      slug: updateProductDto.slug ?? current.slug,
      price: updateProductDto.price ?? current.price,
      stock: updateProductDto.stock ?? current.stock,
      description: updateProductDto.description ?? current.description,
      createdBy: updateProductDto.createdBy ?? current.createdBy,
    };

    return this.enrichWithCreator(this.products[index]);
  }

  async reduceStock(
    id: number,
    quantity: number,
  ): Promise<{
    id: number;
    name: string;
    previousStock: number;
    reducedBy: number;
    remainingStock: number;
    price: number;
  }> {
    const product = this.products.find((p) => p.id === id);
    if (!product) {
      throw new NotFoundException(`Produk dengan ID ${id} tidak ditemukan`);
    }

    if (product.stock < quantity) {
      this.logger.warn(
        `Stok produk ID ${id} tidak mencukupi (tersedia=${product.stock}, diminta=${quantity})`,
      );
      throw new BadRequestException(
        `Stok produk '${product.name}' tidak mencukupi. Tersedia: ${product.stock}, diminta: ${quantity}`,
      );
    }

    const previousStock = product.stock;
    product.stock -= quantity;
    this.logger.log(
      `Stok produk ID ${id} (${product.name}) dikurangi ${quantity}: ${previousStock} -> ${product.stock}`,
    );

    return {
      id: product.id,
      name: product.name,
      previousStock,
      reducedBy: quantity,
      remainingStock: product.stock,
      price: product.price,
    };
  }

  async remove(id: number): Promise<void> {
    const index = this.products.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new NotFoundException(`Produk dengan ID ${id} tidak ditemukan`);
    }
    this.products.splice(index, 1);
  }
}
