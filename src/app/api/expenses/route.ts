import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { toDatabaseDate } from "@/lib/business-date";
import { prisma } from "@/lib/prisma";

const expenseAmountSchema = z
  .number()
  .finite()
  .positive()
  .max(99_999_999.99)
  .refine(
    (amount) =>
      Math.abs(amount * 100 - Math.round(amount * 100)) < 0.000001,
    { message: "Jumlah maksimal dua angka desimal." },
  );

const expenseQuerySchema = z
  .object({
    outletId: z.string().min(1).optional(),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .strict();

const createExpenseSchema = z
  .object({
    outletId: z.string().min(1),
    category: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(500),
    amount: expenseAmountSchema,
    expenseDate: z.iso.date(),
  })
  .strict();

function managerOrOwner(role: string) {
  return role === "OWNER" || role === "MANAGER";
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (!managerOrOwner(session.user.role)) {
    return Response.json(
      { error: "Biaya operasional hanya tersedia untuk OWNER dan MANAGER." },
      { status: 403 },
    );
  }

  const searchParams = new URL(request.url).searchParams;
  const parsed = expenseQuerySchema.safeParse({
    outletId: searchParams.get("outletId") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        error: "Filter biaya operasional tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const { outletId, startDate, endDate } = parsed.data;

  if (startDate && endDate && startDate > endDate) {
    return Response.json(
      { error: "startDate tidak boleh lebih besar dari endDate." },
      { status: 400 },
    );
  }

  if (outletId && !hasOutletAccess(session.user, outletId)) {
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
      { status: 403 },
    );
  }

  const outletIds = outletId
    ? [outletId]
    : session.user.outlets.map((outlet) => outlet.id);
  const expenses = await prisma.expense.findMany({
    where: {
      outletId: { in: outletIds },
      ...(startDate || endDate
        ? {
            expenseDate: {
              ...(startDate ? { gte: toDatabaseDate(startDate) } : {}),
              ...(endDate ? { lte: toDatabaseDate(endDate) } : {}),
            },
          }
        : {}),
    },
    select: {
      id: true,
      category: true,
      description: true,
      amount: true,
      expenseDate: true,
      createdAt: true,
      outlet: { select: { id: true, name: true } },
      recordedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
  });

  return Response.json({ expenses });
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (!managerOrOwner(session.user.role)) {
    return Response.json(
      { error: "Hanya OWNER dan MANAGER yang dapat mencatat biaya." },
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

  const parsed = createExpenseSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data biaya operasional tidak valid.",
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
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
      { status: 403 },
    );
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: input.outletId, isActive: true },
    select: { id: true },
  });

  if (!outlet) {
    return Response.json(
      { error: "Cabang tidak ditemukan atau tidak aktif." },
      { status: 404 },
    );
  }

  const expense = await prisma.expense.create({
    data: {
      outletId: input.outletId,
      recordedById: session.user.id,
      category: input.category,
      description: input.description,
      amount: input.amount.toFixed(2),
      expenseDate: toDatabaseDate(input.expenseDate),
    },
    select: {
      id: true,
      category: true,
      description: true,
      amount: true,
      expenseDate: true,
      createdAt: true,
      outlet: { select: { id: true, name: true } },
      recordedBy: { select: { id: true, name: true } },
    },
  });

  return Response.json({ expense }, { status: 201 });
}
