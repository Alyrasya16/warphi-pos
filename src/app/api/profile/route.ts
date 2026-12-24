import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { hasSameOrigin } from "@/lib/request";
import { prisma } from "@/lib/prisma";

const profileSchema = z
  .object({
    targetUserId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(100).optional(),
    email: z.email().transform((email) => email.toLowerCase()).optional(),
    role: z.enum(["OWNER", "MANAGER", "CASHIER"]).optional(),
    password: z.string().min(8).max(128).optional(),
    currentPassword: z.string().min(1).max(128).optional(),
    securityPin: z.string().optional(),
    outletIds: z
      .array(z.string().min(1))
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "Daftar cabang tidak boleh berisi duplikat.",
      })
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const hasChanges = [
      value.name,
      value.email,
      value.role,
      value.password,
      value.securityPin,
      value.outletIds,
    ].some((field) => field !== undefined);

    if (!hasChanges) {
      context.addIssue({
        code: "custom",
        message: "Tidak ada perubahan profil yang dikirim.",
      });
    }

    if (value.currentPassword !== undefined && value.password === undefined) {
      context.addIssue({
        code: "custom",
        path: ["currentPassword"],
        message: "currentPassword hanya diperlukan saat mengubah password.",
      });
    }
  });

export async function PATCH(request: Request) {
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

  const parsed = profileSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Data profil tidak valid.",
        issues: parsed.error.issues.map(({ path, message }) => ({
          path,
          message,
        })),
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const isOwner = session.user.role === "OWNER";

  if (!isOwner) {
    if (
      (input.targetUserId !== undefined &&
        input.targetUserId !== session.user.id) ||
      input.name !== undefined ||
      input.email !== undefined ||
      input.role !== undefined ||
      input.outletIds !== undefined
    ) {
      return Response.json(
        { error: "Role Anda hanya dapat mengubah password dan PIN sendiri." },
        { status: 403 },
      );
    }
  }

  const targetUserId = input.targetUserId ?? session.user.id;
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      role: true,
    },
  });

  if (!target) {
    return Response.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  const nextRole = input.role ?? target.role;
  const roleChanged = nextRole !== target.role;

  if (input.securityPin !== undefined) {
    const pinLength = nextRole === "CASHIER" ? 4 : 6;

    if (!new RegExp(`^\\d{${pinLength}}$`).test(input.securityPin)) {
      return Response.json(
        { error: `PIN untuk role ${nextRole} harus terdiri dari ${pinLength} digit.` },
        { status: 400 },
      );
    }
  } else if (roleChanged) {
    return Response.json(
      { error: "PIN baru wajib diberikan saat role pengguna berubah." },
      { status: 400 },
    );
  }

  const currentOutletIds = (
    await prisma.userOutlet.findMany({
      where: { userId: target.id },
      select: { outletId: true },
    })
  ).map(({ outletId }) => outletId);
  const nextOutletIds = input.outletIds ?? currentOutletIds;
  const outletAssignmentChanged =
    input.outletIds !== undefined || roleChanged;

  if (
    outletAssignmentChanged &&
    nextRole !== "OWNER" &&
    nextOutletIds.length !== 1
  ) {
    return Response.json(
      { error: "MANAGER dan CASHIER harus ditugaskan ke tepat satu cabang." },
      { status: 400 },
    );
  }

  if (input.outletIds !== undefined && input.outletIds.length > 0) {
    const activeOutlets = await prisma.outlet.findMany({
      where: { id: { in: input.outletIds }, isActive: true },
      select: { id: true },
    });

    if (activeOutlets.length !== input.outletIds.length) {
      return Response.json(
        { error: "Satu atau lebih cabang tidak ditemukan atau tidak aktif." },
        { status: 400 },
      );
    }
  }

  const nextEmail = input.email;

  if (nextEmail && nextEmail !== target.email.toLowerCase()) {
    const existingEmail = await prisma.user.findUnique({
      where: { email: nextEmail },
      select: { id: true },
    });

    if (existingEmail && existingEmail.id !== target.id) {
      return Response.json(
        { error: "Email sudah digunakan oleh pengguna lain." },
        { status: 409 },
      );
    }
  }

  if (input.password && target.id === session.user.id) {
    if (!input.currentPassword) {
      return Response.json(
        { error: "Password saat ini wajib diisi untuk menggantinya." },
        { status: 400 },
      );
    }

    const credentialAccount = await prisma.account.findFirst({
      where: { userId: target.id, providerId: "credential" },
      select: { password: true },
    });

    if (
      !credentialAccount?.password ||
      !(await verifyPassword({
        hash: credentialAccount.password,
        password: input.currentPassword,
      }))
    ) {
      return Response.json(
        { error: "Password saat ini tidak cocok." },
        { status: 401 },
      );
    }
  }

  const passwordHash = input.password
    ? await hashPassword(input.password)
    : undefined;
  const pinHash = input.securityPin
    ? await hashPassword(input.securityPin)
    : undefined;

  try {
    const updatedUser = await prisma.$transaction(async (transaction) => {
      const updateData: {
        name?: string;
        email?: string;
        emailVerified?: boolean;
        role?: "OWNER" | "MANAGER" | "CASHIER";
        securityPin?: string;
      } = {};

      if (input.name !== undefined) updateData.name = input.name;
      if (nextEmail && nextEmail !== target.email.toLowerCase()) {
        updateData.email = nextEmail;
        updateData.emailVerified = false;
      }
      if (input.role !== undefined) updateData.role = input.role;
      if (pinHash !== undefined) updateData.securityPin = pinHash;

      if (Object.keys(updateData).length > 0) {
        await transaction.user.update({
          where: { id: target.id },
          data: updateData,
        });
      }

      if (input.outletIds !== undefined) {
        await transaction.userOutlet.deleteMany({
          where: { userId: target.id },
        });

        if (input.outletIds.length > 0) {
          await transaction.userOutlet.createMany({
            data: input.outletIds.map((outletId) => ({
              userId: target.id,
              outletId,
            })),
          });
        }
      }

      if (passwordHash !== undefined) {
        const credentialAccount = await transaction.account.findFirst({
          where: { userId: target.id, providerId: "credential" },
          select: { id: true },
        });

        if (credentialAccount) {
          await transaction.account.update({
            where: { id: credentialAccount.id },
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
          where: {
            userId: target.id,
            ...(target.id === session.user.id
              ? { id: { not: session.session.id } }
              : {}),
          },
        });
      } else if (roleChanged) {
        await transaction.session.deleteMany({
          where: { userId: target.id },
        });
      }

      return transaction.user.findUniqueOrThrow({
        where: { id: target.id },
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          role: true,
        },
      });
    });

    const outlets = await prisma.userOutlet.findMany({
      where: { userId: updatedUser.id },
      select: {
        outlet: {
          select: { id: true, name: true, slug: true },
        },
      },
      orderBy: { outlet: { name: "asc" } },
    });

    return Response.json({
      user: updatedUser,
      outlets: outlets.map(({ outlet }) => outlet),
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json(
        { error: "Email sudah digunakan oleh pengguna lain." },
        { status: 409 },
      );
    }

    console.error("Gagal memperbarui profil:", error);
    return Response.json(
      { error: "Terjadi kesalahan saat memperbarui profil." },
      { status: 500 },
    );
  }
}
