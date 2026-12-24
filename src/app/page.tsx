import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/session";

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
          Membuka POS Warphi...
        </main>
      }
    >
      <SessionRedirect />
    </Suspense>
  );
}

async function SessionRedirect(): Promise<never> {
  const session = await getServerSession();

  if (!session) {
    redirect("/login");
  }

  redirect(session.user.role === "CASHIER" ? "/pos" : "/dashboard");
}
