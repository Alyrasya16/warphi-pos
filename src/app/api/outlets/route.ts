import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { createSlug } from "@/lib/slug";
import { prisma } from "@/lib/prisma";

const taxRateSchema = z.number().finite().min(0).max(100);

const createOutletSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z.string().trim().min(1).max(191).optional(),
    address: z.string().trim().max(255).optional(),
    phone: z.string().trim().max(32).optional(),
    taxRate: taxRateSchema.default(0),
  })
  .strict();

const updateOutletSchema = z
  .object({
    outletId: z.string().min(1),
    name: z.string().trim().min(2).max(120).optional(),
    address: z.string().trim().max(255).nullable().optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    taxRate: taxRateSchema.optional(),
  })
  .strict()
  .refine(
    ({ name, address, phone, taxRate }) =>
      name !== undefined ||
      address !== undefined ||
      phone !== undefined ||
      taxRate !== undefined,
    { message: "Berikan setidaknya satu nilai untuk diperbarui." },
  );

export async function GET() {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  const outlets = await prisma.outlet.findMany({
    where: {
      id: { in: session.user.outlets.map((outlet) => outlet.id) },
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      slug: true,
      address: true,
      phone: true,
      taxRate: true,
    },
    orderBy: { name: "asc" },
  });

  return Response.json({ outlets });
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "OWNER") {
    return Response.json({ error: "Hanya OWNER yang dapat menambah cabang." }, { status: 403 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = createOutletSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data cabang tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const slug = createSlug(parsed.data.slug ?? parsed.data.name);

  if (!slug || slug.length > 191) {
    return Response.json({ error: "Nama cabang tidak dapat dijadikan slug." }, { status: 400 });
  }

  try {
    const outlet = await prisma.outlet.create({
      data: {
        name: parsed.data.name,
        slug,
        address: parsed.data.address || null,
        phone: parsed.data.phone || null,
        taxRate: parsed.data.taxRate,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        phone: true,
        taxRate: true,
        isActive: true,
        createdAt: true,
      },
    });

    return Response.json({ outlet }, { status: 201 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json({ error: "Slug cabang sudah digunakan." }, { status: 409 });
    }

    console.error("Gagal membuat cabang:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat membuat cabang." },
      { status: 500 },
    );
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

  if (session.user.role !== "OWNER") {
    return Response.json(
      { error: "Hanya OWNER yang dapat mengubah data cabang." },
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

  const parsed = updateOutletSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data cabang tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const { outletId, ...changes } = parsed.data;
  const slug = changes.name === undefined ? undefined : createSlug(changes.name);

  if (slug !== undefined && (!slug || slug.length > 191)) {
    return Response.json({ error: "Nama cabang tidak dapat dijadikan slug." }, { status: 400 });
  }

  try {
    const outlet = await prisma.outlet.update({
      where: { id: outletId, isActive: true },
      data: {
        ...(changes.name !== undefined ? { name: changes.name, slug } : {}),
        ...(changes.address !== undefined
          ? { address: changes.address || null }
          : {}),
        ...(changes.phone !== undefined
          ? { phone: changes.phone || null }
          : {}),
        ...(changes.taxRate !== undefined
          ? { taxRate: changes.taxRate }
          : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        phone: true,
        taxRate: true,
        isActive: true,
        updatedAt: true,
      },
    });

    return Response.json({ outlet });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2025"
    ) {
      return Response.json({ error: "Cabang tidak ditemukan." }, { status: 404 });
    }
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json({ error: "Slug cabang sudah digunakan." }, { status: 409 });
    }

    console.error("Gagal memperbarui cabang:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat memperbarui cabang." },
      { status: 500 },
    );
  }
}
