import {
  Injectable,
  Logger,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';

export interface ProductData {
  id: number;
  name: string;
  slug: string;
  price: number;
  stock: number;
  description?: string;
  createdBy: number;
}

export interface ReduceStockResult {
  id: number;
  name: string;
  previousStock: number;
  reducedBy: number;
  remainingStock: number;
  price: number;
}

interface WrappedResponse<T> {
  statusCode?: number;
  message?: string;
  data?: T;
}

@Injectable()
export class ProductClientService {
  private readonly logger = new Logger(ProductClientService.name);
  private readonly productServiceUrl =
    process.env.PRODUCT_SERVICE_URL ?? 'http://localhost:3002';
  private readonly maxRetries = Number(process.env.HTTP_RETRY_COUNT ?? 3);
  private readonly retryDelayMs = Number(process.env.HTTP_RETRY_DELAY_MS ?? 200);

  constructor(private readonly httpService: HttpService) {}

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private isConnectionRefused(error: AxiosError): boolean {
    if (error.code === 'ECONNREFUSED') return true;
    const causeErrors = (error as unknown as { errors?: Array<{ code?: string }> }).errors;
    if (Array.isArray(causeErrors) && causeErrors.some((e) => e.code === 'ECONNREFUSED')) {
      return true;
    }
    return typeof error.message === 'string' && error.message.includes('ECONNREFUSED');
  }

  private isTimeout(error: AxiosError): boolean {
    return (
      error.code === 'ECONNABORTED' ||
      error.code === 'ETIMEDOUT' ||
      (typeof error.message === 'string' && error.message.toLowerCase().includes('timeout'))
    );
  }

  private unwrap<T>(payload: WrappedResponse<T> | T): T {
    if (payload && typeof payload === 'object' && 'data' in payload && payload.data) {
      return payload.data;
    }
    return payload as T;
  }

  private mapError(error: AxiosError, action: string): HttpException {
    if (this.isTimeout(error)) {
      this.logger.error(`Timeout saat ${action} ke Product Service`);
      return new HttpException(
        'Product Service timeout (Gateway Timeout)',
        HttpStatus.GATEWAY_TIMEOUT,
      );
    }

    if (this.isConnectionRefused(error)) {
      this.logger.error(`Product Service tidak dapat dihubungi saat ${action}`);
      return new HttpException(
        'Product Service sedang tidak tersedia',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return new HttpException(
      `Gagal berkomunikasi dengan Product Service saat ${action}`,
      HttpStatus.BAD_GATEWAY,
    );
  }

  async findProductById(productId: number): Promise<ProductData | null> {
    const endpoint = `/products/${productId}`;
    let lastError: AxiosError | null = null;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const startTime = Date.now();
      try {
        this.logger.log(
          `[HTTP Request] GET ${this.productServiceUrl}${endpoint} (percobaan ${attempt}/${this.maxRetries})`,
        );

        const response = await firstValueFrom(
          this.httpService.get<WrappedResponse<ProductData> | ProductData>(endpoint),
        );

        const duration = Date.now() - startTime;
        const product = this.unwrap(response.data);

        this.logger.log(
          `[HTTP Response] GET ${endpoint} -> ${response.status} (${duration}ms) - product="${product.name}", stock=${product.stock}`,
        );
        return product;
      } catch (error) {
        const duration = Date.now() - startTime;
        const axiosError = error as AxiosError;
        lastError = axiosError;

        if (axiosError.response?.status === 404) {
          this.logger.warn(
            `[HTTP Response] GET ${endpoint} -> 404 (${duration}ms) - Produk ID ${productId} tidak ditemukan`,
          );
          return null;
        }

        const label = this.isTimeout(axiosError)
          ? 'TIMEOUT'
          : this.isConnectionRefused(axiosError)
            ? 'ECONNREFUSED'
            : axiosError.message;

        this.logger.warn(
          `[HTTP Error] GET ${endpoint} gagal pada percobaan ${attempt}/${this.maxRetries} (${duration}ms): ${label}`,
        );

        if (attempt < this.maxRetries) {
          await this.sleep(this.retryDelayMs);
        }
      }
    }

    throw this.mapError(lastError as AxiosError, 'mengambil data produk');
  }

  async reduceStock(
    productId: number,
    quantity: number,
  ): Promise<ReduceStockResult> {
    const endpoint = `/products/${productId}/reduce-stock`;
    const startTime = Date.now();

    try {
      this.logger.log(
        `[HTTP Request] PATCH ${this.productServiceUrl}${endpoint} quantity=${quantity}`,
      );

      const response = await firstValueFrom(
        this.httpService.patch<
          WrappedResponse<ReduceStockResult> | ReduceStockResult
        >(endpoint, { quantity }),
      );

      const duration = Date.now() - startTime;
      const result = this.unwrap(response.data);

      this.logger.log(
        `[HTTP Response] PATCH ${endpoint} -> ${response.status} (${duration}ms) - remainingStock=${result.remainingStock}`,
      );
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      const axiosError = error as AxiosError<{ message?: string | string[] }>;

      if (axiosError.response?.status === 400) {
        const rawMsg = axiosError.response.data?.message;
        const msg = Array.isArray(rawMsg)
          ? rawMsg.join(', ')
          : (rawMsg ?? 'Stok produk tidak mencukupi');
        this.logger.warn(
          `[HTTP Response] PATCH ${endpoint} -> 400 (${duration}ms) - ${msg}`,
        );
        throw new HttpException(msg, HttpStatus.BAD_REQUEST);
      }

      if (axiosError.response?.status === 404) {
        this.logger.warn(
          `[HTTP Response] PATCH ${endpoint} -> 404 (${duration}ms) - Produk ID ${productId} tidak ditemukan`,
        );
        throw new HttpException(
          `Produk dengan ID ${productId} tidak ditemukan`,
          HttpStatus.NOT_FOUND,
        );
      }

      throw this.mapError(axiosError, 'mengurangi stok produk');
    }
  }
}
