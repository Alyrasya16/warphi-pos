"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, MoveRight } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";

type StoreSettings = { settings: { brandName: string } };

export default function LoginPage() {
  const [brandName, setBrandName] = useState("WARPHI");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<StoreSettings>("/api/settings")
      .then(({ settings }) => setBrandName(settings.brandName ?? "WARPHI"))
      .catch((error: unknown) => {
        console.error("Gagal memuat brand login:", error);
      });
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);

    try {
      const result = await authClient.signIn.email({ email, password });

      if (result.error) {
        toast.error(result.error.message || "Email atau password tidak cocok.");
        return;
      }

      const role = result.data?.user.role;
      if (role !== "CASHIER" && role !== "OWNER" && role !== "MANAGER") {
        throw new Error("Role akun tidak valid. Hubungi administrator.");
      }

      window.location.href = role === "CASHIER" ? "/pos" : "/dashboard";
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Tidak dapat masuk saat ini.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      {/* Decorative gradient blobs */}
      <div className="pointer-events-none absolute -left-20 -top-20 size-72 rounded-full bg-amber-100/60 blur-[120px] mix-blend-screen" />
      <div className="pointer-events-none absolute -bottom-24 -right-20 size-80 rounded-full bg-orange-200/60 blur-[120px] mix-blend-screen" />
      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[2rem] border bg-card shadow-2xl md:grid-cols-2">

        {/* Left: Brand info panel */}
        <section className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground md:flex lg:p-14">
          <BrandLogo
            className="gap-3"
            iconContainerClassName="size-12 rounded-2xl bg-white"
            imageClassName="size-10"
            name={brandName}
            textClassName="text-xl font-semibold text-primary-foreground"
            variant="mark"
          />
          <div className="max-w-sm">
            <p className="mb-3 text-sm font-medium uppercase tracking-[0.2em] text-primary-foreground/70">
              Sistem Kasir Warung Kopi
            </p>
            <h1 className="text-4xl font-bold leading-tight">
              Kelola transaksi dengan lebih baik.
            </h1>
            <p className="mt-4 leading-7 text-primary-foreground/75">
              Menu, cabang, stok, dan laporan penjualan di satu tempat.
            </p>
          </div>
          <p className="text-sm text-primary-foreground/60 font-medium">
            {brandName} · Sistem Kasir
          </p>
        </section>

        {/* Right: Login form */}
        <Card className="border-0 shadow-none">
          <CardHeader className="px-6 pt-8 sm:px-10 sm:pt-12">
            <BrandLogo
              className="mb-5 md:hidden"
              logoClassName="h-8"
              name={brandName}
            />
            <CardTitle className="text-2xl sm:text-3xl font-semibold">
              Selamat datang kembali
            </CardTitle>
            <CardDescription className="text-sm sm:text-base text-muted-foreground">
              Masuk menggunakan akun staff Anda.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 pb-8 sm:px-10 sm:pb-12">
            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  placeholder="nama@warphi.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  className="h-11"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Masukkan password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  className="h-11"
                />
              </div>
              <Button className="h-11 w-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors" disabled={isSubmitting} type="submit">
                {isSubmitting ? (
                  <LoaderCircle className="animate-spin mr-2 h-4 w-4" />
                ) : (
                  <>
                    Masuk ke sistem <MoveRight className="ml-1 h-4 w-4" />
                  </>
                )}
              </Button>
            </form>
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Akses hanya untuk staff yang terdaftar.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
