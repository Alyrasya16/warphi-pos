# Panduan Deploy Produksi — POS Warphi

Dokumen ini menjelaskan cara menyebarkan (deploy) aplikasi POS Warphi ke environment produksi menggunakan Docker, Docker Compose, dan database MySQL eksternal. Aplikasi dijalankan sebagai satu container Next.js di balik reverse proxy HTTPS.

## Arsitektur

```
[Internet] → [Reverse Proxy: Nginx / Caddy / Lainnya] → 127.0.0.1:3000 → [Container Next.js (app)]
                                                              ↳ [MySQL 8 Eksternal]
                                                              ↳ [Docker Volume: product_uploads]
```

- Container aplikasi hanya dipublish di `127.0.0.1:3000` (tidak langsung exposed ke internet).
- TLS ditangani oleh reverse proxy di luar container.
- Gambar produk disimpan di Docker volume `product_uploads` (persisten).
- Satu instance aplikasi saja saat menggunakan volume lokal.

## Persyaratan

- Docker Engine dengan Docker Compose v2.
- MySQL 8 yang dapat diakses dari host Docker. Gunakan database/user khusus dengan hak akses minimal dan backup rutin.
- Hostname produksi dengan HTTPS.
- Kredensial Midtrans untuk environment yang dituju.

## Konfigurasi Rahasia (Secrets)

Buat file `.env.production` dari `.env.production.example` dan isi semua nilai:

| Variabel | Keterangan |
|----------|------------|
| `DATABASE_URL` | Connection string MySQL produksi. URL-encode karakter spesial di username/password. |
| `BETTER_AUTH_SECRET` | Secret unik minimal 32 karakter. Contoh: `openssl rand -base64 48`. |
| `BETTER_AUTH_URL` | Origin HTTPS kanonik, misalnya `https://pos.example.com`. |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Daftar origin browser yang diizinkan, dipisah komma. Sertakan origin produksi kanonik. |
| `MIDTRANS_SERVER_KEY` | Server key Midtrans. Gunakan sandbox keys terlebih dahulu. |
| `MIDTRANS_CLIENT_KEY` | Client key Midtrans. Gunakan sandbox keys terlebih dahulu. |
| `MIDTRANS_IS_PRODUCTION` | `false` untuk sandbox, `true` setelah testing selesai dan siap produksi. |

**Penting:** Jangan menyalin `.env` atau `.env.production` ke dalam image Docker dan jangan commit ke git. Docker build menggunakan nilai dummy hanya untuk code generation dan kompilasi; secret runtime datang dari `.env.production`.

## Langkah Pertama Kali Deploy

1. Buat database kosong di MySQL produksi dan verifikasi host/port dapat dijangkau dari host Docker.
2. Salin `.env.production.example` ke `.env.production` dan `.env.seed.example` ke `.env.seed`. Konfigurasikan database produksi, domain HTTPS, trusted origins, Midtrans sandbox keys, dan kredensial seed unik.
3. Build image dan terapkan migrasi MySQL:

   ```sh
   docker compose build app migrate
   docker compose --profile ops run --rm migrate
   ```

4. Bootstrap akun sekali dengan kredensial di `.env.seed`, lalu jalankan:

   ```sh
   docker compose build seed
   docker compose --profile ops run --rm seed
   ```

   Seeding produksi menolak penggunaan nilai default development. Setelah seeding berhasil, hapus `.env.seed` dan simpan kredensial di secret manager. Jangan menjalankan seed lagi sebagai deployment rutin; ia sengaja mengupsert akun seed dan mereset kredensialnya.

5. Jalankan aplikasi:

   ```sh
   docker compose up -d app
   docker compose ps
   ```

6. Konfigurasikan reverse proxy untuk mengirim trafik HTTPS ke `127.0.0.1:3000`. Konfigurasikan Midtrans notification URL sebagai `https://pos.example.com/api/webhooks/midtrans`.
7. Uji login untuk setiap role, transaksi tunai, pembayaran QRIS sandbox dari pending hingga settlement, dan alur struk/laporan sebelum beralih ke Midtrans production keys dan mengatur `MIDTRANS_IS_PRODUCTION=true`.

