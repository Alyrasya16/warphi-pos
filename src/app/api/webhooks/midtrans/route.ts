import { createHash, timingSafeEqual } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import {
  getMidtransServerKey,
  MidtransConfigurationError,
} from "@/lib/midtrans";
import { prisma } from "@/lib/prisma";

const notificationSchema = z
  .object({
    order_id: z.string().min(1),
    status_code: z.string().regex(/^\d{3}$/),
    gross_amount: z
      .union([
        z.string().regex(/^\d+(?:\.\d{1,2})?$/),
        z.number().finite().nonnegative(),
      ])
      .transform(String),
    signature_key: z.string().regex(/^[a-f0-9]{128}$/i),
    transaction_status: z.string().min(1),
  })
  .passthrough();

class InvalidNotificationError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

class UnavailableStockError extends Error {}

function isValidSignature(
  notification: z.output<typeof notificationSchema>,
  serverKey: string,
) {
  const expected = createHash("sha512")
    .update(
      `${notification.order_id}${notification.status_code}${notification.gross_amount}${serverKey}`,
    )
    .digest();
  const received = Buffer.from(notification.signature_key, "hex");

  return (
    expected.length === received.length &&
    timingSafeEqual(expected, received)
  );
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = notificationSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Notifikasi Midtrans tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  let serverKey: string;

  try {
    serverKey = getMidtransServerKey();
  } catch (error) {
    if (error instanceof MidtransConfigurationError) {
      console.error("Konfigurasi Midtrans belum lengkap:", error.message);
      return Response.json(
        { error: "Webhook Midtrans belum dikonfigurasi." },
        { status: 503 },
      );
    }

    throw error;
  }

  if (!isValidSignature(parsed.data, serverKey)) {
    return Response.json({ error: "Signature Midtrans tidak valid." }, { status: 401 });
  }

  const notification = parsed.data;

  if (notification.transaction_status === "settlement") {
    if (notification.status_code !== "200") {
      return Response.json(
        { error: "Status settlement Midtrans tidak valid." },
        { status: 400 },
      );
    }

    try {
      const result = await prisma.$transaction(async (transaction) => {
        const order = await transaction.transaction.findUnique({
          where: { id: notification.order_id },
          select: {
            id: true,
            outletId: true,
            paymentMethod: true,
            paymentStatus: true,
            totalAmount: true,
            items: {
              select: {
                productId: true,
                quantity: true,
              },
            },
          },
        });

        if (!order) {
          throw new InvalidNotificationError(
            "Transaksi Midtrans tidak ditemukan.",
            404,
          );
        }

        if (order.paymentMethod !== "QRIS_MIDTRANS") {
          throw new InvalidNotificationError(
            "Transaksi bukan pembayaran QRIS Midtrans.",
            400,
          );
        }

        if (
          !new Prisma.Decimal(notification.gross_amount).equals(
            order.totalAmount,
          )
        ) {
          throw new InvalidNotificationError(
            "Jumlah pembayaran tidak sesuai dengan transaksi.",
            400,
          );
        }

        if (order.paymentStatus === "PAID") {
          return { alreadyProcessed: true };
        }

        if (order.paymentStatus !== "PENDING") {
          return { alreadyProcessed: true };
        }

        const changed = await transaction.transaction.updateMany({
          where: {
            id: order.id,
            paymentStatus: "PENDING",
          },
          data: {
            paymentStatus: "PAID",
            isPayLater: false,
            paidAt: new Date(),
          },
        });

        if (changed.count !== 1) {
          return { alreadyProcessed: true };
        }

        const quantities = new Map<string, number>();

        for (const item of order.items) {
          quantities.set(
            item.productId,
            (quantities.get(item.productId) ?? 0) + item.quantity,
          );
        }

        for (const [productId, quantity] of quantities) {
          const updated = await transaction.outletProduct.updateMany({
            where: {
              outletId: order.outletId,
              productId,
              stock: { gte: quantity },
            },
            data: { stock: { decrement: quantity } },
          });

          if (updated.count !== 1) {
            throw new UnavailableStockError(
              "Stok tidak mencukupi untuk transaksi yang sudah dibayar.",
            );
          }
        }

        return { alreadyProcessed: false };
      });

      return Response.json({
        received: true,
        alreadyProcessed: result.alreadyProcessed,
      });
    } catch (error) {
      if (error instanceof InvalidNotificationError) {
        return Response.json(
          { error: error.message },
          { status: error.statusCode },
        );
      }

      if (error instanceof UnavailableStockError) {
        console.error("Stok tidak cukup saat settlement Midtrans:", error.message);
        return Response.json(
          { error: "Stok tidak cukup untuk menyelesaikan settlement." },
          { status: 409 },
        );
      }

      console.error("Gagal memproses webhook Midtrans:", error);
      return Response.json(
        { error: "Terjadi kesalahan saat memproses webhook Midtrans." },
        { status: 500 },
      );
    }
  }

  const order = await prisma.transaction.findUnique({
    where: { id: notification.order_id },
    select: { paymentMethod: true },
  });

  if (!order) {
    return Response.json({ error: "Transaksi Midtrans tidak ditemukan." }, { status: 404 });
  }

  if (order.paymentMethod !== "QRIS_MIDTRANS") {
    return Response.json(
      { error: "Transaksi bukan pembayaran QRIS Midtrans." },
      { status: 400 },
    );
  }

  let nextStatus: "FAILED" | "CANCELLED" | "EXPIRED" | undefined;

  switch (notification.transaction_status) {
    case "deny":
      nextStatus = "FAILED";
      break;
    case "cancel":
      nextStatus = "CANCELLED";
      break;
    case "expire":
      nextStatus = "EXPIRED";
      break;
  }

  if (nextStatus !== undefined) {
    await prisma.transaction.updateMany({
      where: {
        id: notification.order_id,
        paymentMethod: "QRIS_MIDTRANS",
        paymentStatus: "PENDING",
      },
      data: { paymentStatus: nextStatus },
    });
  }

  return Response.json({ received: true });
}
