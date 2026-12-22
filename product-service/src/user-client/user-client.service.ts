import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';

export interface UserData {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface UserDetailResult {
  user: UserData | null;
  source: 'live' | 'cache' | 'unavailable';
}

export interface ServiceHealthStatus {
  service: string;
  url: string;
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

interface WrappedResponse<T> {
  statusCode?: number;
  message?: string;
  data?: T;
}

@Injectable()
export class UserClientService {
  private readonly logger = new Logger(UserClientService.name);
  private readonly userServiceUrl =
    process.env.USER_SERVICE_URL ?? 'http://localhost:3001';
  private readonly maxRetries = Number(process.env.HTTP_RETRY_COUNT ?? 3);
  private readonly retryDelayMs = Number(process.env.HTTP_RETRY_DELAY_MS ?? 200);
  private readonly userCache = new Map<number, UserData>();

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

  private unwrapUser(payload: WrappedResponse<UserData> | UserData): UserData {
    if (payload && typeof payload === 'object' && 'data' in payload && payload.data) {
      return payload.data;
    }
    return payload as UserData;
  }

  private async requestWithRetry(userId: number): Promise<UserData | null> {
    let lastError: AxiosError | null = null;
    const endpoint = `/users/${userId}`;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const startTime = Date.now();
      try {
        this.logger.log(
          `[HTTP Request] GET ${this.userServiceUrl}${endpoint} (percobaan ${attempt}/${this.maxRetries})`,
        );

        const response = await firstValueFrom(
          this.httpService.get<WrappedResponse<UserData> | UserData>(endpoint),
        );

        const duration = Date.now() - startTime;
        const user = this.unwrapUser(response.data);
        this.userCache.set(userId, user);

        this.logger.log(
          `[HTTP Response] GET ${endpoint} -> ${response.status} (${duration}ms) - user="${user.name}"`,
        );
        return user;
      } catch (error) {
        const duration = Date.now() - startTime;
        const axiosError = error as AxiosError;
        lastError = axiosError;

        if (axiosError.response?.status === 404) {
          this.logger.warn(
            `[HTTP Response] GET ${endpoint} -> 404 (${duration}ms) - User dengan ID ${userId} tidak ditemukan`,
          );
          return null;
        }

        const errLabel = this.isTimeout(axiosError)
          ? 'TIMEOUT'
          : this.isConnectionRefused(axiosError)
            ? 'ECONNREFUSED'
            : axiosError.message;

        this.logger.warn(
          `[HTTP Error] GET ${endpoint} gagal pada percobaan ${attempt}/${this.maxRetries} (${duration}ms): ${errLabel}`,
        );

        if (attempt < this.maxRetries) {
          await this.sleep(this.retryDelayMs);
        }
      }
    }

    const finalError = lastError as AxiosError;

    if (this.isTimeout(finalError)) {
      this.logger.error(
        `Request ke User Service timeout setelah ${this.maxRetries} percobaan`,
      );
      throw new HttpException(
        'User Service timeout (Gateway Timeout)',
        HttpStatus.GATEWAY_TIMEOUT,
      );
    }

    if (this.isConnectionRefused(finalError)) {
      this.logger.error(
        `User Service tidak dapat dihubungi setelah ${this.maxRetries} percobaan`,
      );
      throw new HttpException(
        'User Service sedang tidak tersedia',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    this.logger.error(
      `Error saat memanggil User Service setelah ${this.maxRetries} percobaan: ${finalError.message}`,
    );
    throw new HttpException(
      'Gagal berkomunikasi dengan User Service',
      HttpStatus.BAD_GATEWAY,
    );
  }

  async findUserById(userId: number): Promise<UserData | null> {
    return this.requestWithRetry(userId);
  }

  async getUserDetailWithFallback(userId: number): Promise<UserDetailResult> {
    try {
      const user = await this.requestWithRetry(userId);
      return { user, source: 'live' };
    } catch (error) {
      const cached = this.userCache.get(userId);
      if (cached) {
        this.logger.warn(
          `[Fallback Cache] Menggunakan data cache untuk user ID ${userId} karena User Service bermasalah`,
        );
        return { user: cached, source: 'cache' };
      }
      this.logger.warn(
        `[Fallback] Data cache untuk user ID ${userId} tidak tersedia (${error instanceof Error ? error.message : 'unknown error'})`,
      );
      return { user: null, source: 'unavailable' };
    }
  }

  async validateUserExists(userId: number): Promise<boolean> {
    const user = await this.findUserById(userId);
    return user !== null;
  }

  async checkHealth(): Promise<ServiceHealthStatus> {
    const startTime = Date.now();
    try {
      await firstValueFrom(
        this.httpService.get('/users', { timeout: 2000 }),
      );
      return {
        service: 'user-service',
        url: this.userServiceUrl,
        status: 'up',
        latencyMs: Date.now() - startTime,
      };
    } catch (error) {
      const axiosError = error as AxiosError;
      return {
        service: 'user-service',
        url: this.userServiceUrl,
        status: 'down',
        latencyMs: Date.now() - startTime,
        error: this.isTimeout(axiosError)
          ? 'Timeout menghubungi User Service'
          : this.isConnectionRefused(axiosError)
            ? 'Connection refused (User Service down)'
            : axiosError.message,
      };
    }
  }
}
