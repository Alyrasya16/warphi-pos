import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { prisma } from "@/lib/prisma";

const updateOutletTaxSchema = z
  .object({ taxRate: z.number().finite().min(0).max(100) })
  .strict();

export async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/outlets/[id]">,
) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  if (session.user.role !== "OWNER" && session.user.role !== "MANAGER") {
    return Response.json(
      { error: "Hanya OWNER dan MANAGER yang dapat mengubah pajak cabang." },
      { status: 403 },
    );
  }

  const { id } = await params;
  if (!hasOutletAccess(session.user, id)) {
    return Response.json(
      { error: "Anda tidak memiliki akses ke cabang ini." },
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

  const parsed = updateOutletTaxSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Persentase pajak tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id, isActive: true },
    select: { id: true },
  });
  if (!outlet) {
    return Response.json(
      { error: "Cabang tidak ditemukan atau tidak aktif." },
      { status: 404 },
    );
  }

  const updatedOutlet = await prisma.outlet.update({
    where: { id: outlet.id },
    data: { taxRate: parsed.data.taxRate },
    select: {
      id: true,
      name: true,
      slug: true,
      address: true,
      phone: true,
      taxRate: true,
      updatedAt: true,
    },
  });

  return Response.json({ outlet: updatedOutlet });
}
