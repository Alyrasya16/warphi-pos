# POS Warphi

**Sistem Kasir (Point of Sale)** untuk warung kopi dan toko kecil, dibangun dengan [Next.js 16](https://nextjs.org), [React 19](https://react.dev), [Prisma 7](https://prisma.io), [MySQL/MariaDB](https://mysql.com), [Better Auth](https://better-auth.com), dan [Midtrans](https://midtrans.com) untuk pembayaran QRIS.

Aplikasi ini membantu pelaku usaha kecil mengelola penjualan, stok, cabang, staff, dan laporan keuangan dari satu tempat — dengan dukungan pencetakan struk thermal 58 mm dan integrasi pembayaran digital QRIS.

---

## 📖 Tentang Project Ini

### Latar Belakang Masalah

Banyak warung kopi dan toko kecil masih mengelola kasir secara manual atau menggunakan alat yang terpencil per cabang. Beberapa masalah yang sering ditemui:

- **Tidak ada pembagian peran yang jelas:** Semua staff memiliki akses yang sama, sehingga rentan terhadap kesalahan atau penyalahgunaan.
- **Kesulitan mengelola beberapa cabang:** Data penjualan dan stok tersebar, tidak terpusat.
- **Pembayaran masih terbatas pada tunai:** Tidak terintegrasi dengan pembayaran digital seperti QRIS.
- **Tidak ada laporan yang terstruktur:** Sulit mengetahui omzet, laba, dan selisih kas pada akhir shift.
- **Cetak struk masih manual atau ribet:** Tidak ada dukungan cetak struk thermal 58 mm langsung dari layanan kasir.

### Tujuan dan Solusi

Tujuan utama dari POS Warphi adalah menyediakan sistem kasir yang **terjangkau, mudah digunakan, dan aman** untuk usaha kecil dengan satu atau beberapa cabang.

Solusi yang dibangun:

- **Sistem kasir terintegrasi:** Transaksi, stok, dan laporan dalam satu platform.
- **Role-Based Access Control (RBAC):** Akses dibedakan menjadi `OWNER`, `MANAGER`, dan `CASHIER` sesuai tanggung jawab masing-masing.
- **Multi-cabang:** Satu akun dapat mengelola beberapa outlet dengan pengaturan stok dan pajak per cabang.
- **Pembayaran QRIS:** Integrasi dengan Midtrans untuk penerimaan pembayaran digital.
- **Cetak struk thermal:** Dukungan langsung untuk printer struk 58 mm.
- **Export laporan:** Data penjualan dapat diekspor ke Excel.

### Target Pengguna

| Pengguna | Tanggung Jawab Utama |
|----------|----------------------|
| **Owner** | Mengelola seluruh cabang, staff, katalog menu, pengaturan toko, dan melihat semua laporan. |
| **Manager** | Mengawasi cabang yang ditugaskan, mengelola stok, katalog override, dan akun kasir di cabangnya. |
| **Cashier** | Memproses transaksi di layanan POS, mencetak struk, dan membuka/tutup shift. |

Cocok untuk: warung kopi, kedai kopi, toko kelontong kecil/menengah, dan usaha kuliner kecil dengan satu hingga beberapa outlet.

### Keunggulan atau Nilai Tambah

- ✅ **Autentikasi aman berbasis sesi** (Better Auth) — tidak seperti JWT yang stateless, sesi dapat dicabut segera dan data selalu segar dari database.
- ✅ **Kontrol akses per cabang** — setiap staff hanya bisa mengakses outlet yang ditugaskan kepadanya.
- ✅ **Integrasi QRIS Midtrans** — pembayaran digital dengan verifikasi webhook server-to-server.
- ✅ **Cetak struk thermal 58 mm** — langsung dari browser tanpa aplikasi tambahan.
- ✅ **Export laporan Excel** — 3 sheet (ringkasan, penjualan, kebutuhan stok).
- ✅ **Idempotency key** — mencegah transaksi duplikat saat jaringan gangguan.
- ✅ **Siap produksi dengan Docker** — dapat dijalankan dengan Docker Compose dan reverse proxy (Nginx/Caddy).

---

## 🚀 Teknologi yang Digunakan

| Komponen | Versi | Keterangan |
|----------|-------|------------|
| Next.js | 16.5.2 | App Router, Output Standalone |
| React | 19.3.1 | Antarmuka pengguna |
| TypeScript | 5.x | Type safety |
| Prisma | 7.10.1 | ORM untuk database |
| Database | MySQL / MariaDB | Penyimpanan data utama |
| Auth | Better Auth 1.7.x | Autentikasi berbasis sesi |
| Pembayaran | Midtrans Client 1.4.x | QRIS & pembayaran digital |
| UI | Tailwind CSS 4, shadcn/ui, Radix UI | Komponen antarmuka |
| Container | Docker, Docker Compose | Deployment produksi |

---

## 📋 Prasyarat

Sebelum memulai, pastikan komputer Anda sudah menginstal:

1. **Node.js** (versi 18 atau lebih baru) — [unduh di sini](https://nodejs.org)
2. **Package manager** — npm, pnpm, yarn, atau bun
3. **MySQL / MariaDB** — versi 8 atau lebih baru (bisa pakai [Laragon](https://laragon.org), XAMPP, atau Docker)
4. **Git** — untuk clone repository
5. **(Opsional untuk produksi)** Docker dan Docker Compose

---

## 📦 Fitur Utama

- 🏢 **Manajemen Cabang (Outlet):** Tambah, edit, dan hapus cabang dengan slug otomatis.
- 👥 **Manajemen Staff:** Role OWNER, MANAGER, dan CASHIER dengan akses terpadu per cabang.
- 📋 **Katalog Menu:** Produk, kategori, stok, dan override katalog per cabang.
- 💰 **Transaksi Penjualan:** Tunai, QRIS Midtrans, transfer, dan pay later dengan idempotency key.
- 🕐 **Shift Kasir:** Buka/tutup shift, estimasi kas laci, dan audit selisih kas.
- 📱 **Pembayaran QRIS:** Webhook server-to-server Midtrans dengan verifikasi signature.
- 📊 **Laporan:** Ringkasan penjualan, omzet, dan export Excel (3 sheet).
- 🏪 **Pengaturan Toko:** Brand name dan footer struk untuk halaman login dan cetak struk 58 mm.
- 🖨️ **Cetak Struk Thermal:** 58 mm untuk printer struk.
- 🔐 **Autentikasi Sesi:** Login, logout, dan manajemen sesi aman via Better Auth.

---

## 📂 Struktur Project

```
pos-warphi/
├── prisma/
│   ├── schema.prisma          # Skema database (User, Session, Outlet, Product, dll.)
│   ├── seed.ts                # Data awal untuk development
│   ├── migrations/            # File migrasi database
├── src/
│   ├── app/
│   │   ├── login/             # Halaman login
│   │   ├── pos/               # Halaman POS kasir
│   │   ├── dashboard/         # Halaman dashboard Owner/Manager
│   │   └── api/               # API Routes (REST)
│   ├── components/            # Komponen UI (shadcn/ui)
│   ├── lib/                   # Utilitas (auth, prisma, session, midtrans)
│   └── generated/             # Prisma Client (di-generate otomatis)
├── public/
│   └── brand/                 # Logo dan aset brand
├── .env.example               # Template variabel environment
├── .env                       # Variabel environment lokal (buat sendiri)
├── docker-compose.yml         # Orkestrasi container produksi
├── Dockerfile                 # Multi-stage build untuk produksi
├── DEPLOYMENT.md              # Panduan deploy produksi lengkap
└── README.md                  # Dokumentasi ini
```

---

## 🛠️ Instalasi dan Setup (Langkah demi Langkah — Untuk Testing Lokal)

Bagian ini khusus untuk Anda yang ingin mencoba project ini di komputer lokal (development). Tidak perlu Docker, reverse proxy, atau domain produksi.

### Langkah 1: Clone Repository

```bash
git clone https://github.com/username/pos-warphi.git
cd pos-warphi
```

*(Ganti `username` dengan nama repository asli Anda.)*

### Langkah 2: Install Dependencies

```bash
npm install
# atau
pnpm install
# atau
yarn install
# atau
bun install
```

### Langkah 3: Salin dan Konfigurasi Environment (.env)

Buat file `.env` di root project dengan menyalin `.env.example`:

```bash
cp .env.example .env
```

Buka file `.env` dengan editor teks (Notepad, VS Code, dll.) dan isi sesuai environment lokal Anda:

```env
DATABASE_URL="mysql://root:@127.0.0.1:3306/pos_warphi"
BETTER_AUTH_SECRET="isi-dengan-random-secret-minimal-32-karakter"
BETTER_AUTH_URL="http://localhost:3000"
BETTER_AUTH_TRUSTED_ORIGINS="http://localhost:3000"
MIDTRANS_SERVER_KEY="SB-Mid-server-xxxx"
MIDTRANS_CLIENT_KEY="SB-Mid-client-xxxx"
MIDTRANS_IS_PRODUCTION="false"
```

#### Apa yang Perlu Di-Set dan Sumber URL-nya (Lokal)

| Variabel | Apa yang Di-Set untuk Lokal | Sumber / Cara Mendapatkan URL-nya |
|----------|----------------------------|-----------------------------------|
| `DATABASE_URL` | `mysql://root:@127.0.0.1:3306/pos_warphi` | Buat database `pos_warphi` di MySQL lokal (Laragon, XAMPP, atau Docker). Default username biasanya `root` dan password kosong. |
| `BETTER_AUTH_SECRET` | String random minimal 32 karakter (contoh: `aBcD1234...`) | Jalankan perintah berikut di terminal/CMD:<br>`openssl rand -base64 48`<br>Salin hasilnya ke sini. |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Ini adalah alamat aplikasi saat development. Setelah jalankan `npm run dev`, Next.js akan menampilkan `localhost:3000` di terminal. Gunakan URL itu. |
| `BETTER_AUTH_TRUSTED_ORIGINS` | `http://localhost:3000` | Sama dengan `BETTER_AUTH_URL`. Jika ingin mengakses dari HP dalam satu WiFi, tambahkan IP komputer: `http://192.168.x.x:3000`. Pisahkan dengan komma jika lebih dari satu. |
| `MIDTRANS_SERVER_KEY` | `SB-Mid-server-xxxx` | Login ke [Midtrans Dashboard](https://dashboard.midtrans.com) → Settings → Access Keys → pilih **Sandbox** → salin **Server Key**. |
| `MIDTRANS_CLIENT_KEY` | `SB-Mid-client-xxxx` | Sama di atas, salin **Client Key** dari halaman Access Keys Midtrans. |
| `MIDTRANS_IS_PRODUCTION` | `false` | Wajib `false` untuk testing lokal dengan sandbox Midtrans. |

> **Tip:** Untuk generate `BETTER_AUTH_SECRET` yang aman, jalankan perintah berikut di terminal:
> ```bash
> openssl rand -base64 48
> ```

### Langkah 4: Setup Database

#### 4a. Buat Database

Buat database kosong bernama `pos_warphi` di MySQL/MariaDB Anda. Contoh menggunakan MySQL CLI:

```sql
CREATE DATABASE pos_warphi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Atau buat melalui phpMyAdmin (Laragon/XAMPP) dengan nama database `pos_warphi`.

#### 4b. Jalankan Migrasi

Migrasi akan membuat semua tabel yang diperlukan (User, Session, Outlet, Product, Transaction, dll.).

```bash
npm run db:migrate:deploy
```

#### 4c. Jalankan Seed (Data Awal)

Seed akan membuat akun default, outlet, kategori, dan produk contoh untuk pengujian development.

```bash
npm run db:seed
```

> **Catatan:** Jangan menjalankan `seed` di database produksi karena itu akan mereset kredensial akun default.

### Langkah 5: Menjalankan Project (Development)

```bash
npm run dev
```

Buka browser dan kunjungi: [http://localhost:3000](http://localhost:3000)

Jika setup berhasil, Anda akan melihat halaman login. Gunakan akun default berikut:

| Role | Email | Password | PIN |
|------|-------|----------|-----|
| Owner | owner@warphi.com | warphi123 | 123456 |
| Manager | manager.pusat@warphi.com | warphi123 | 112233 |
| Cashier | kasir.pusat@warphi.com | warphi123 | 1234 |

---

## 🔐 Autentikasi dan Role

Project ini menggunakan **[Better Auth](https://better-auth.com)** dengan model **session-based** (bukan JWT).

### Mengapa Session-Based (bukan JWT)?

- **Pencabutan akses instan:** Jika akun staff dinonaktifkan, sesi dapat dihapus segera dari database dan akses terputus tanpa menunggu token expired.
- **Data selalu segar:** Setiap permintaan memeriksa role dan daftar outlet secara langsung dari database, sehingga perubahan hak akses berlaku segera.
- **Aman untuk browser:** Session disimpan dalam cookie `http-only`, dilindungi dari serangan XSS.
- **Cocok dengan Next.js:** Terintegrasi langsung dengan App Router dan API Routes.

### Role dan Akses

| Role | Akses Utama |
|------|-------------|
| **OWNER** | Kelola semua cabang, staff, katalog menu, pengaturan toko, dan laporan global. |
| **MANAGER** | Kelola cabang yang ditugaskan, stok, katalog override, dan akun cashier di cabangnya. |
| **CASHIER** | Operasi POS, buka/tutup shift, transaksi, dan cetak struk di cabang yang ditugaskan. |

---

## 📡 API Endpoints (Ringkasan)

Semua endpoint memerlukan sesi aktif kecuali yang dinyatakan lain.

| Kategori | Endpoint | Method | Keterangan |
|----------|----------|--------|------------|
| Auth | `/api/auth/[...all]` | GET/POST | Login, logout, session (Better Auth) |
| Auth | `/api/auth/session` | GET | Cek apakah session masih aktif |
| Pengaturan | `/api/settings` | GET/PATCH | Brand name dan footer struk |
| Cabang | `/api/outlets` | GET/POST | Daftar dan tambah cabang |
| Cabang | `/api/outlets/[id]` | GET/PATCH/DELETE | Detail, edit, hapus cabang |
| Staff | `/api/staff` | GET/POST/PATCH/DELETE | Kelola staff per cabang |
| Produk | `/api/categories` | GET/POST | Kelola kategori |
| Produk | `/api/products` | GET/POST/PATCH/DELETE | Kelola produk dan stok |
| Transaksi | `/api/transactions` | GET/POST | Daftar dan buat transaksi |
| Shift | `/api/shifts` | GET/POST | Buka/tutup shift kasir |
| Laporan | `/api/reports/summary` | GET | Ringkasan penjualan |
| Laporan | `/api/reports/export` | GET | Export Excel |
| Lainnya | `/api/upload` | POST | Upload gambar produk |
| Lainnya | `/api/webhooks/midtrans` | POST | Callback pembayaran QRIS |
| Lainnya | `/api/verify-pin` | POST | Verifikasi PIN supervisor |
| Lainnya | `/api/profile` | GET | Profil user login |

---

## 🐳 Deployment Produksi (Server/VPS)

Bagian ini khusus untuk Anda yang ingin me-rilis project ini ke server produksi (VPS, cloud, dll.). Membutuhkan Docker, Docker Compose, domain, dan database MySQL eksternal.

Lihat panduan lengkap di **[DEPLOYMENT.md](./DEPLOYMENT.md)**.

### A. Buat File `.env.production`

Salin template menjadi file produksi:

```bash
cp .env.production.example .env.production
```

Buka file `.env.production` dan isi **semua** nilai produksi:

```env
DATABASE_URL="mysql://user:password@db.example.com:3306/pos_warphi"
BETTER_AUTH_SECRET="generate-dengan-openssl-rand-base64-48"
BETTER_AUTH_URL="https://pos.example.com"
BETTER_AUTH_TRUSTED_ORIGINS="https://pos.example.com"
MIDTRANS_SERVER_KEY="Mid-server-xxxx"
MIDTRANS_CLIENT_KEY="Mid-client-xxxx"
MIDTRANS_IS_PRODUCTION="true"
```

#### Apa yang Perlu Di-Set dan Sumber URL-nya (Produksi)

| Variabel | Apa yang Di-Set untuk Produksi | Sumber / Cara Mendapatkan URL-nya |
|----------|-------------------------------|-----------------------------------|
| `DATABASE_URL` | `mysql://user:password@host:port/database` | Dari penyedia database (AWS RDS, DigitalOcean Managed MySQL, VPS sendiri, dll.). **URL-encode** karakter spesial di username/password (misal `@` menjadi `%40`). |
| `BETTER_AUTH_SECRET` | String random minimal 32 karakter | Jalankan di terminal: `openssl rand -base64 48`. Simpan hasilnya dengan aman, jangan share kepada siapa pun. |
| `BETTER_AUTH_URL` | `https://pos.example.com` | Domain produksi Anda dengan HTTPS. Beli domain (Namecheap, Niagahoster, dll.), arahkan DNS ke IP VPS, pasang SSL (Let's Encrypt via Nginx/Caddy). |
| `BETTER_AUTH_TRUSTED_ORIGINS` | `https://pos.example.com` | Sama dengan `BETTER_AUTH_URL`. Jika ada beberapa domain (misal dengan `www`), pisahkan komma: `https://pos.example.com,https://www.pos.example.com`. |
| `MIDTRANS_SERVER_KEY` | `Mid-server-xxxx` | Login ke [Midtrans Dashboard](https://dashboard.midtrans.com) → Settings → Access Keys → pilih **Production** → salin **Server Key**. |
| `MIDTRANS_CLIENT_KEY` | `Mid-client-xxxx` | Sama di atas, salin **Client Key** dari halaman Access Keys Midtrans. |
| `MIDTRANS_IS_PRODUCTION` | `true` | Wajib `true` setelah Anda sudah pakai production keys dan siap melayani pelanggan nyata. |

### B. Langkah Deployment Singkat

1. **Buat database MySQL 8 eksternal** dan pastikan bisa diakses dari Docker container.
2. Jalankan migrasi:

   ```bash
   docker compose build app migrate
   docker compose --profile ops run --rm migrate
   ```

3. Jalankan seeding (hanya sekali di awal):

   ```bash
   docker compose build seed
   docker compose --profile ops run --rm seed
   ```

4. Jalankan aplikasi:

   ```bash
   docker compose up -d app
   ```

5. **Konfigurasikan reverse proxy** (Nginx atau Caddy) untuk HTTPS ke `127.0.0.1:3000`.
6. Di Midtrans Dashboard, atur **Notification URL** menjadi:
   ```
   https://pos.example.com/api/webhooks/midtrans
   ```

> **Penting:** Jangan commit file `.env` atau `.env.production` ke git. Simpan kredensial rahasia dengan aman.

---

## 🛠️ Troubleshooting (Masalah Umum)

| Masalah | Kemungkinan Penyebab | Solusi |
|---------|---------------------|--------|
| `BETTER_AUTH_SECRET must be set to at least 32 characters` | Secret terlalu pendek atau belum diisi | Isi `BETTER_AUTH_SECRET` minimal 32 karakter di `.env` |
| Login gagal / 401 | `BETTER_AUTH_URL` tidak sesuai atau cookie diblokir | Pastikan `BETTER_AUTH_URL` sama dengan URL yang diakses browser |
| Build gagal (Prisma) | `DATABASE_URL` tidak valid atau database tidak bisa diakses | Periksa koneksi MySQL dan pastikan database `pos_warphi` sudah dibuat |
| Midtrans webhook tidak diterima | `MIDTRANS_IS_PRODUCTION` salah atau URL webhook salah | Gunakan `false` untuk sandbox dan set URL webhook di dashboard Midtrans |
| Gambar produk hilang | Volume Docker `product_uploads` tidak persisten | Periksa `docker volume ls` dan pastikan volume terdefinisi |

---

## 📄 Lisensi

Private — semua hak dilindungi.

---

Dibangun dengan ❤️ untuk pengelola warung kopi dan toko kecil.
