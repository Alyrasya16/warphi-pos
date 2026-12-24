import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { getJakartaDateKey, toDatabaseDate } from "@/lib/business-date";
import {
  createMidtransCoreApi,
  MidtransConfigurationError,
} from "@/lib/midtrans";
import { findSupervisorForOutlet } from "@/lib/supervisor-approval";
import { prisma } from "@/lib/prisma";

const moneySchema = z
  .number()
  .finite()
  .min(0)
  .max(99_999_999.99)
  .refine(
    (amount) =>
      Math.abs(amount * 100 - Math.round(amount * 100)) < 0.000001,
    { message: "Jumlah maksimal dua angka desimal." },
  );

const discountPercentSchema = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .refine(
    (percent) =>
      Math.abs(percent * 100 - Math.round(percent * 100)) < 0.000001,
    { message: "Persentase maksimal dua angka desimal." },
  );

const checkoutSchema = z
  .object({
    outletId: z.string().min(1),
    idempotencyKey: z.string().trim().min(8).max(128),
    customerName: z.string().trim().min(1).max(120),
    discountPercent: discountPercentSchema.default(0),
    payLater: z.boolean().default(false),
    cashReceived: moneySchema.optional(),
    supervisorPin: z.string().regex(/^\d{6}$/).optional(),
    paymentMethod: z.enum([
      "CASH",
      "QRIS_MIDTRANS",
      "QRIS_MANUAL",
      "TRANSFER",
    ]),
    items: z
      .array(
        z
          .object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(100),
            modifiers: z.record(z.string(), z.string()).optional(),
            notes: z.string().trim().max(500).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict()
  .superRefine(
    (
      {
        discountPercent,
        supervisorPin,
        paymentMethod,
        payLater,
        cashReceived,
      },
      context,
    ) => {
      if (discountPercent > 0 && !supervisorPin) {
        context.addIssue({
          code: "custom",
          path: ["supervisorPin"],
          message: "PIN supervisor wajib untuk memberikan diskon.",
        });
      }
      if (!payLater && paymentMethod === "CASH" && cashReceived === undefined) {
        context.addIssue({
          code: "custom",
          path: ["cashReceived"],
          message: "Uang diterima wajib diisi untuk pembayaran tunai.",
        });
      }
      if (
        (paymentMethod !== "CASH" || payLater) &&
        cashReceived !== undefined
      ) {
        context.addIssue({
          code: "custom",
          path: ["cashReceived"],
          message: "Uang diterima hanya berlaku untuk pembayaran tunai.",
        });
      }
    },
  );

const transactionListQuerySchema = z
  .object({
    outletId: z.string().min(1),
    status: z.enum(["ALL", "PAID", "PENDING"]).default("ALL"),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .strict();

const transactionActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("SETTLE"),
      transactionId: z.string().min(1),
      paymentMethod: z.enum([
        "CASH",
        "QRIS_MIDTRANS",
        "QRIS_MANUAL",
        "TRANSFER",
      ]),
      cashReceived: moneySchema.optional(),
    })
    .strict()
    .superRefine(({ paymentMethod, cashReceived }, context) => {
      if (paymentMethod === "CASH" && cashReceived === undefined) {
        context.addIssue({
          code: "custom",
          path: ["cashReceived"],
          message: "Uang diterima wajib diisi untuk pembayaran tunai.",
        });
      }
      if (paymentMethod !== "CASH" && cashReceived !== undefined) {
        context.addIssue({
          code: "custom",
          path: ["cashReceived"],
          message: "Uang diterima hanya berlaku untuk pembayaran tunai.",
        });
      }
    }),
  z
    .object({
      action: z.literal("VOID"),
      transactionId: z.string().min(1),
      supervisorPin: z.string().regex(/^\d{6}$/),
    })
    .strict(),
]);

class CheckoutError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

function isUniqueConflict(error: unknown) {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "P2002"
  );
}

const qrisResponseSchema = z
  .object({
    actions: z
      .array(
        z.object({
          name: z.string(),
          url: z.string().url(),
        }),
      )
      .optional(),
  })
  .passthrough();

