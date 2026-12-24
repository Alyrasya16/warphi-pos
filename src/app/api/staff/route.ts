import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { hasOutletAccess } from "@/lib/outlet-access";
import { prisma } from "@/lib/prisma";

const staffQuerySchema = z.object({
  outletId: z.string().min(1).optional(),
});

const createStaffSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email: z.email().transform((email) => email.toLowerCase()),
    password: z.string().min(8).max(128),
    role: z.enum(["MANAGER", "CASHIER"]),
    securityPin: z.string(),
    outletId: z.string().min(1),
  })
  .strict();

const updateStaffSchema = z
  .object({
    staffId: z.string().min(1),
    name: z.string().trim().min(1).max(100).optional(),
    email: z.email().transform((email) => email.toLowerCase()).optional(),
    password: z.string().min(8).max(128).optional(),
    role: z.enum(["MANAGER", "CASHIER"]).optional(),
    securityPin: z.string().optional(),
    outletId: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    ({ name, email, password, role, securityPin, outletId }) =>
      name !== undefined ||
      email !== undefined ||
      password !== undefined ||
      role !== undefined ||
      securityPin !== undefined ||
      outletId !== undefined,
    { message: "Berikan setidaknya satu nilai untuk diperbarui." },
  );

const deleteStaffSchema = z
  .object({ staffId: z.string().min(1) })
  .strict();

async function readJson(request: Request) {
  try {
    return { body: await request.json(), error: null };
  } catch {
    return {
      body: null,
      error: Response.json(
        { error: "Body harus berupa JSON yang valid." },
        { status: 400 },
      ),
    };
  }
}

export async function GET(request: Request) {
  const session = await getServerSession();

  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }
  const rawOutletId = new URL(request.url).searchParams.get("outletId");
  const parsedQuery = staffQuerySchema.safeParse({
    outletId: rawOutletId ?? undefined,
  });

  if (!parsedQuery.success) {
    return Response.json(
      { error: "outletId tidak valid." },
      { status: 400 },
    );
  }

  const outletId = parsedQuery.data.outletId;

  if (outletId && !hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  let where: Prisma.UserWhereInput = {};

  if (session.user.role === "CASHIER") {
    where = { id: session.user.id };
  } else if (session.user.role === "MANAGER") {
    const outletIds = outletId
      ? [outletId]
      : session.user.outlets.map((outlet) => outlet.id);

    where = {
      role: "CASHIER",
      outlets: { some: { outletId: { in: outletIds } } },
    };
  } else {
    where = {
      role: { in: ["MANAGER", "CASHIER"] },
      ...(outletId ? { outlets: { some: { outletId } } } : {}),
    };
  }

  const staff = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      outlets: {
        where: { outlet: { isActive: true } },
        select: {
          outlet: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return Response.json({
    staff: staff.map(({ outlets, ...user }) => ({
      ...user,
      outlets: outlets.map(({ outlet }) => outlet),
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

  if (session.user.role !== "OWNER") {
    return Response.json({ error: "Hanya OWNER yang dapat menambah staff." }, { status: 403 });
  }

  const { body, error } = await readJson(request);
  if (error) return error;

  const parsed = createStaffSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data staff tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const pinLength = input.role === "CASHIER" ? 4 : 6;

  if (!new RegExp(`^\\d{${pinLength}}$`).test(input.securityPin)) {
    return Response.json(
      { error: `PIN ${input.role} harus terdiri dari ${pinLength} digit.` },
      { status: 400 },
    );
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: input.outletId, isActive: true },
    select: { id: true },
  });

  if (!outlet) {
    return Response.json({ error: "Cabang tidak ditemukan atau tidak aktif." }, { status: 400 });
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existingUser) {
    return Response.json({ error: "Email sudah digunakan." }, { status: 409 });
  }

  const [passwordHash, pinHash] = await Promise.all([
    hashPassword(input.password),
    hashPassword(input.securityPin),
  ]);

  try {
    const staff = await prisma.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          name: input.name,
          email: input.email,
          emailVerified: false,
          role: input.role,
          securityPin: pinHash,
        },
        select: { id: true },
      });

      await transaction.account.create({
        data: {
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: passwordHash,
        },
      });

      await transaction.userOutlet.create({
        data: {
          userId: user.id,
          outletId: outlet.id,
        },
      });

      return transaction.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          outlets: {
            select: {
              outlet: {
                select: { id: true, name: true, slug: true },
              },
            },
          },
        },
      });
    });

    return Response.json(
      {
        staff: {
          ...staff,
          outlets: staff.outlets.map(({ outlet: assignedOutlet }) => assignedOutlet),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json({ error: "Email sudah digunakan." }, { status: 409 });
    }

    console.error("Gagal membuat staff:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat membuat staff." },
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
  if (session.user.role === "CASHIER") {
    return Response.json({ error: "Tidak memiliki izin mengubah staff." }, { status: 403 });
  }
  const { body, error } = await readJson(request);
  if (error) return error;
  const parsed = updateStaffSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Data staff tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
      },
      { status: 400 },
    );
  }

  const { staffId, ...changes } = parsed.data;
  const target = await prisma.user.findFirst({
    where: {
      id: staffId,
      role: { in: session.user.role === "OWNER" ? ["MANAGER", "CASHIER"] : ["CASHIER"] },
      ...(session.user.role === "MANAGER"
        ? {
            outlets: {
              some: {
                outletId: {
                  in: session.user.outlets.map(({ id }) => id),
                },
              },
            },
          }
        : {}),
    },
    select: {
      id: true,
      role: true,
      outlets: { select: { outletId: true } },
    },
  });

  if (!target) {
    return Response.json({ error: "Staff tidak ditemukan atau di luar akses." }, { status: 404 });
  }

  if (
    session.user.role === "MANAGER" &&
    target.outlets.some(
      ({ outletId }) =>
        !session.user.outlets.some((outlet) => outlet.id === outletId),
    )
  ) {
    return Response.json(
      { error: "CASHIER memiliki penugasan di cabang di luar akses Anda." },
      { status: 403 },
    );
  }

  if (session.user.role === "MANAGER" && changes.role !== undefined) {
    return Response.json({ error: "MANAGER hanya dapat mengelola akun CASHIER." }, { status: 403 });
  }

  const outletId = changes.outletId;
  if (session.user.role === "MANAGER") {
    if (outletId !== undefined) {
      return Response.json(
        { error: "Hanya OWNER yang dapat mengubah penugasan cabang staff." },
        { status: 403 },
      );
    }
  }

  if (outletId && !hasOutletAccess(session.user, outletId)) {
    return Response.json({ error: "Anda tidak memiliki akses ke cabang ini." }, { status: 403 });
  }

  const nextRole = changes.role ?? target.role;
  if (changes.securityPin !== undefined) {
    const pinLength = nextRole === "CASHIER" ? 4 : 6;
    if (!new RegExp(`^\\d{${pinLength}}$`).test(changes.securityPin)) {
      return Response.json({ error: `PIN ${nextRole} harus terdiri dari ${pinLength} digit.` }, { status: 400 });
    }
  }

  if (changes.email) {
    const existing = await prisma.user.findFirst({
      where: { email: changes.email, id: { not: target.id } },
      select: { id: true },
    });
    if (existing) {
      return Response.json({ error: "Email sudah digunakan." }, { status: 409 });
    }
  }

  const passwordHash = changes.password
    ? await hashPassword(changes.password)
    : undefined;
  const pinHash = changes.securityPin
    ? await hashPassword(changes.securityPin)
    : undefined;

  try {
    const updated = await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: target.id },
        data: {
          ...(changes.name !== undefined ? { name: changes.name } : {}),
          ...(changes.email !== undefined ? { email: changes.email } : {}),
          ...(changes.role !== undefined ? { role: changes.role } : {}),
          ...(pinHash ? { securityPin: pinHash } : {}),
        },
      });

      if (passwordHash) {
        const account = await transaction.account.findFirst({
          where: { userId: target.id, providerId: "credential" },
          select: { id: true },
        });
        if (account) {
          await transaction.account.update({
            where: { id: account.id },
            data: { password: passwordHash },
          });
        } else {
          await transaction.account.create({
            data: {
              accountId: target.id,
              providerId: "credential",
              userId: target.id,
              password: passwordHash,
            },
          });
        }

        await transaction.session.deleteMany({
          where: { userId: target.id },
        });
      }

      if (outletId && !target.outlets.some(({ outletId: assigned }) => assigned === outletId)) {
        await transaction.userOutlet.deleteMany({ where: { userId: target.id } });
        await transaction.userOutlet.create({ data: { userId: target.id, outletId } });
      }

      return transaction.user.findUniqueOrThrow({
        where: { id: target.id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          outlets: { select: { outlet: { select: { id: true, name: true, slug: true } } } },
        },
      });
    });

    return Response.json({
      staff: { ...updated, outlets: updated.outlets.map(({ outlet }) => outlet) },
    });
  } catch (caught) {
    if (caught && typeof caught === "object" && "code" in caught && caught.code === "P2002") {
      return Response.json({ error: "Email sudah digunakan." }, { status: 409 });
    }
    console.error("Gagal memperbarui staff:", caught);
    return Response.json({ error: "Terjadi kesalahan saat memperbarui staff." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!hasSameOrigin(request)) {
    return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
  }

  const session = await getServerSession();
  if (!session) {
    return Response.json({ error: "Sesi tidak valid." }, { status: 401 });
  }
  if (session.user.role === "CASHIER") {
    return Response.json({ error: "Tidak memiliki izin menghapus staff." }, { status: 403 });
  }
  const { body, error } = await readJson(request);
  if (error) return error;
  const parsed = deleteStaffSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "staffId tidak valid." }, { status: 400 });
  }

  const staff = await prisma.user.findFirst({
    where: {
      id: parsed.data.staffId,
      role: session.user.role === "OWNER" ? { in: ["MANAGER", "CASHIER"] } : "CASHIER",
      ...(session.user.role === "MANAGER"
        ? {
            outlets: {
              some: {
                outletId: {
                  in: session.user.outlets.map(({ id }) => id),
                },
              },
            },
          }
        : {}),
    },
    select: {
      id: true,
      outlets: { select: { outletId: true } },
    },
  });
  if (!staff) {
    return Response.json({ error: "Staff tidak ditemukan atau di luar akses." }, { status: 404 });
  }
  if (
    session.user.role === "MANAGER" &&
    staff.outlets.some(
      ({ outletId }) =>
        !session.user.outlets.some((outlet) => outlet.id === outletId),
    )
  ) {
    return Response.json(
      { error: "CASHIER memiliki penugasan di cabang di luar akses Anda." },
      { status: 403 },
    );
  }

  const [shifts, transactions] = await Promise.all([
    prisma.shift.count({ where: { userId: staff.id } }),
    prisma.transaction.count({ where: { cashierId: staff.id } }),
  ]);
  if (shifts > 0 || transactions > 0) {
    return Response.json(
      { error: "Staff memiliki riwayat shift atau transaksi. Akun tidak dapat dihapus agar audit tetap utuh." },
      { status: 409 },
    );
  }

  await prisma.user.delete({ where: { id: staff.id } });
  return Response.json({ success: true });
}
