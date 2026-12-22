import { Controller, Get } from '@nestjs/common';
import { UserClientService } from '../user-client/user-client.service';

@Controller('health')
export class HealthController {
  constructor(private readonly userClientService: UserClientService) {}

  @Get()
  async check() {
    const userServiceHealth = await this.userClientService.checkHealth();
    const overallStatus = userServiceHealth.status === 'up' ? 'ok' : 'degraded';

    return {
      service: 'product-service',
      status: overallStatus,
      timestamp: new Date().toISOString(),
      dependencies: {
        userService: userServiceHealth,
      },
    };
  }
}