async function findReceiptTransaction(transactionId: string) {
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: {
      id: true,
      orderNumber: true,
      customerName: true,
      subtotalAmount: true,
      discountAmount: true,
      taxAmount: true,
      totalAmount: true,
      cashReceived: true,
      changeAmount: true,
      paymentMethod: true,
      paymentStatus: true,
      isPayLater: true,
      qrisUrl: true,
      createdAt: true,
      cashier: { select: { name: true } },
      items: {
        select: {
          productName: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          modifiers: true,
          notes: true,
        },
      },
    },
  });
  const { cashier, ...details } = transaction;
  return { ...details, cashierName: cashier.name };
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "CASHIER") {
    return Response.json(
      { error: "Riwayat transaksi shift hanya tersedia untuk CASHIER." },
      { status: 403 },
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const parsed = transactionListQuerySchema.safeParse({
    outletId: searchParams.get("outletId"),
    status: searchParams.get("status") ?? "ALL",
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        error: "Filter riwayat transaksi tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const { outletId, status } = parsed.data;

  if (!hasOutletAccess(session.user, outletId)) {
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
      { status: 403 },
    );
  }

  const today = getJakartaDateKey();
  const startDate = parsed.data.startDate ?? today;
  const endDate = parsed.data.endDate ?? today;

  if (startDate > endDate) {
    return Response.json(
      { error: "startDate tidak boleh lebih besar dari endDate." },
      { status: 400 },
    );
  }

  const shift = await prisma.shift.findFirst({
    where: {
      userId: session.user.id,
      outletId,
      status: "OPEN",
    },
    select: { id: true },
  });

  const transactions = await prisma.transaction.findMany({
    where: {
      outletId,
      cashierId: session.user.id,
      businessDate: {
        gte: toDatabaseDate(startDate),
        lte: toDatabaseDate(endDate),
      },
      ...(status === "ALL" ? {} : { paymentStatus: status }),
    },
    select: {
      id: true,
      shiftId: true,
      businessDate: true,
      orderNumber: true,
      customerName: true,
      subtotalAmount: true,
      discountAmount: true,
      taxAmount: true,
      totalAmount: true,
      cashReceived: true,
      changeAmount: true,
      paymentMethod: true,
      paymentStatus: true,
      isPayLater: true,
      qrisUrl: true,
      createdAt: true,
      cashier: { select: { name: true } },
      approver: { select: { name: true } },
      items: {
        select: {
          productName: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          modifiers: true,
          notes: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { orderNumber: "desc" }],
  });

  return Response.json({
    shiftId: shift?.id ?? null,
    transactions: transactions.map(({ cashier, approver, ...transaction }) => ({
      ...transaction,
      cashierName: cashier.name,
      approvedByName: approver?.name ?? null,
    })),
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
      { error: "Checkout hanya tersedia untuk CASHIER." },
      { status: 403 },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = checkoutSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data checkout tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  if (!hasOutletAccess(session.user, input.outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  const existingTransaction = await prisma.transaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    select: { id: true },
  });

  if (existingTransaction) {
    return Response.json(
      { error: "idempotencyKey sudah pernah digunakan." },
      { status: 409 },
    );
  }

  const shift = await prisma.shift.findFirst({
    where: {
      userId: session.user.id,
      outletId: input.outletId,
      status: "OPEN",
    },
    select: { id: true },
  });

  if (!shift) {
    return Response.json(
      { error: "Buka shift di cabang ini sebelum checkout." },
      { status: 409 },
    );
  }

  const supervisor = input.supervisorPin
    ? await findSupervisorForOutlet(input.outletId, input.supervisorPin)
    : null;

  if (input.supervisorPin && !supervisor) {
    return Response.json(
      { error: "PIN supervisor tidak valid untuk cabang ini." },
      { status: 403 },
    );
  }

  if (input.discountPercent > 0 && !supervisor) {
    return Response.json(
      { error: "Persetujuan supervisor diperlukan untuk diskon." },
      { status: 403 },
    );
  }

  let midtransCoreApi: ReturnType<typeof createMidtransCoreApi> | undefined;

  if (input.paymentMethod === "QRIS_MIDTRANS" && !input.payLater) {
    try {
      midtransCoreApi = createMidtransCoreApi();
    } catch (error) {
      if (error instanceof MidtransConfigurationError) {
        console.error("Konfigurasi Midtrans belum lengkap:", error.message);
        return Response.json(
          { error: "Pembayaran QRIS Midtrans belum dikonfigurasi." },
          { status: 503 },
        );
      }

      throw error;
    }
  }

  const paidImmediately =
    !input.payLater && input.paymentMethod !== "QRIS_MIDTRANS";
  const requestedQuantities = new Map<string, number>();

  for (const item of input.items) {
    requestedQuantities.set(
      item.productId,
      (requestedQuantities.get(item.productId) ?? 0) + item.quantity,
    );
  }

  let createdTransaction;

  try {
    createdTransaction = await prisma.$transaction(async (transaction) => {
      const duplicate = await transaction.transaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: { id: true },
      });

      if (duplicate) {
        throw new CheckoutError(
          "idempotencyKey sudah pernah digunakan.",
          409,
        );
      }

      const activeShift = await transaction.shift.findFirst({
        where: {
          id: shift.id,
          userId: session.user.id,
          outletId: input.outletId,
          status: "OPEN",
        },
        select: { id: true },
      });

      if (!activeShift) {
        throw new CheckoutError("Shift sudah ditutup.", 409);
      }

      const productIds = [...requestedQuantities.keys()];
      const inventory = await transaction.outletProduct.findMany({
        where: {
          outletId: input.outletId,
          productId: { in: productIds },
          product: { isActive: true },
        },
        select: {
          productId: true,
          stock: true,
          isAvailable: true,
          nameOverride: true,
          costPriceOverride: true,
          basePriceOverride: true,
          product: {
            select: {
              name: true,
              costPrice: true,
              basePrice: true,
            },
          },
        },
      });
      const inventoryByProduct = new Map(
        inventory.map((outletProduct) => [
          outletProduct.productId,
          outletProduct,
        ]),
      );

      for (const [productId, quantity] of requestedQuantities) {
        const outletProduct = inventoryByProduct.get(productId);

        if (!outletProduct) {
          throw new CheckoutError(
            "Satu atau lebih menu tidak tersedia di cabang ini.",
            400,
          );
        }

        const productName =
          outletProduct.nameOverride ?? outletProduct.product.name;
        if (outletProduct.stock <= 0 || !outletProduct.isAvailable) {
          throw new CheckoutError(
            `${productName} sedang habis.`,
            400,
          );
        }

        if (quantity > outletProduct.stock) {
          throw new CheckoutError(
            `Stok ${productName} tidak mencukupi.`,
            400,
          );
        }
      }

      const items = input.items.map((item) => {
        const outletProduct = inventoryByProduct.get(item.productId);

        if (!outletProduct) {
          throw new CheckoutError(
            "Satu atau lebih menu tidak tersedia di cabang ini.",
            400,
          );
        }

        const unitPrice =
          outletProduct.basePriceOverride ?? outletProduct.product.basePrice;
        return {
          productId: item.productId,
          productName:
            outletProduct.nameOverride ?? outletProduct.product.name,
          quantity: item.quantity,
          unitPrice,
          costPrice:
            outletProduct.costPriceOverride ?? outletProduct.product.costPrice,
          lineTotal: unitPrice.mul(item.quantity),
          modifiers: item.modifiers,
          notes: item.notes,
        };
      });
      const subtotalAmount = items.reduce(
        (total, item) => total.plus(item.lineTotal),
        new Prisma.Decimal(0),
      );

      const discountAmount = subtotalAmount
        .mul(input.discountPercent)
        .div(100)
        .toDecimalPlaces(2);

      if (supervisor) {
        const approverStillAuthorized = await transaction.user.findFirst({
          where: {
            id: supervisor.id,
            OR: [
              { role: "OWNER" },
              {
                role: "MANAGER",
                outlets: { some: { outletId: input.outletId } },
              },
            ],
          },
          select: { id: true },
        });

        if (!approverStillAuthorized) {
          throw new CheckoutError(
            "Persetujuan supervisor tidak lagi berlaku untuk cabang ini.",
            403,
          );
        }
      }

      const outlet = await transaction.outlet.findUnique({
        where: { id: input.outletId },
        select: { taxRate: true },
      });

      if (!outlet) {
        throw new CheckoutError("Cabang tidak ditemukan.", 404);
      }

      const taxableAmount = subtotalAmount.minus(discountAmount);
      const taxAmount = taxableAmount
        .mul(outlet.taxRate)
        .div(100)
        .toDecimalPlaces(2);
      const totalAmount = taxableAmount.plus(taxAmount);

      if (totalAmount.greaterThan("99999999.99")) {
        throw new CheckoutError(
          "Total transaksi melebihi batas maksimum.",
          400,
        );
      }

      const cashReceivedAmount =
        input.cashReceived === undefined
          ? null
          : new Prisma.Decimal(input.cashReceived.toFixed(2));

      if (
        paidImmediately &&
        input.paymentMethod === "CASH" &&
        (!cashReceivedAmount || cashReceivedAmount.lessThan(totalAmount))
      ) {
        throw new CheckoutError(
          "Uang yang diterima kurang dari total pembayaran.",
          400,
        );
      }

      const changeAmount =
        paidImmediately &&
        input.paymentMethod === "CASH" &&
        cashReceivedAmount
          ? cashReceivedAmount.minus(totalAmount)
          : null;

      const businessDate = toDatabaseDate(getJakartaDateKey());
      const lastOrder = await transaction.transaction.findFirst({
        where: {
          outletId: input.outletId,
          businessDate,
        },
        orderBy: { orderNumber: "desc" },
        select: { orderNumber: true },
      });
      const orderNumber = (lastOrder?.orderNumber ?? 0) + 1;
      const order = await transaction.transaction.create({
        data: {
          outletId: input.outletId,
          cashierId: session.user.id,
          shiftId: activeShift.id,
          orderNumber,
          businessDate,
          customerName: input.customerName,
          idempotencyKey: input.idempotencyKey,
          subtotalAmount,
          discountAmount,
          taxAmount,
          totalAmount,
          cashReceived: cashReceivedAmount,
          changeAmount,
          approvedById: supervisor?.id,
          paymentMethod: input.paymentMethod,
          paymentStatus: paidImmediately ? "PAID" : "PENDING",
          isPayLater: input.payLater,
          paidAt: paidImmediately ? new Date() : null,
          items: {
            create: items.map((item) => ({
              productId: item.productId,
              productName: item.productName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              costPrice: item.costPrice,
              lineTotal: item.lineTotal,
              ...(item.modifiers ? { modifiers: item.modifiers } : {}),
              ...(item.notes ? { notes: item.notes } : {}),
            })),
          },
        },
        select: {
          id: true,
          outletId: true,
          shiftId: true,
          orderNumber: true,
          businessDate: true,
          customerName: true,
          subtotalAmount: true,
          discountAmount: true,
          taxAmount: true,
          totalAmount: true,
          cashReceived: true,
          changeAmount: true,
          paymentMethod: true,
          paymentStatus: true,
          isPayLater: true,
          qrisUrl: true,
          createdAt: true,
          cashier: { select: { name: true } },
          items: {
            select: {
              productId: true,
              productName: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
              modifiers: true,
              notes: true,
            },
          },
        },
      });

      if (paidImmediately) {
        for (const [productId, quantity] of requestedQuantities) {
          const updated = await transaction.outletProduct.updateMany({
            where: {
              outletId: input.outletId,
              productId,
              isAvailable: true,
              stock: { gte: quantity },
            },
            data: { stock: { decrement: quantity } },
          });

          if (updated.count !== 1) {
            throw new CheckoutError(
              "Stok berubah saat checkout. Muat ulang menu dan coba lagi.",
              400,
            );
          }
        }
      }

      return order;
    });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return Response.json({ error: error.message }, { status: error.statusCode });
    }

    if (isUniqueConflict(error)) {
      return Response.json(
        {
          error:
            "idempotencyKey sudah digunakan atau nomor antrean baru saja diambil. Coba lagi.",
        },
        { status: 409 },
      );
    }

    console.error("Gagal membuat transaksi:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat checkout." },
      { status: 500 },
    );
  }

  if (
    input.payLater ||
    input.paymentMethod !== "QRIS_MIDTRANS" ||
    !midtransCoreApi
  ) {
    return Response.json(
      {
        transaction: {
          ...createdTransaction,
          cashierName: createdTransaction.cashier.name,
        },
      },
      { status: 201 },
    );
  }

  let chargeResponse: unknown;

  try {
    chargeResponse = await midtransCoreApi.charge({
      payment_type: "qris",
      transaction_details: {
        order_id: createdTransaction.id,
        gross_amount: Number(createdTransaction.totalAmount.toFixed(2)),
      },
      qris: { acquirer: "gopay" },
    });
  } catch (error) {
    console.error("Midtrans QRIS charge gagal:", error);
    return Response.json(
      {
        error: "Midtrans belum mengembalikan QRIS. Transaksi tetap pending.",
        transactionId: createdTransaction.id,
      },
      { status: 502 },
    );
  }

  const parsedCharge = qrisResponseSchema.safeParse(chargeResponse);
  const qrisUrl = parsedCharge.success
    ? parsedCharge.data.actions?.find(
        (action) => action.name === "generate-qr-code",
      )?.url
    : undefined;

  if (!qrisUrl || new URL(qrisUrl).protocol !== "https:") {
    console.error("Respons Midtrans QRIS tidak berisi URL kode QR yang valid.");
    return Response.json(
      {
        error: "Midtrans tidak mengembalikan URL QRIS yang valid.",
        transactionId: createdTransaction.id,
      },
      { status: 502 },
    );
  }

  const updatedTransaction = await prisma.transaction.update({
    where: { id: createdTransaction.id },
    data: { qrisUrl },
    select: {
      id: true,
      outletId: true,
      shiftId: true,
      orderNumber: true,
      businessDate: true,
      customerName: true,
      subtotalAmount: true,
      discountAmount: true,
      taxAmount: true,
      totalAmount: true,
      cashReceived: true,
      changeAmount: true,
      paymentMethod: true,
      paymentStatus: true,
      isPayLater: true,
      qrisUrl: true,
      createdAt: true,
      cashier: { select: { name: true } },
      items: {
        select: {
          productId: true,
          productName: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          modifiers: true,
          notes: true,
        },
      },
    },
  });

  return Response.json(
    {
      transaction: {
        ...updatedTransaction,
        cashierName: updatedTransaction.cashier.name,
      },
      qrisUrl,
    },
    { status: 201 },
  );
}

class TransactionActionError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

export async function PATCH(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "CASHIER") {
    return Response.json(
      { error: "Aksi transaksi shift hanya tersedia untuk CASHIER." },
      { status: 403 },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Body harus berupa JSON yang valid." },
      { status: 400 },
    );
  }

  const parsed = transactionActionSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data aksi transaksi tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  if (parsed.data.action === "SETTLE") {
    return settlePendingTransaction(
      session.user.id,
      parsed.data.transactionId,
      parsed.data.paymentMethod,
      parsed.data.cashReceived,
    );
  }

  return voidPaidTransaction(
    session.user.id,
    parsed.data.transactionId,
    parsed.data.supervisorPin,
  );
}

async function settlePendingTransaction(
  cashierId: string,
  transactionId: string,
  paymentMethod: "CASH" | "QRIS_MIDTRANS" | "QRIS_MANUAL" | "TRANSFER",
  cashReceived?: number,
) {
  const pendingOrder = await prisma.transaction.findFirst({
    where: {
      id: transactionId,
      cashierId,
      paymentStatus: "PENDING",
    },
    select: {
      id: true,
      outletId: true,
      shiftId: true,
      paymentMethod: true,
      paymentStatus: true,
      isPayLater: true,
      qrisUrl: true,
      totalAmount: true,
    },
  });

  if (!pendingOrder?.shiftId) {
    return Response.json(
      { error: "Pesanan pending tidak ditemukan pada shift aktif." },
      { status: 404 },
    );
  }

  const activeShift = await prisma.shift.findFirst({
    where: {
      id: pendingOrder.shiftId,
      userId: cashierId,
      outletId: pendingOrder.outletId,
      status: "OPEN",
    },
    select: { id: true },
  });

  if (!activeShift) {
    return Response.json(
      { error: "Pesanan hanya dapat dilunasi pada shift yang masih terbuka." },
      { status: 409 },
    );
  }

  if (
    (!pendingOrder.isPayLater &&
      (pendingOrder.paymentMethod !== "QRIS_MIDTRANS" ||
        paymentMethod !== "QRIS_MIDTRANS")) ||
    (pendingOrder.paymentMethod === "QRIS_MIDTRANS" &&
      paymentMethod !== "QRIS_MIDTRANS")
  ) {
    return Response.json(
      {
        error:
          "Pesanan QRIS Midtrans harus diselesaikan melalui QRIS yang sama untuk mencegah pembayaran ganda.",
      },
      { status: 409 },
    );
  }

  if (paymentMethod === "QRIS_MIDTRANS") {
    if (pendingOrder.qrisUrl) {
      const transaction = await findReceiptTransaction(pendingOrder.id);
      return Response.json({
        transaction,
        qrisUrl: pendingOrder.qrisUrl,
      });
    }

    let midtransCoreApi: ReturnType<typeof createMidtransCoreApi>;

    try {
      midtransCoreApi = createMidtransCoreApi();
    } catch (error) {
      if (error instanceof MidtransConfigurationError) {
        console.error("Konfigurasi Midtrans belum lengkap:", error.message);
        return Response.json(
          { error: "Pembayaran QRIS Midtrans belum dikonfigurasi." },
          { status: 503 },
        );
      }

      throw error;
    }

    try {
      const methodUpdated = await prisma.$transaction(async (transaction) => {
        const stillOpen = await transaction.shift.findFirst({
          where: {
            id: activeShift.id,
            userId: cashierId,
            status: "OPEN",
          },
          select: { id: true },
        });

        if (!stillOpen) {
          throw new TransactionActionError("Shift sudah ditutup.", 409);
        }

        if (!pendingOrder.isPayLater) return { count: 1 };

        return transaction.transaction.updateMany({
          where: {
            id: pendingOrder.id,
            paymentStatus: "PENDING",
            isPayLater: true,
          },
          data: { paymentMethod: "QRIS_MIDTRANS" },
        });
      });

      if (methodUpdated.count !== 1) {
        const latest = await prisma.transaction.findUnique({
          where: { id: pendingOrder.id },
          select: { paymentStatus: true, qrisUrl: true },
        });
        if (latest?.qrisUrl) {
          const transaction = await findReceiptTransaction(pendingOrder.id);
          return Response.json({
            transaction,
            qrisUrl: latest.qrisUrl,
          });
        }
        return Response.json(
          { error: "Status pesanan berubah. Muat ulang riwayat shift." },
          { status: 409 },
        );
      }

      const chargeResponse = await midtransCoreApi.charge({
        payment_type: "qris",
        transaction_details: {
          order_id: pendingOrder.id,
          gross_amount: Number(pendingOrder.totalAmount.toFixed(2)),
        },
        qris: { acquirer: "gopay" },
      });
      const parsedCharge = qrisResponseSchema.safeParse(chargeResponse);
      const qrisUrl = parsedCharge.success
        ? parsedCharge.data.actions?.find(
            (action) => action.name === "generate-qr-code",
          )?.url
        : undefined;

      if (!qrisUrl || new URL(qrisUrl).protocol !== "https:") {
        console.error("Respons Midtrans QRIS tidak berisi URL kode QR yang valid.");
        return Response.json(
          {
            error: "Midtrans tidak mengembalikan URL QRIS yang valid.",
            transactionId: pendingOrder.id,
          },
          { status: 502 },
        );
      }

      await prisma.transaction.updateMany({
        where: {
          id: pendingOrder.id,
          paymentStatus: "PENDING",
          paymentMethod: "QRIS_MIDTRANS",
        },
        data: { qrisUrl },
      });
      const transaction = await findReceiptTransaction(pendingOrder.id);

      return Response.json({
        transaction,
        qrisUrl: transaction.qrisUrl,
      });
    } catch (error) {
      if (error instanceof TransactionActionError) {
        return Response.json(
          { error: error.message },
          { status: error.statusCode },
        );
      }
      console.error("Gagal memproses pelunasan QRIS Midtrans:", error);
      return Response.json(
        {
          error:
            "QRIS Midtrans belum berhasil disiapkan. Pesanan tetap pending; coba lagi dari riwayat shift.",
        },
        { status: 502 },
      );
    }
  }

  if (pendingOrder.paymentMethod === "QRIS_MIDTRANS") {
    return Response.json(
      { error: "Pesanan QRIS Midtrans tidak dapat diganti metode pembayarannya." },
      { status: 409 },
    );
  }

  try {
    const settled = await prisma.$transaction(async (transaction) => {
      const order = await transaction.transaction.findFirst({
        where: {
          id: pendingOrder.id,
          cashierId,
          shiftId: activeShift.id,
          paymentStatus: "PENDING",
          isPayLater: true,
        },
        select: {
          id: true,
          outletId: true,
          shiftId: true,
          orderNumber: true,
          customerName: true,
          subtotalAmount: true,
          discountAmount: true,
          taxAmount: true,
          totalAmount: true,
          createdAt: true,
          items: {
            select: {
              productId: true,
              productName: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
              modifiers: true,
              notes: true,
            },
          },
        },
      });

      if (!order) {
        throw new TransactionActionError(
          "Pesanan tidak lagi pending atau bukan pesanan Pay-Later.",
          409,
        );
      }

      const shift = await transaction.shift.findFirst({
        where: {
          id: order.shiftId ?? undefined,
          userId: cashierId,
          status: "OPEN",
        },
        select: { id: true },
      });

      if (!shift) {
        throw new TransactionActionError("Shift sudah ditutup.", 409);
      }

      const receivedAmount =
        cashReceived === undefined
          ? null
          : new Prisma.Decimal(cashReceived.toFixed(2));

      if (
        paymentMethod === "CASH" &&
        (!receivedAmount || receivedAmount.lessThan(order.totalAmount))
      ) {
        throw new TransactionActionError(
          "Uang yang diterima kurang dari total pembayaran.",
          400,
        );
      }

      const requestedQuantities = new Map<string, number>();
      for (const item of order.items) {
        requestedQuantities.set(
          item.productId,
          (requestedQuantities.get(item.productId) ?? 0) + item.quantity,
        );
      }

      const productIds = [...requestedQuantities.keys()];
      const inventory = await transaction.outletProduct.findMany({
        where: {
          outletId: order.outletId,
          productId: { in: productIds },
          isAvailable: true,
          product: { isActive: true },
        },
        select: { productId: true, stock: true },
      });
      const inventoryByProduct = new Map(
        inventory.map((item) => [item.productId, item.stock]),
      );

      for (const [productId, quantity] of requestedQuantities) {
        const stock = inventoryByProduct.get(productId);
        if (stock === undefined || stock < quantity) {
          throw new TransactionActionError(
            "Stok tidak mencukupi untuk melunasi pesanan. Hubungi manager.",
            409,
          );
        }
      }

      for (const [productId, quantity] of requestedQuantities) {
        const updated = await transaction.outletProduct.updateMany({
          where: {
            outletId: order.outletId,
            productId,
            isAvailable: true,
            stock: { gte: quantity },
          },
          data: { stock: { decrement: quantity } },
        });

        if (updated.count !== 1) {
          throw new TransactionActionError(
            "Stok berubah saat pelunasan. Muat ulang menu dan coba lagi.",
            409,
          );
        }
      }

      const updated = await transaction.transaction.updateMany({
        where: {
          id: order.id,
          paymentStatus: "PENDING",
          isPayLater: true,
        },
        data: {
          paymentMethod,
          paymentStatus: "PAID",
          cashReceived: receivedAmount,
          changeAmount:
            paymentMethod === "CASH" && receivedAmount
              ? receivedAmount.minus(order.totalAmount)
              : null,
          paidAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        throw new TransactionActionError(
          "Pesanan sudah diproses oleh permintaan lain.",
          409,
        );
      }

      return transaction.transaction.findUniqueOrThrow({
        where: { id: order.id },
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          subtotalAmount: true,
          discountAmount: true,
          taxAmount: true,
          totalAmount: true,
          cashReceived: true,
          changeAmount: true,
          paymentMethod: true,
          paymentStatus: true,
          isPayLater: true,
          qrisUrl: true,
          createdAt: true,
          cashier: { select: { name: true } },
          items: {
            select: {
              productName: true,
              quantity: true,
              unitPrice: true,
              lineTotal: true,
              modifiers: true,
              notes: true,
            },
          },
        },
      });
    });

    const { cashier, ...transaction } = settled;
    return Response.json({
      transaction: { ...transaction, cashierName: cashier.name },
    });
  } catch (error) {
    if (error instanceof TransactionActionError) {
      return Response.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("Gagal melunasi pesanan:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat melunasi pesanan." },
      { status: 500 },
    );
  }
}

async function voidPaidTransaction(
  cashierId: string,
  transactionId: string,
  supervisorPin: string,
) {
  const order = await prisma.transaction.findFirst({
    where: {
      id: transactionId,
      cashierId,
      paymentStatus: "PAID",
    },
    select: {
      id: true,
      outletId: true,
      shiftId: true,
    },
  });

  if (!order?.shiftId) {
    return Response.json(
      { error: "Transaksi lunas tidak ditemukan pada shift aktif." },
      { status: 404 },
    );
  }

  const supervisor = await findSupervisorForOutlet(
    order.outletId,
    supervisorPin,
  );

  if (!supervisor) {
    return Response.json(
      { error: "PIN Manager atau Owner tidak valid untuk cabang ini." },
      { status: 403 },
    );
  }

  try {
    const voided = await prisma.$transaction(async (transaction) => {
      const shift = await transaction.shift.findFirst({
        where: {
          id: order.shiftId ?? undefined,
          userId: cashierId,
          outletId: order.outletId,
          status: "OPEN",
        },
        select: { id: true },
      });

      if (!shift) {
        throw new TransactionActionError(
          "Transaksi hanya dapat di-void pada shift yang masih terbuka.",
          409,
        );
      }

      const activeSupervisor = await transaction.user.findFirst({
        where: {
          id: supervisor.id,
          OR: [
            { role: "OWNER" },
            {
              role: "MANAGER",
              outlets: { some: { outletId: order.outletId } },
            },
          ],
        },
        select: { id: true },
      });

      if (!activeSupervisor) {
        throw new TransactionActionError(
          "Persetujuan supervisor tidak lagi berlaku untuk cabang ini.",
          403,
        );
      }

      const currentOrder = await transaction.transaction.findFirst({
        where: {
          id: order.id,
          cashierId,
          shiftId: shift.id,
          paymentStatus: "PAID",
        },
        select: {
          id: true,
          items: {
            select: { productId: true, quantity: true },
          },
        },
      });

      if (!currentOrder) {
        throw new TransactionActionError(
          "Transaksi sudah berubah dan tidak dapat di-void.",
          409,
        );
      }

      const quantities = new Map<string, number>();
      for (const item of currentOrder.items) {
        quantities.set(
          item.productId,
          (quantities.get(item.productId) ?? 0) + item.quantity,
        );
      }

      const updated = await transaction.transaction.updateMany({
        where: { id: order.id, paymentStatus: "PAID" },
        data: {
          paymentStatus: "VOIDED",
          approvedById: supervisor.id,
        },
      });

      if (updated.count !== 1) {
        throw new TransactionActionError(
          "Transaksi sudah diproses oleh permintaan lain.",
          409,
        );
      }

      for (const [productId, quantity] of quantities) {
        const restored = await transaction.outletProduct.updateMany({
          where: { outletId: order.outletId, productId },
          data: { stock: { increment: quantity } },
        });

        if (restored.count !== 1) {
          throw new TransactionActionError(
            "Stok produk tidak ditemukan; pembatalan dibatalkan.",
            409,
          );
        }
      }

      return transaction.transaction.findUniqueOrThrow({
        where: { id: order.id },
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          paymentStatus: true,
          approvedById: true,
        },
      });
    });

    return Response.json({ transaction: voided });
  } catch (error) {
    if (error instanceof TransactionActionError) {
      return Response.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    console.error("Gagal membatalkan transaksi:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat membatalkan transaksi." },
      { status: 500 },
    );
  }
}
