import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductClientModule } from './product-client/product-client.module.js';

@Module({
  imports: [OrdersModule, ProductClientModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
