import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function getServerSession() {
  const authSession = await auth.api.getSession({
    headers: await headers(),
  });

  if (!authSession) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: authSession.user.id },
    select: {
      role: true,
      securityPin: true,
    },
  });

  if (!user) {
    return null;
  }

  const outlets = await prisma.outlet.findMany({
    where:
      user.role === "OWNER"
        ? { isActive: true }
        : {
            isActive: true,
            users: { some: { userId: authSession.user.id } },
          },
    select: {
      id: true,
      name: true,
      slug: true,
    },
    orderBy: { name: "asc" },
  });

  return {
    ...authSession,
    user: {
      ...authSession.user,
      role: user.role,
      securityPin: user.securityPin,
      outlets,
    },
  };
}
