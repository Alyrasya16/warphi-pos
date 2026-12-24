# Project Rules: POS Warphi (Multi-Outlet Coffee Shop POS)

## Project Identity
- App Name: POS Warphi (Warung Kopi Multi-Cabang)
- Business Domain: Coffee Shop / F&B Multi-Outlet Management.
- Scope Boundary: Strictly 3 roles ONLY (`OWNER`, `MANAGER`, `CASHIER`). Do NOT add Customer or Kitchen roles/screens.

## Tech Stack & Architecture
- Framework: Next.js (App Router, TypeScript)
- Database: MySQL (Laragon Local `pos_warphi`) using Prisma ORM
- Auth: Better Auth (Email & Password, Session-based, dynamic `BETTER_AUTH_URL`)
- Payment Gateway: `midtrans-client` (Core API dynamic QRIS with auto-locked `gross_amount` + webhook verification, alongside `QRIS_MANUAL` fallback)
- Image Processing: `sharp` (auto-resize to 400x400px & convert to WebP, saved locally in `public/uploads/products/`)
- Reporting: `exceljs` (multi-sheet `.xlsx` export for bookkeeping and restock forecasting)
- UI: Tailwind CSS, shadcn/ui, Lucide React (Warm coffee-themed aesthetic: neutral/stone/amber accents)
- State Management: Zustand (for POS Cart & Screen Lock state)
- API Style: Use Next.js Route Handlers (`src/app/api/...`) for all mutations/queries so they can be tested via Postman.

## Store Branding & Responsive Design Rules (Micro to Macro)
1. Editable Main Store Brand & Thermal Receipt Print (`@media print`):
   - Store global branding settings (`brandName` defaulting to "WARPHI" and `receiptFooter` defaulting to "Terima kasih telah berkunjung!") in a `StoreSetting` model (single record `id: "default"`) accessible via `GET & PATCH /api/settings` (editable by `OWNER` only).
   - Thermal receipts (58mm), on-screen digital receipts, and app headers/login screen dynamically display `brandName` + the active `Outlet` details (`name`, `address`, `phone`) + `receiptFooter`.
   - **Strict Print Isolation (`@media print`):** When `window.print()` is triggered, ONLY the 58mm thermal receipt container (`width: 58mm`, margin `0`, high-contrast black monospace typography) may be printed; all background UI, modals, sidebars, and buttons MUST be hidden cleanly.