Volume Compose menyimpan gambar produk yang diupload di `product_uploads`. Saat melakukan migrasi database yang sudah ada, salin gambar produk saat ini ke volume tersebut sebelum mengalihkan trafik. Backup volume bersama MySQL; Docker volume bukan backup itu sendiri.

## Perubahan Skema dan Database yang Ada

Untuk setiap perubahan skema, buat migrasi di development dengan `npm run db:migrate -- --name <change>`, tinjau dan commit SQL hasilnya, lalu build dan terapkan sebelum mengganti aplikasi:

```sh
docker compose build app migrate
docker compose --profile ops run --rm migrate
docker compose up -d app
```

Untuk database yang **tidak kosong** yang sudah sesuai dengan skema awal yang terdaftar, jangan terapkan migrasi awal (membuat tabel). Backup database, verifikasi skema cocok dengan `prisma/schema.prisma`, lalu baseliner sekali:

```sh
docker compose --profile ops run --rm migrate npx prisma migrate resolve --applied 20261218214500_initial
```

Jika skema berbeda, sesuaikan dan buat backup sebelum baselining. Jangan gunakan `prisma migrate dev` pada data produksi.

## Pemeriksaan Operasional

- `npm run build` menjalankan `prisma generate` sebelum `next build`.
- Container aplikasi berjalan sebagai non-root user dan memiliki health check terhadap `/api/settings`.
- Simpan satu instance aplikasi saat menggunakan volume upload lokal. Untuk multiple instance atau hosting serverless, pindahkan uploads ke shared object storage dan konfigurasikan cache Next.js yang dibagikan sesuai platform hosting.
- Konfigurasikan database dan backup file yang diupload, pemantauan log, perpanjangan TLS, dan rencana rollback sebelum membuka POS kepada pelanggan.

## Troubleshooting

| Masalah | Kemungkinan Penyebab | Solusi |
|---------|---------------------|--------|
| Build gagal di stage `builder` | `DATABASE_URL` tidak valid atau tidak dapat dihubungi saat build | Pastikan `.env.production` sudah dibuat dengan nilai dummy yang valid untuk build; nilai runtime diambil dari env_file saat container berjalan. |
| Healthcheck gagal | Aplikasi belum siap atau `/api/settings` bermasalah | Periksa log container: `docker compose logs app`. Pastikan database terhubung dan migrasi sudah dijalankan. |
| Login gagal | `BETTER_AUTH_SECRET` kurang dari 32 karakter atau `BETTER_AUTH_URL` tidak sesuai | Periksa `.env.production`, pastikan secret ≥ 32 karakter dan URL sesuai dengan origin produksi. |
| Webhook Midtrans tidak diterima | `MIDTRANS_IS_PRODUCTION` salah atau webhook URL tidak benar | Pastikan `MIDTRANS_IS_PRODUCTION=false` untuk sandbox dan webhook URL di Midtrans dashboard mengarah ke `https://domain.com/api/webhooks/midtrans`. |
| Gambar produk hilang setelah restart | Volume `product_uploads` tidak terpasang atau tidak persisten | Periksa `docker volume ls` dan pastikan volume `product_uploads` didefinisikan di `docker-compose.yml`. |

## Rollback

1. Hentikan container yang baru: `docker compose stop app`
2. Kembalikan ke image sebelumnya: `docker compose up -d app` (Docker akan menggunakan image yang sudah ada sebelum build baru jika tag tidak diubah)
3. Jika diperlukan, kembalikan skema database dengan backup SQL sebelum migrasi diterapkan.

## Backup

- Backup database MySQL secara teratur (mysqldump atau fitur backup managed database).
- Backup Docker volume `product_uploads`: `docker run --rm -v product_uploads:/data -v $(pwd):/backup alpine tar czf /backup/product_uploads.tar.gz -C /data .`
- Simpan backup di lokasi terpisah dari host produksi.
