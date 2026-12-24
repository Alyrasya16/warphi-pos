import ExcelJS from "exceljs";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasOutletAccess } from "@/lib/outlet-access";
import { createSlug } from "@/lib/slug";
import {
  addDaysToDateKey,
  getJakartaDateKey,
  toDatabaseDate,
} from "@/lib/business-date";
import { prisma } from "@/lib/prisma";

const reportQuerySchema = z
  .object({
    outletId: z.string().min(1).optional(),
    cashierId: z.string().min(1).optional(),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .strict();

function sumItemCost(
  items: { costPrice: Prisma.Decimal; quantity: number }[],
) {
  return items.reduce(
    (total, item) => total.plus(item.costPrice.mul(item.quantity)),
    new Prisma.Decimal(0),
  );
}

function styleHeader(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF78350F" },
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

function styleTotalRow(row: ExcelJS.Row) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFEF3C7" },
    };
    cell.border = {
      top: { style: "medium", color: { argb: "FF78350F" } },
      bottom: { style: "medium", color: { argb: "FF78350F" } },
    };
  });
}

function addFormulaTotalRow(
  sheet: ExcelJS.Worksheet,
  dataEndRow: number,
  columns: number[],
) {
  const row = sheet.addRow([]);
  row.getCell(1).value = "TOTAL";
  for (const column of columns) {
    const letter = sheet.getColumn(column).letter;
    row.getCell(column).value = {
      formula: `SUM(${letter}2:${letter}${dataEndRow})`,
    };
  }
  styleTotalRow(row);
  return row;
}

