import { verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { prisma } from "@/lib/prisma";
import { findSupervisorForOutlet } from "@/lib/supervisor-approval";

const verifyPinSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("SCREEN_UNLOCK"),
      pin: z.string().regex(/^\d{4}$/, "PIN harus terdiri dari 4 digit."),
      outletId: z.string().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("SUPERVISOR_APPROVAL"),
      pin: z.string().regex(/^\d{6}$/, "PIN harus terdiri dari 6 digit."),
      outletId: z.string().min(1, "outletId wajib diisi untuk approval."),
    })
    .strict(),
]);

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body harus berupa JSON yang valid." }, { status: 400 });
  }

  const parsed = verifyPinSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data verifikasi PIN tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  if (parsed.data.type === "SCREEN_UNLOCK") {
    if (session.user.role !== "CASHIER") {
      return Response.json(
        { error: "SCREEN_UNLOCK hanya tersedia untuk CASHIER." },
        { status: 403 },
      );
    }

    const valid =
      session.user.securityPin !== null &&
      (await verifyPassword({
        hash: session.user.securityPin,
        password: parsed.data.pin,
      }));

    return Response.json({ valid });
  }

  const { outletId, pin } = parsed.data;

  if (
    session.user.role !== "OWNER" &&
    !session.user.outlets.some((outlet) => outlet.id === outletId)
  ) {
    return Response.json({ valid: false });
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: outletId, isActive: true },
    select: { id: true },
  });

  if (!outlet) {
    return Response.json({ valid: false });
  }

  const supervisor = await findSupervisorForOutlet(outletId, pin);

  if (supervisor) {
    return Response.json({
      valid: true,
      approvedById: supervisor.id,
      approvedByName: supervisor.name,
    });
  }

  return Response.json({ valid: false });
}
