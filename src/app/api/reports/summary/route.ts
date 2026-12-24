import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasOutletAccess } from "@/lib/outlet-access";
import {
  addDaysToDateKey,
  getJakartaDateKey,
  getWeekStartDateKey,
  toDatabaseDate,
} from "@/lib/business-date";
import { prisma } from "@/lib/prisma";

const summaryQuerySchema = z
  .object({
    outletId: z.string().min(1).optional(),
    cashierId: z.string().min(1).optional(),
    period: z.enum(["DAY", "WEEK", "MONTH", "CUSTOM"]).default("CUSTOM"),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .strict();

const onlinePaymentMethods = [
  "QRIS_MIDTRANS",
  "QRIS_MANUAL",
  "TRANSFER",
] as const;

function jakartaStartOfDay(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000+07:00`);
}

async function summarizePeriod(
  outletIds: string[],
  startDate: string,
  endDate: string,
  cashierId?: string,
) {
  const where = {
    outletId: { in: outletIds },
    businessDate: {
      gte: toDatabaseDate(startDate),
      lte: toDatabaseDate(endDate),
    },
    paymentStatus: "PAID" as const,
    ...(cashierId ? { cashierId } : {}),
  };
  const expenseWhere = {
    outletId: { in: outletIds },
    expenseDate: {
      gte: toDatabaseDate(startDate),
      lte: toDatabaseDate(endDate),
    },
  };

  const [totals, payments, profitTransactions, expenses] = await Promise.all([
    prisma.transaction.aggregate({
      where,
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    prisma.transaction.groupBy({
      by: ["paymentMethod"],
      where,
      _sum: { totalAmount: true },
    }),
    prisma.transaction.findMany({
      where,
      select: {
        totalAmount: true,
        items: {
          select: {
            costPrice: true,
            quantity: true,
          },
        },
      },
    }),
    prisma.expense.aggregate({
      where: expenseWhere,
      _sum: { amount: true },
    }),
  ]);

  const totalByMethod = new Map(
    payments.map((payment) => [
      payment.paymentMethod,
      payment._sum.totalAmount ?? new Prisma.Decimal(0),
    ]),
  );
  const revenue = totals._sum.totalAmount ?? new Prisma.Decimal(0);
  const cashSales = totalByMethod.get("CASH") ?? new Prisma.Decimal(0);
  const onlineSales = onlinePaymentMethods.reduce(
    (total, method) =>
      total.plus(totalByMethod.get(method) ?? new Prisma.Decimal(0)),
    new Prisma.Decimal(0),
  );
  const grossProfit = profitTransactions.reduce((total, transaction) => {
    const cost = transaction.items.reduce(
      (itemTotal, item) =>
        itemTotal.plus(item.costPrice.mul(item.quantity)),
      new Prisma.Decimal(0),
    );
    return total.plus(transaction.totalAmount).minus(cost);
  }, new Prisma.Decimal(0));
  const expensesTotal = expenses._sum.amount ?? new Prisma.Decimal(0);

  return {
    revenue: revenue.toString(),
    cashSales: cashSales.toString(),
    onlineSales: onlineSales.toString(),
    grossProfit: grossProfit.toString(),
    expenses: expensesTotal.toString(),
    netProfit: grossProfit.minus(expensesTotal).toString(),
    orderCount: totals._count._all,
  };
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role === "CASHIER") {
    return Response.json(
      { error: "Ringkasan keuangan hanya tersedia untuk OWNER dan MANAGER." },
      { status: 403 },
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const parsed = summaryQuerySchema.safeParse({
    outletId: searchParams.get("outletId") ?? undefined,
    cashierId: searchParams.get("cashierId") ?? undefined,
    period: searchParams.get("period") ?? "CUSTOM",
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        error: "Filter ringkasan tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const today = getJakartaDateKey();
  const weekStartDate = getWeekStartDateKey(today);
  const monthStartDate = `${today.slice(0, 7)}-01`;
  const startDate =
    parsed.data.period === "DAY"
      ? today
      : parsed.data.period === "WEEK"
        ? weekStartDate
        : parsed.data.period === "MONTH"
          ? monthStartDate
          : (parsed.data.startDate ?? today);
  const endDate =
    parsed.data.period === "CUSTOM"
      ? (parsed.data.endDate ?? today)
      : today;

  if (startDate > endDate) {
    return Response.json(
      { error: "startDate tidak boleh lebih besar dari endDate." },
      { status: 400 },
    );
  }

  const requestedOutletId = parsed.data.outletId;

  if (
    requestedOutletId &&
    !hasOutletAccess(session.user, requestedOutletId)
  ) {
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
      { status: 403 },
    );
  }

  const outletIds = requestedOutletId
    ? [requestedOutletId]
    : session.user.outlets.map((outlet) => outlet.id);
  const cashierId = parsed.data.cashierId;

  if (cashierId && outletIds.length > 0) {
    const cashier = await prisma.user.findFirst({
      where: {
        id: cashierId,
        role: "CASHIER",
        outlets: { some: { outletId: { in: outletIds } } },
      },
      select: { id: true },
    });

    if (!cashier) {
      return Response.json(
        { error: "Kasir tidak ditemukan pada cabang yang dapat Anda akses." },
        { status: 403 },
      );
    }
  }

  if (outletIds.length === 0) {
    const empty = {
      revenue: "0.00",
      cashSales: "0.00",
      onlineSales: "0.00",
      grossProfit: "0.00",
      expenses: "0.00",
      netProfit: "0.00",
      orderCount: 0,
    };
    return Response.json({
      summary: empty,
      dailySummary: empty,
      weeklySummary: empty,
      monthlySummary: empty,
      shifts: [],
    });
  }

  const shiftEndDate = addDaysToDateKey(endDate, 1);
  const [summary, dailySummary, weeklySummary, monthlySummary, shifts] = await Promise.all([
    summarizePeriod(outletIds, startDate, endDate, cashierId),
    summarizePeriod(outletIds, today, today, cashierId),
    summarizePeriod(outletIds, weekStartDate, today, cashierId),
    summarizePeriod(outletIds, monthStartDate, today, cashierId),
    prisma.shift.findMany({
      where: {
        outletId: { in: outletIds },
        openedAt: {
          gte: jakartaStartOfDay(startDate),
          lt: jakartaStartOfDay(shiftEndDate),
        },
        ...(cashierId ? { userId: cashierId } : {}),
      },
      select: {
        id: true,
        openingCash: true,
        closingCash: true,
        cashDifference: true,
        openedAt: true,
        closedAt: true,
        outlet: { select: { name: true } },
        user: { select: { name: true } },
        transactions: {
          where: { paymentStatus: "PAID" },
          select: {
            paymentMethod: true,
            totalAmount: true,
          },
        },
      },
      orderBy: [{ openedAt: "desc" }, { id: "desc" }],
    }),
  ]);

  return Response.json({
    summary,
    dailySummary,
    weeklySummary,
    monthlySummary,
    shifts: shifts.map((shift) => {
      const shiftCashSales = shift.transactions.reduce(
        (total, transaction) =>
          transaction.paymentMethod === "CASH"
            ? total.plus(transaction.totalAmount)
            : total,
        new Prisma.Decimal(0),
      );
      const shiftOnlineSales = shift.transactions.reduce(
        (total, transaction) =>
          onlinePaymentMethods.some(
            (method) => method === transaction.paymentMethod,
          )
            ? total.plus(transaction.totalAmount)
            : total,
        new Prisma.Decimal(0),
      );

      return {
        id: shift.id,
        outletName: shift.outlet.name,
        cashierName: shift.user.name,
        openedAt: shift.openedAt,
        closedAt: shift.closedAt,
        openingCash: shift.openingCash.toString(),
        cashSales: shiftCashSales.toString(),
        onlineSales: shiftOnlineSales.toString(),
        closingCash: shift.closingCash?.toString() ?? null,
        cashDifference: shift.cashDifference?.toString() ?? null,
      };
    }),
  });
}