function applyNumberFormat(sheet: ExcelJS.Worksheet, columns: number[]) {
  for (const column of columns) {
    sheet.getColumn(column).numFmt = "#,##0";
  }
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role === "CASHIER") {
    return Response.json(
      { error: "Laporan hanya tersedia untuk OWNER dan MANAGER." },
      { status: 403 },
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const parsed = reportQuerySchema.safeParse({
    outletId: searchParams.get("outletId") ?? undefined,
    cashierId: searchParams.get("cashierId") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        error: "Filter laporan tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const today = getJakartaDateKey();
  const startDate = parsed.data.startDate ?? addDaysToDateKey(today, -29);
  const endDate = parsed.data.endDate ?? today;
  if (startDate > endDate) {
    return Response.json(
      { error: "startDate tidak boleh lebih besar dari endDate." },
      { status: 400 },
    );
  }

  if (
    parsed.data.outletId &&
    !hasOutletAccess(session.user, parsed.data.outletId)
  ) {
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
      { status: 403 },
    );
  }

  const outletIds = parsed.data.outletId
    ? [parsed.data.outletId]
    : session.user.outlets.map((outlet) => outlet.id);
  if (outletIds.length === 0) {
    return Response.json(
      { error: "Tidak ada cabang aktif yang dapat dilaporkan." },
      { status: 400 },
    );
  }

  const cashierId = parsed.data.cashierId;
  let cashierName: string | undefined;
  if (cashierId) {
    const cashier = await prisma.user.findFirst({
      where: {
        id: cashierId,
        role: "CASHIER",
        outlets: { some: { outletId: { in: outletIds } } },
      },
      select: { id: true, name: true },
    });
    if (!cashier) {
      return Response.json(
        { error: "Kasir tidak ditemukan pada cabang yang dapat Anda akses." },
        { status: 403 },
      );
    }
    cashierName = cashier.name;
  }

  const startBusinessDate = toDatabaseDate(startDate);
  const endBusinessDate = toDatabaseDate(endDate);
  const sevenDayStartDate = toDatabaseDate(addDaysToDateKey(today, -6));
  const transactionWhere = {
    outletId: { in: outletIds },
    ...(cashierId ? { cashierId } : {}),
    paymentStatus: "PAID" as const,
  };

  const [
    transactions,
    outletProducts,
    recentTransactions,
    expenses,
    outlets,
  ] =
    await Promise.all([
      prisma.transaction.findMany({
        where: {
          ...transactionWhere,
          businessDate: {
            gte: startBusinessDate,
            lte: endBusinessDate,
          },
        },
        select: {
          id: true,
          outletId: true,
          orderNumber: true,
          createdAt: true,
          businessDate: true,
          customerName: true,
          paymentMethod: true,
          subtotalAmount: true,
          discountAmount: true,
          taxAmount: true,
          totalAmount: true,
          cashier: { select: { name: true } },
          outlet: { select: { name: true } },
          items: {
            select: {
              productId: true,
              productName: true,
              quantity: true,
              unitPrice: true,
              costPrice: true,
              lineTotal: true,
              product: {
                select: { category: { select: { name: true } } },
              },
            },
          },
        },
        orderBy: [{ businessDate: "desc" }, { createdAt: "desc" }],
      }),
      prisma.outletProduct.findMany({
        where: {
          outletId: { in: outletIds },
          product: { isActive: true },
        },
        select: {
          outletId: true,
          productId: true,
          stock: true,
          isAvailable: true,
          nameOverride: true,
          categoryOverride: { select: { name: true } },
          outlet: { select: { name: true } },
          product: {
            select: {
              name: true,
              category: { select: { name: true } },
            },
          },
        },
        orderBy: [{ outlet: { name: "asc" } }, { product: { name: "asc" } }],
      }),
      prisma.transaction.findMany({
        where: {
          ...transactionWhere,
          businessDate: {
            gte: sevenDayStartDate,
            lte: toDatabaseDate(today),
          },
        },
        select: {
          outletId: true,
          items: { select: { productId: true, quantity: true } },
        },
      }),
      prisma.expense.findMany({
        where: {
          outletId: { in: outletIds },
          expenseDate: {
            gte: startBusinessDate,
            lte: endBusinessDate,
          },
        },
        select: {
          amount: true,
        },
      }),
      prisma.outlet.findMany({
        where: { id: { in: outletIds } },
        select: { id: true, name: true },
      }),
    ]);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "POS Warphi";
  workbook.created = new Date();

  const bookkeeping = workbook.addWorksheet("Pembukuan Penjualan");
  bookkeeping.columns = [
    { header: "No", key: "number", width: 8 },
    { header: "Waktu", key: "time", width: 22 },
    { header: "Cabang", key: "outlet", width: 26 },
    { header: "No. Pesanan & Meja/Pelanggan", key: "order", width: 34 },
    { header: "Kasir", key: "cashier", width: 22 },
    { header: "Metode Bayar", key: "payment", width: 20 },
    { header: "Subtotal", key: "subtotal", width: 16 },
    { header: "Pajak", key: "tax", width: 14 },
    { header: "Diskon", key: "discount", width: 14 },
    { header: "Total Omzet", key: "total", width: 18 },
    { header: "Total Modal HPP", key: "cost", width: 20 },
    { header: "Laba Kotor", key: "profit", width: 18 },
  ];
  styleHeader(bookkeeping);

  for (const [index, transaction] of transactions.entries()) {
    const cost = sumItemCost(transaction.items);
    bookkeeping.addRow({
      number: index + 1,
      time: transaction.createdAt,
      outlet: transaction.outlet.name,
      order: `#${String(transaction.orderNumber).padStart(3, "0")} - ${transaction.customerName}`,
      cashier: transaction.cashier.name,
      payment: transaction.paymentMethod,
      subtotal: Number(transaction.subtotalAmount),
      tax: Number(transaction.taxAmount),
      discount: Number(transaction.discountAmount),
      total: Number(transaction.totalAmount),
      cost: Number(cost),
      profit: Number(transaction.totalAmount.minus(cost)),
    });
  }

  if (transactions.length === 0) {
    bookkeeping.addRow({ order: "Tidak ada penjualan pada periode ini" });
  }

  bookkeeping.getColumn(2).numFmt = "dd/mm/yyyy hh:mm";
  applyNumberFormat(bookkeeping, [7, 8, 9, 10, 11, 12]);

  const totalRevenue = transactions.reduce(
    (total, transaction) => total.plus(transaction.totalAmount),
    new Prisma.Decimal(0),
  );
  const totalCost = transactions.reduce(
    (total, transaction) => total.plus(sumItemCost(transaction.items)),
    new Prisma.Decimal(0),
  );
  const totalExpense = expenses.reduce(
    (total, expense) => total.plus(expense.amount),
    new Prisma.Decimal(0),
  );
  const expenseRow = bookkeeping.addRow(["Total Biaya Operasional"]);
  expenseRow.getCell(12).value = Number(totalExpense);
  expenseRow.getCell(12).numFmt = "#,##0";
  const netProfitRow = bookkeeping.addRow(["Laba Bersih"]);
  netProfitRow.getCell(12).value = Number(
    totalRevenue.minus(totalCost).minus(totalExpense),
  );
  netProfitRow.getCell(12).numFmt = "#,##0";
  netProfitRow.font = { bold: true };
  const bookkeepingDataEnd = Math.max(2, transactions.length + 1);
  addFormulaTotalRow(bookkeeping, bookkeepingDataEnd, [7, 8, 9, 10, 11, 12]);

  type ProductSales = {
    productName: string;
    categoryName: string;
    quantity: number;
    grossRevenue: Prisma.Decimal;
    revenue: Prisma.Decimal;
    cost: Prisma.Decimal;
  };
  const productSales = new Map<string, ProductSales>();
  for (const transaction of transactions) {
    let discountRemaining = transaction.discountAmount;
    for (const [index, item] of transaction.items.entries()) {
      const allocatedDiscount =
        index === transaction.items.length - 1
          ? discountRemaining
          : transaction.subtotalAmount.isZero()
            ? new Prisma.Decimal(0)
            : item.lineTotal
                .mul(transaction.discountAmount)
                .div(transaction.subtotalAmount)
                .toDecimalPlaces(2);
      discountRemaining = discountRemaining.minus(allocatedDiscount);
      const current = productSales.get(item.productId) ?? {
        productName: item.productName,
        categoryName: item.product.category.name,
        quantity: 0,
        grossRevenue: new Prisma.Decimal(0),
        revenue: new Prisma.Decimal(0),
        cost: new Prisma.Decimal(0),
      };
      current.quantity += item.quantity;
      current.grossRevenue = current.grossRevenue.plus(item.lineTotal);
      current.revenue = current.revenue.plus(
        item.lineTotal.minus(allocatedDiscount),
      );
      current.cost = current.cost.plus(
        item.costPrice.mul(item.quantity),
      );
      productSales.set(item.productId, current);
    }
  }

  const bestSellers = workbook.addWorksheet("Menu Terlaris");
  bestSellers.columns = [
    { header: "No", key: "number", width: 8 },
    { header: "Nama Menu", key: "product", width: 32 },
    { header: "Kategori", key: "category", width: 24 },
    { header: "Harga Jual", key: "price", width: 16 },
    { header: "Harga Modal", key: "unitCost", width: 16 },
    { header: "Terjual (Qty)", key: "quantity", width: 16 },
    { header: "Total Omzet", key: "revenue", width: 18 },
    { header: "Total Modal", key: "cost", width: 18 },
    { header: "Laba Kotor", key: "profit", width: 18 },
  ];
  styleHeader(bestSellers);
  const sortedProductSales = [...productSales.values()].sort(
    (left, right) => right.quantity - left.quantity,
  );

  for (const [index, product] of sortedProductSales.entries()) {
    bestSellers.addRow({
      number: index + 1,
      product: product.productName,
      category: product.categoryName,
      price: Number(product.grossRevenue.div(product.quantity)),
      unitCost: Number(product.cost.div(product.quantity)),
      quantity: product.quantity,
      revenue: Number(product.revenue),
      cost: Number(product.cost),
      profit: Number(product.revenue.minus(product.cost)),
    });
  }
  if (sortedProductSales.length === 0) {
    bestSellers.addRow({ product: "Tidak ada menu terjual pada periode ini" });
  }
  applyNumberFormat(bestSellers, [4, 5, 7, 8, 9]);
  applyNumberFormat(bestSellers, [6]);
  addFormulaTotalRow(bestSellers, Math.max(2, sortedProductSales.length + 1), [
    6, 7, 8, 9,
  ]);

  const quantitySoldByOutletProduct = new Map<string, number>();
  for (const transaction of recentTransactions) {
    for (const item of transaction.items) {
      const key = `${transaction.outletId}:${item.productId}`;
      quantitySoldByOutletProduct.set(
        key,
        (quantitySoldByOutletProduct.get(key) ?? 0) + item.quantity,
      );
    }
  }

  const restock = workbook.addWorksheet("Kebutuhan Stok");
  restock.columns = [
    { header: "No", key: "number", width: 8 },
    { header: "Cabang", key: "outlet", width: 26 },
    { header: "Nama Menu", key: "product", width: 32 },
    { header: "Kategori", key: "category", width: 24 },
    { header: "Sisa Stok", key: "stock", width: 14 },
    { header: "Rata-rata Terjual/Hari", key: "average", width: 24 },
    { header: "Estimasi Habis (Hari)", key: "days", width: 22 },
    { header: "Status Stok", key: "status", width: 20 },
    { header: "Saran Restock", key: "restock", width: 18 },
  ];
  styleHeader(restock);

  for (const [index, outletProduct] of outletProducts.entries()) {
    const key = `${outletProduct.outletId}:${outletProduct.productId}`;
    const averageDailySales =
      (quantitySoldByOutletProduct.get(key) ?? 0) / 7;
    const remainingDays =
      averageDailySales > 0
        ? outletProduct.stock / averageDailySales
        : undefined;
    const needsRestock =
      outletProduct.stock <= 0 ||
      (remainingDays !== undefined && remainingDays < 3);
    const recommendedRestock = Math.max(
      0,
      Math.ceil(averageDailySales * 7) - outletProduct.stock,
    );

    restock.addRow({
      number: index + 1,
      outlet: outletProduct.outlet.name,
      product: outletProduct.nameOverride ?? outletProduct.product.name,
      category:
        outletProduct.categoryOverride?.name ??
        outletProduct.product.category.name,
      stock: outletProduct.stock,
      average: Number(averageDailySales.toFixed(2)),
      days: remainingDays === undefined ? "—" : Number(remainingDays.toFixed(1)),
      status: needsRestock ? "PERLU RESTOCK" : "CUKUP",
      restock: recommendedRestock,
    });
  }
  if (outletProducts.length === 0) {
    restock.addRow({ product: "Tidak ada menu aktif pada cabang terpilih" });
  }
  applyNumberFormat(restock, [5, 9]);
  restock.getColumn(6).numFmt = "0.00";
  restock.getColumn(7).numFmt = "0.0";
  addFormulaTotalRow(restock, Math.max(2, outletProducts.length + 1), [
    5, 6, 9,
  ]);

  const file = await workbook.xlsx.writeBuffer();
  const filenameOutlet = parsed.data.outletId
    ? outlets.find((item) => item.id === parsed.data.outletId)
    : outlets.length === 1
      ? outlets[0]
      : undefined;
  const outletSlug = filenameOutlet
    ? createSlug(filenameOutlet.name)
    : "semua-cabang";
  const cashierSlug = cashierName ? `-kasir-${createSlug(cashierName)}` : "";

  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="laporan-${outletSlug}-${startDate}-${endDate}${cashierSlug}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