2. Responsive Design (Mobile, Tablet & Laptop — Micro to Macro):
   - **Micro Components:** Touch targets (`button`, `+`/`-` controls) minimum `min-h-11 min-w-11` (`44px`); all `<input>` elements use `text-base` (`16px`) to prevent mobile auto-zoom; use `tabular-nums` for prices/numbers and `truncate`/`line-clamp-2` for product titles.
   - **Medium Components:** Horizontal scrollable category tabs (`flex overflow-x-auto gap-2`); responsive modals/dialogs (`w-[95vw] sm:max-w-md md:max-w-lg max-h-[90vh] overflow-y-auto`); horizontal scrollable tables (`overflow-x-auto`) with `whitespace-nowrap` numeric columns.
   - **Macro Layouts:** Progressive container padding (`p-3 sm:p-4 md:p-6 lg:p-8`).
     - `/dashboard`: Collapsible sidebar/drawer on mobile, horizontal scrollable tables, stacked summary cards on mobile (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`).
     - `/pos`: Mobile (`< 768px`) uses `grid-cols-2` menu + sticky Floating Bottom Cart Bar opening a full Sheet/Drawer; Tablet (`768px–1024px`) uses `md:grid-cols-12` (`md:col-span-7 grid-cols-3` menu + `md:col-span-5` sticky cart); Laptop (`> 1024px`) uses `lg:grid-cols-12` (`lg:col-span-8 grid-cols-4` menu + `lg:col-span-4` sticky cart).

## Core Business Logic, Security & Roles
1. Roles & Profile Permissions:
   - `OWNER`: Full access, can edit all profiles, reset any staff password/PIN, assign staff to outlets (`UserOutlet`), manage master catalog, outlet tax rates, & `StoreSetting`, record `Expense`, and view/export global or filtered reports. Has a 6-digit `securityPin`.
   - `MANAGER`: Manages assigned outlet(s), has a 6-digit `securityPin` to approve post-payment voids/discounts. Can configure tax percentage (`taxRate`) for assigned outlet(s), edit/delete/reset password & PIN for `CASHIER` accounts assigned to that outlet, and manage its product stock/availability (shared catalog edits are OWNER-only). Can audit cashier shifts, record branch `Expense`, and view/export reports for assigned outlet(s). Can only edit own password/PIN.
   - `CASHIER`: Operates POS on assigned outlet & active `OPEN` shift, has a 4-digit `securityPin` for manual screen unlock. Can update own password & 4-digit `securityPin` via self-service Account Settings modal on `/pos` (cannot edit own name/role/outlet; if forgotten, must request reset from Manager/Owner). Can filter menu by category/search, view outlet transaction history filtered by `Hari Ini`, `Mingguan`, `Bulanan`, `Custom Tanggal`, and status (`PAID`/`PENDING`), view on-screen digital receipts and print 58mm physical thermal receipts (no WhatsApp integration), and close shift (which automatically triggers `signOut()` and redirects to `/login`).
2. Anti-Account Misuse & Audit Trail:
   - Active Cashier name must always be visible on the POS header and printed on receipts (`Kasir: [CashierName]`).
   - POS has a manual "Lock Screen" button requiring the logged-in cashier's 4-digit PIN to resume.
   - Removing or reducing items in the cart before checkout does not require supervisor approval.
   - Voiding a completed/paid transaction from transaction history or giving a manual discount requires a `MANAGER` or `OWNER` 6-digit PIN, logged in `approvedById`.
3. Coffee Shop Modifiers, Images & Notes:
   - Products have `costPrice` (`Decimal`), `basePrice` (`Decimal`), `modifierType` (`DRINK`, `FOOD`, or `NONE`), and optional `imageUrl` (`String?`).
   - Quick modifiers (stored as structured JSON object in `TransactionItem.modifiers`): `DRINK` (Hot, Normal Ice, Less Ice, No Ice | Normal Sugar, Less Sugar, No Sugar), `FOOD` (Not Spicy, Normal, Spicy, Extra Spicy) + custom `notes`.
4. Anti-Double Order, Daily Queue, Order Type & Out-of-Stock Integrity:
   - Daily Reset Order Numbering & Dine-In vs Takeaway: `Transaction` MUST have `orderNumber` (`Int`) and `customerName` (`String`). Before checkout on `/pos`, cashier selects order type:
     - `Dine-In`: selects Table Number (`Meja 01`–`Meja 15` or manual input), stored as `Meja XX` -> receipt prints `#001 - Meja 05`.
     - `Takeaway`: enters Customer Name, stored as `Takeaway - [CustomerName]` -> receipt prints `#002 - Takeaway - Andi`.
     - Inside `prisma.$transaction`, calculate `orderNumber` per `outletId` for the current calendar day (00:00 to 23:59 local time), resetting to `1` daily.
   - Out-of-Stock Protection: If `OutletProduct.stock <= 0` or `isAvailable` is false, the product card on `/pos` MUST be disabled (greyed out with "HABIS" badge) and unclickable. Cart item quantity cannot exceed available `stock`, and `POST /api/transactions` must reject checkout if requested quantity exceeds current database stock.
   - `Transaction` requires a unique `idempotencyKey` from frontend to prevent duplicate submissions.
   - Cart groups items by `productId + modifiers + notes`.
5. Payment, Cash Change Calculator & Stock Deduction Rules:
   - Supported `paymentMethod`: `CASH`, `QRIS_MIDTRANS`, `QRIS_MANUAL`, `TRANSFER`.
   - **Cash Change Calculator (`CASH`):** When `paymentMethod === 'CASH'`, cashier enters `cashReceived` (with quick buttons: `Uang Pas`, `20.000`, `50.000`, `100.000`), UI calculates `changeAmount = cashReceived - totalAmount` in real time, blocks checkout if `cashReceived < totalAmount`, and prints `Tunai Diterima` & `Kembalian` on the receipt.
   - For `CASH`, `QRIS_MANUAL`, and `TRANSFER`: create transaction as `PAID` and decrement `OutletProduct.stock` immediately inside `prisma.$transaction`.
   - For `QRIS_MIDTRANS`: create transaction as `PENDING`, call Midtrans Core API (`charge` QRIS) with exact `totalAmount`, return `qrisUrl` to frontend, and decrement `OutletProduct.stock` ONLY when `POST /api/webhooks/midtrans` verifies valid `signature_key` and `settlement` status.
   - Pay-Later (`PENDING` order): Cashiers can save an unpaid order (`paymentStatus = PENDING`) with a daily `orderNumber` so baristas can prepare it, then settle it later from Transaction History.
6. Transparent Bookkeeping, Excel Reporting & Restock Forecasting:
   - Track **Daily (`Harian`), Weekly (`Mingguan`), Monthly (`Bulanan`), and Custom Date** `Revenue` (Omzet), `Cash vs Online` breakdown, `Gross Profit` (`Omzet - HPP`), `Branch Expenses` (`Expense` model via `GET & POST /api/expenses`), and `Net Profit` (`Gross Profit - Expenses`) for both `MANAGER` (assigned outlets) and `OWNER` (all/filtered outlets).
   - Use `exceljs` via `GET /api/reports/export` (supports `?outletId=...&startDate=...&endDate=...&cashierId=...`) strictly honoring active dashboard filters and role access.
   - Generate a multi-sheet `.xlsx` workbook formatted with Rupiah currency (`#,##0`), dynamic filename matching filter criteria, and a **bold highlighted `TOTAL` (`SUM` formula) row at the bottom of every sheet**:
     1. `Pembukuan Penjualan`: Columns (`No`, `Waktu`, `Cabang`, `No. Pesanan & Meja/Pelanggan`, `Kasir`, `Metode Bayar`, `Subtotal`, `Pajak`, `Diskon`, `Total Omzet`, `Total Modal HPP`, `Laba Kotor`) + bottom `TOTAL` row + summary rows for `Total Biaya Operasional` and `Laba Bersih`.
     2. `Menu Terlaris`: Columns (`No`, `Nama Menu`, `Kategori`, `Harga Jual`, `Harga Modal`, `Terjual (Qty)`, `Total Omzet`, `Total Modal`, `Laba Kotor`) + bottom `TOTAL` row.
     3. `Kebutuhan Stok`: Columns (`No`, `Cabang`, `Nama Menu`, `Kategori`, `Sisa Stok`, `Rata-rata Terjual/Hari`, `Estimasi Habis (Hari)`, `Status Stok`, `Saran Restock`) + bottom `TOTAL` row.
