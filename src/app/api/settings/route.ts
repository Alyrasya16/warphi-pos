import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { prisma } from "@/lib/prisma";

const updateSettingsSchema = z
  .object({
    brandName: z.string().trim().min(1).max(191).optional(),
    receiptFooter: z.string().trim().min(1).max(191).optional(),
  })
  .strict()
  .refine(
    (settings) =>
      settings.brandName !== undefined ||
      settings.receiptFooter !== undefined,
    { message: "Setidaknya satu pengaturan harus diubah." },
  );

const settingsSelect = {
  id: true,
  brandName: true,
  receiptFooter: true,
  updatedAt: true,
} as const;

export async function GET() {
  const settings = await prisma.storeSetting.findUnique({
    where: { id: "default" },
    select: {
      brandName: true,
      receiptFooter: true,
    },
  });

  return Response.json({
    settings: settings ?? {
      brandName: "WARPHI",
      receiptFooter: "Terima kasih telah berkunjung!",
    },
  });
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
      { error: "Hanya OWNER yang dapat mengubah pengaturan toko." },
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

  const parsed = updateSettingsSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Pengaturan toko tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const settings = await prisma.storeSetting.upsert({
      where: { id: "default" },
      create: { id: "default", ...parsed.data },
      update: parsed.data,
      select: settingsSelect,
    });

    return Response.json({ settings });
  } catch (error) {
    console.error("Gagal memperbarui pengaturan toko:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat memperbarui pengaturan toko." },
      { status: 500 },
    );
  }
}
