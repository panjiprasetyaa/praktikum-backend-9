# E-Commerce Microservices — Komunikasi Antar Service via HTTP (Pertemuan 9)

Proyek Praktikum Pertemuan ke-9 — Backend Development (DT199).

## Arsitektur 3 Microservices
```text
Order Service (:3003) ──HTTP──▶ Product Service (:3002) ──HTTP──▶ User Service (:3001)
```

1. **User Service (`user-service/`, Port `3001`)**: CRUD pengguna dan sumber data user.
2. **Product Service (`product-service/`, Port `3002`)**: CRUD produk, validasi user & pengambilan detail `creator` via `@nestjs/axios` (`UserClientModule`), retry 3x, fallback cache, endpoint `GET /health`, dan `PATCH /products/:id/reduce-stock`.
3. **Order Service (`order-service/`, Port `3003`)**: Pembuatan order dengan validasi produk & stok serta pengurangan stok ke `product-service` via `@nestjs/axios` (`ProductClientModule`), retry 3x, dan penanganan error (`404`, `400`, `503`, `504`, `502`).

## Cara Menjalankan
Jalankan ketiga service pada 3 terminal terpisah:

```bash
# Terminal 1 — User Service (:3001)
cd user-service && npm run start:dev

# Terminal 2 — Product Service (:3002)
cd product-service && npm run start:dev

# Terminal 3 — Order Service (:3003)
cd order-service && npm run start:dev
```
