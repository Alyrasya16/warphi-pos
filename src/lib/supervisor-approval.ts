import { verifyPassword } from "better-auth/crypto";
import { prisma } from "@/lib/prisma";

export async function findSupervisorForOutlet(outletId: string, pin: string) {
  const supervisors = await prisma.user.findMany({
    where: {
      securityPin: { not: null },
      OR: [
        { role: "OWNER" },
        { role: "MANAGER", outlets: { some: { outletId } } },
      ],
    },
    select: {
      id: true,
      name: true,
      securityPin: true,
    },
    orderBy: { name: "asc" },
  });

  for (const supervisor of supervisors) {
    if (
      supervisor.securityPin &&
      (await verifyPassword({ hash: supervisor.securityPin, password: pin }))
    ) {
      return { id: supervisor.id, name: supervisor.name };
    }
  }

  return null;
}
