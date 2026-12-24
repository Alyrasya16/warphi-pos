import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { prisma } from "@/lib/prisma";

const onlinePaymentMethods = [
  "QRIS_MIDTRANS",
  "QRIS_MANUAL",
  "TRANSFER",
] as const;

const cashAmountSchema = z
  .number()
  .finite()
  .min(0)
  .max(99_999_999.99)
  .refine(
    (amount) =>
      Math.abs(amount * 100 - Math.round(amount * 100)) < 0.000001,
    { message: "Jumlah kas maksimal dua angka desimal." },
  );

const shiftActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("OPEN"),
      outletId: z.string().min(1),
      startingCash: cashAmountSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("CLOSE"),
      outletId: z.string().min(1),
      endingCash: cashAmountSchema,
    })
    .strict(),
]);

class ShiftNotOpenError extends Error {}
class ShiftAlreadyClosedError extends Error {}

function isUniqueConflict(error: unknown) {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2002"
  );
}

function isMissingColumn(error: unknown) {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2022"
  );
}

function isSchemaMismatch(error: unknown) {
  if (isMissingColumn(error)) {
    return true;
  }

  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2021"
  );
}

function schemaMismatchResponse(error: unknown) {
  console.error("Skema database shift belum sinkron:", error);
  return Response.json(
    {
      error:
        "Kolom shift belum tersedia di database. Jalankan `npx prisma db execute --file prisma/manual/shift_cash_audit.sql` lalu coba lagi.",
    },
    { status: 503 },
  );
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "CASHIER") {
    return Response.json(
      { error: "Pemeriksaan shift POS hanya tersedia untuk CASHIER." },
      { status: 403 },
    );
  }

  const outletId = new URL(request.url).searchParams.get("outletId");

  if (!outletId) {
    return Response.json({ error: "Query outletId wajib diisi." }, { status: 400 });
  }

  if (!hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  const shift = await prisma.shift.findFirst({
    where: {
      userId: session.user.id,
      outletId,
      status: "OPEN",
    },
    select: {
      id: true,
      outletId: true,
      status: true,
      openingCash: true,
      openedAt: true,
    },
  });

  if (!shift) {
    return Response.json({ shift: null });
  }

  const payments = await prisma.transaction.groupBy({
    by: ["paymentMethod"],
    where: { shiftId: shift.id, paymentStatus: "PAID" },
    _sum: { totalAmount: true },
  });
  const cashSales =
    payments.find(({ paymentMethod }) => paymentMethod === "CASH")?._sum
      .totalAmount ?? new Prisma.Decimal(0);
  const onlineSales = payments
    .filter(({ paymentMethod }) =>
      onlinePaymentMethods.some((method) => method === paymentMethod),
    )
    .reduce(
      (total, payment) =>
        total.plus(payment._sum.totalAmount ?? new Prisma.Decimal(0)),
      new Prisma.Decimal(0),
    );

  return Response.json({
    shift: {
      ...shift,
      cashSales: cashSales.toString(),
      onlineSales: onlineSales.toString(),
      expectedCash: shift.openingCash.plus(cashSales).toString(),
    },
  });
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "CASHIER") {
    return Response.json(
      { error: "Hanya CASHIER yang dapat membuka atau menutup shift." },
      { status: 403 },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = shiftActionSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data shift tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const { outletId } = parsed.data;

  if (!hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: outletId, isActive: true },
    select: { id: true },
  });

  if (!outlet) {
    return Response.json({ error: "Cabang tidak ditemukan atau tidak aktif." }, { status: 404 });
  }

  if (parsed.data.action === "OPEN") {
    const existingShift = await prisma.shift.findFirst({
      where: {
        userId: session.user.id,
        outletId,
        status: "OPEN",
      },
      select: { id: true },
    });

    if (existingShift) {
      return Response.json(
        { error: "Anda sudah memiliki shift terbuka di cabang ini." },
        { status: 409 },
      );
    }

    const activeKey = createHash("sha256")
      .update(`${session.user.id}:${outletId}`)
      .digest("hex");

    try {
      const shift = await prisma.shift.create({
        data: {
          userId: session.user.id,
          outletId,
          activeKey,
          openingCash: new Prisma.Decimal(parsed.data.startingCash.toFixed(2)),
        },
        select: {
          id: true,
          outletId: true,
          status: true,
          openingCash: true,
          openedAt: true,
        },
      });

      return Response.json(
        {
          shift: {
            ...shift,
            cashSales: "0.00",
            onlineSales: "0.00",
            expectedCash: shift.openingCash.toString(),
          },
        },
        { status: 201 },
      );
    } catch (error) {
      if (isUniqueConflict(error)) {
        return Response.json(
          { error: "Anda sudah memiliki shift terbuka di cabang ini." },
          { status: 409 },
        );
      }

      if (isSchemaMismatch(error)) {
        return schemaMismatchResponse(error);
      }

      console.error("Gagal membuka shift:", error);
      return Response.json(
        { error: "Terjadi kesalahan saat membuka shift." },
        { status: 500 },
      );
    }
  }

  const endingCash = parsed.data.endingCash;

  try {
    const result = await prisma.$transaction(async (transaction) => {
      const shift = await transaction.shift.findFirst({
        where: {
          userId: session.user.id,
          outletId,
          status: "OPEN",
        },
      });

      if (!shift) {
        throw new ShiftNotOpenError();
      }

      const payments = await transaction.transaction.groupBy({
        by: ["paymentMethod"],
        where: {
          shiftId: shift.id,
          paymentStatus: "PAID",
        },
        _sum: { totalAmount: true },
      });
      const cashSales =
        payments.find(({ paymentMethod }) => paymentMethod === "CASH")?._sum
          .totalAmount ?? new Prisma.Decimal(0);
      const onlineSales = payments
        .filter(({ paymentMethod }) =>
          onlinePaymentMethods.some((method) => method === paymentMethod),
        )
        .reduce(
          (total, payment) =>
            total.plus(payment._sum.totalAmount ?? new Prisma.Decimal(0)),
          new Prisma.Decimal(0),
        );
      const expectedCash = shift.openingCash.plus(cashSales);
      const closingCash = new Prisma.Decimal(endingCash.toFixed(2));
      const cashDifference = closingCash.minus(expectedCash);
      const updated = await transaction.shift.updateMany({
        where: { id: shift.id, status: "OPEN" },
        data: {
          status: "CLOSED",
          closingCash,
          expectedCash,
          cashDifference,
          closedAt: new Date(),
          activeKey: null,
        },
      });

      if (updated.count !== 1) {
        throw new ShiftAlreadyClosedError();
      }

      const closedShift = await transaction.shift.findUniqueOrThrow({
        where: { id: shift.id },
        select: {
          id: true,
          outletId: true,
          status: true,
          openingCash: true,
          closingCash: true,
          expectedCash: true,
          cashDifference: true,
          openedAt: true,
          closedAt: true,
        },
      });
      return { shift: closedShift, cashSales, onlineSales };
    });

    return Response.json({
      shift: result.shift,
      cashSales: result.cashSales.toString(),
      onlineSales: result.onlineSales.toString(),
      cashDifference: result.shift.cashDifference,
    });
  } catch (error) {
    if (error instanceof ShiftNotOpenError) {
      return Response.json(
        { error: "Shift terbuka tidak ditemukan." },
        { status: 404 },
      );
    }

    if (error instanceof ShiftAlreadyClosedError) {
      return Response.json(
        { error: "Shift sudah ditutup oleh permintaan lain." },
        { status: 409 },
      );
    }

    if (isSchemaMismatch(error)) {
      return schemaMismatchResponse(error);
    }

    console.error("Gagal menutup shift:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat menutup shift." },
      { status: 500 },
    );
  }
}
