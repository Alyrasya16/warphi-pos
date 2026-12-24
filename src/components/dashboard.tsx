"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Building2,
  Banknote,
  Coffee,
  CreditCard,
  Download,
  CircleDollarSign,
  LogOut,
  Menu,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  Store,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { apiRequest, formatRupiah } from "@/lib/api-client";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getJakartaDateKey,
  getWeekStartDateKey,
} from "@/lib/business-date";

type Role = "OWNER" | "MANAGER" | "CASHIER";
type Outlet = {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone?: string | null;
  taxRate: string | number;
};
type Staff = {
  id: string;
  name: string;
  email: string;
  role: Role;
  outlets: Outlet[];
};
type Category = { id: string; name: string; slug: string };
type Product = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  basePrice: string | number;
  costPrice: string | number;
  imageUrl: string | null;
  modifierType: "DRINK" | "FOOD" | "NONE";
  category: Category;
  outletProducts: { outletId: string; stock: number; isAvailable: boolean }[];
};
type StoreSettings = { brandName: string; receiptFooter: string };
type ShiftAudit = {
  id: string;
  outletName: string;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: string;
  cashSales: string;
  onlineSales: string;
  closingCash: string | null;
  cashDifference: string | null;
};
type DashboardReport = {
  summary: FinancialSummary;
  dailySummary: FinancialSummary;
  weeklySummary: FinancialSummary;
  monthlySummary: FinancialSummary;
  shifts: ShiftAudit[];
};
type ReportPeriod = "DAY" | "WEEK" | "MONTH" | "CUSTOM";
type FinancialSummary = {
  revenue: string;
  cashSales: string;
  onlineSales: string;
  grossProfit: string;
  expenses: string;
  netProfit: string;
  orderCount: number;
};
type Expense = {
  id: string;
  category: string;
  description: string;
  amount: string | number;
  expenseDate: string;
  outlet: { id: string; name: string };
  recordedBy: { id: string; name: string };
};
type DashboardTab =
  | "outlets"
  | "staff"
  | "products"
  | "expenses"
  | "settings";

const emptySummary: FinancialSummary = {
  revenue: "0.00",
  cashSales: "0.00",
  onlineSales: "0.00",
  grossProfit: "0.00",
  expenses: "0.00",
  netProfit: "0.00",
  orderCount: 0,
};

const navigation: { value: DashboardTab; label: string; icon: typeof Store }[] = [
  { value: "outlets", label: "Cabang", icon: Building2 },
  { value: "staff", label: "Staff", icon: Users },
  { value: "products", label: "Menu & stok", icon: Package },
  { value: "expenses", label: "Biaya operasional", icon: Wallet },
  { value: "settings", label: "Pengaturan toko", icon: Settings },
];

export default function Dashboard() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const role = session?.user.role as Role | undefined;
  const isOwner = role === "OWNER";
  const [activeTab, setActiveTab] = useState<DashboardTab>("outlets");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    brandName: "WARPHI",
    receiptFooter: "Terima kasih telah berkunjung!",
  });
  const [selectedOutletId, setSelectedOutletId] = useState("all");
  const [selectedCashierId, setSelectedCashierId] = useState("all");
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("DAY");
  const [todayKey, setTodayKey] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [financialSummary, setFinancialSummary] = useState(emptySummary);
  const [shiftAudit, setShiftAudit] = useState<ShiftAudit[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const availableCashiers = useMemo(
    () =>
      staff.filter(
        (member) =>
          member.role === "CASHIER" &&
          (selectedOutletId === "all" ||
            member.outlets.some((outlet) => outlet.id === selectedOutletId)),
      ),
    [selectedOutletId, staff],
  );
  const effectiveCashierId =
    selectedCashierId === "all" ||
    availableCashiers.some((cashier) => cashier.id === selectedCashierId)
      ? selectedCashierId
      : "all";
  const activeStartDate = !todayKey
    ? ""
    : reportPeriod === "DAY"
      ? todayKey
      : reportPeriod === "WEEK"
        ? getWeekStartDateKey(todayKey)
        : reportPeriod === "MONTH"
          ? `${todayKey.slice(0, 7)}-01`
          : startDate;
  const activeEndDate =
    reportPeriod === "CUSTOM" ? endDate : todayKey;
  const reportPeriodLabel = {
    DAY: "Harian",
    WEEK: "Mingguan",
    MONTH: "Bulanan",
    CUSTOM: "Custom Tanggal",
  }[reportPeriod];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const today = getJakartaDateKey();
      setTodayKey(today);
      setStartDate(today);
      setEndDate(today);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (isPending) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (role === "CASHIER") router.replace("/pos");
  }, [isPending, role, router, session]);

  useEffect(() => {
    if (!session || role === "CASHIER") return;
    let cancelled = false;

    async function fetchDashboardData() {
      try {
        const [outletResponse, staffResponse, categoryResponse, settingsResponse] =
          await Promise.all([
            apiRequest<{ outlets: Outlet[] }>("/api/outlets"),
            apiRequest<{ staff: Staff[] }>("/api/staff"),
            apiRequest<{ categories: Category[] }>("/api/categories"),
            apiRequest<{ settings: StoreSettings }>("/api/settings"),
          ]);
        if (cancelled) return;
        setOutlets(outletResponse.outlets);
        setStaff(staffResponse.staff);
        setCategories(categoryResponse.categories);
        setSettings(settingsResponse.settings);
        setSelectedOutletId((current) => {
          const currentIsAssigned = outletResponse.outlets.some(
            ({ id }) => id === current,
          );
          if (role === "OWNER") {
            return current === "all" || currentIsAssigned ? current : "all";
          }
          return currentIsAssigned
            ? current
            : "all";
        });
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Data dashboard gagal dimuat.",
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void fetchDashboardData();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, role, session]);

  useEffect(() => {
    if (!session || role === "CASHIER" || !activeStartDate || !activeEndDate) return;
    let active = true;
    const params = new URLSearchParams({
      period: reportPeriod,
      startDate: activeStartDate,
      endDate: activeEndDate,
    });
    if (selectedOutletId !== "all") {
      params.set("outletId", selectedOutletId);
    }
    if (effectiveCashierId !== "all") {
      params.set("cashierId", effectiveCashierId);
    }

    apiRequest<DashboardReport>(`/api/dashboard?${params.toString()}`)
      .then((report) => {
        if (!active) return;
        setFinancialSummary(report.summary);
        setShiftAudit(report.shifts);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(
            error instanceof Error ? error.message : "Ringkasan gagal dimuat.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [
    activeEndDate,
    activeStartDate,
    role,
    effectiveCashierId,
    reportPeriod,
    selectedOutletId,
    session,
  ]);

  async function exportWorkbook() {
    setIsExporting(true);
    try {
      const params = new URLSearchParams({
        startDate: activeStartDate,
        endDate: activeEndDate,
      });
      if (selectedOutletId !== "all") {
        params.set("outletId", selectedOutletId);
      }
      if (effectiveCashierId !== "all") {
        params.set("cashierId", effectiveCashierId);
      }
      const response = await fetch(`/api/reports/export?${params.toString()}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(body?.error || "Export laporan gagal.");
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      const disposition = response.headers.get("content-disposition");
      const filename = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
      anchor.download = filename ?? "laporan-warphi.xlsx";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Export laporan gagal.");
    } finally {
      setIsExporting(false);
    }
  }

  async function signOut() {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (isPending || !session || role === "CASHIER") {
    return <LoadingScreen />;
  }

  const visibleNavigation = navigation.filter(
    (item) => item.value !== "settings" || isOwner,
  );
  const activeLabel =
    visibleNavigation.find((item) => item.value === activeTab)?.label ?? "Cabang";

  function renderNavigation(mobile = false) {
    return visibleNavigation.map(({ value, label, icon: Icon }) => (
      <Button
        key={value}
        className="w-full justify-start gap-3"
        variant={activeTab === value ? "secondary" : "ghost"}
        onClick={() => {
          setActiveTab(value);
          if (mobile) setMobileNavOpen(false);
        }}
      >
        <Icon className="size-4" />
        {label}
      </Button>
    ));
  }

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-card px-4 py-6 md:flex">
        <BrandMark name={settings.brandName} />
        <p className="mb-3 mt-9 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Workspace
        </p>
        <nav className="space-y-1">{renderNavigation()}</nav>
        <div className="mt-auto rounded-2xl bg-secondary/70 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-primary" />
            Akses {role === "OWNER" ? "Owner" : "Manager"}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {session.user.name}
            <br />
            Kelola operasional harian Warphi.
          </p>
        </div>
      </aside>

      <div className="md:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b bg-background/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
              <SheetTrigger asChild>
                <Button className="md:hidden" size="icon" variant="outline" aria-label="Buka navigasi">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[min(19rem,85vw)]">
                <SheetHeader>
                  <SheetTitle><BrandMark name={settings.brandName} /></SheetTitle>
                </SheetHeader>
                <nav className="space-y-1 px-4">{renderNavigation(true)}</nav>
              </SheetContent>
            </Sheet>
            <div>
              <p className="text-xs text-muted-foreground">POS Warphi / Dashboard</p>
              <h1 className="font-semibold">{activeLabel}</h1>
            </div>
          </div>
          <Button className="gap-2" onClick={signOut} variant="ghost" size="sm">
            <LogOut className="size-4" />
            <span className="hidden sm:inline">Keluar</span>
          </Button>
        </header>

        <main className="mx-auto max-w-[1440px] space-y-6 p-3 pb-12 sm:p-4 md:p-6 lg:p-8">
          <section className="flex flex-col gap-4">
            <div>
              <p className="text-sm text-muted-foreground">
                Periode {reportPeriodLabel} ·{" "}
                {formatDateRange(activeStartDate, activeEndDate)}
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
                Selamat bekerja, {session.user.name.split(" ")[0]}
              </h2>
            </div>
            <div className="grid w-full min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-6 xl:items-end">
              <Select
                value={reportPeriod}
                onValueChange={(value) => setReportPeriod(value as ReportPeriod)}
              >
                <SelectTrigger className="h-10 w-full bg-card">
                  <SelectValue placeholder="Periode laporan" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DAY">Harian</SelectItem>
                  <SelectItem value="WEEK">Mingguan</SelectItem>
                  <SelectItem value="MONTH">Bulanan</SelectItem>
                  <SelectItem value="CUSTOM">Custom Tanggal</SelectItem>
                </SelectContent>
              </Select>
              <Select value={selectedOutletId} onValueChange={setSelectedOutletId}>
                <SelectTrigger className="h-10 w-full bg-card">
                  <SelectValue placeholder="Pilih cabang" />
                </SelectTrigger>
                <SelectContent>
                  {isOwner && <SelectItem value="all">Semua Cabang</SelectItem>}
                  {!isOwner && (
                    <SelectItem value="all">Semua Cabang Tugas</SelectItem>
                  )}
                  {outlets.map((outlet) => (
                    <SelectItem key={outlet.id} value={outlet.id}>
                      {outlet.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={selectedCashierId}
                onValueChange={setSelectedCashierId}
              >
                <SelectTrigger className="h-10 w-full bg-card">
                  <SelectValue placeholder="Semua kasir" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua Kasir</SelectItem>
                  {availableCashiers.map((cashier) => (
                    <SelectItem key={cashier.id} value={cashier.id}>
                      {cashier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {reportPeriod === "CUSTOM" && (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="report-start-date" className="text-xs text-muted-foreground">
                      Dari tanggal
                    </Label>
                    <Input
                      id="report-start-date"
                      className="h-10"
                      type="date"
                      max={endDate}
                      value={startDate}
                      onChange={(event) => setStartDate(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="report-end-date" className="text-xs text-muted-foreground">
                      Sampai tanggal
                    </Label>
                    <Input
                      id="report-end-date"
                      className="h-10"
                      type="date"
                      min={startDate}
                      max={todayKey}
                      value={endDate}
                      onChange={(event) => setEndDate(event.target.value)}
                    />
                  </div>
                </>
              )}
              <Button className="h-10 w-fit justify-self-start gap-2 sm:col-span-2 xl:col-span-1 xl:col-start-6 xl:justify-self-end" disabled={isExporting || !activeStartDate || !activeEndDate} onClick={exportWorkbook}>
                <Download className="size-4" />
                {isExporting ? "Menyiapkan..." : "Export Excel (.xlsx)"}
              </Button>
            </div>
          </section>

          <FinancialSummaryCards
            title={`Ringkasan ${reportPeriodLabel}`}
            summary={financialSummary}
          />

          <ShiftAuditTable shifts={shiftAudit} />

          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as DashboardTab)}>
            <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-xl bg-muted p-1">
              {visibleNavigation.map(({ value, label }) => (
                <TabsTrigger className="shrink-0" key={value} value={value}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="outlets" className="mt-5">
              <OutletsPanel
                canManage
                isOwner={isOwner}
                outlets={outlets}
                onChanged={() => setRefreshKey((key) => key + 1)}
              />
            </TabsContent>
            <TabsContent value="staff" className="mt-5">
              <StaffPanel
                canManage
                canCreate={isOwner}
                outlets={outlets}
                staff={staff}
                selectedOutletId={selectedOutletId}
                onChanged={() => setRefreshKey((key) => key + 1)}
              />
            </TabsContent>
            <TabsContent value="products" className="mt-5">
              <ProductsPanel
                isOwner={isOwner}
                categories={categories}
                outlets={outlets}
                selectedOutletId={selectedOutletId}
              />
            </TabsContent>
            <TabsContent value="expenses" className="mt-5">
              <ExpensesPanel
                outlets={outlets}
                selectedOutletId={selectedOutletId}
                startDate={activeStartDate}
                endDate={activeEndDate}
              />
            </TabsContent>
            {isOwner && (
              <TabsContent value="settings" className="mt-5">
                  <SettingsPanel
                    key={`${settings.brandName}:${settings.receiptFooter}`}
                    settings={settings}
                    onSaved={setSettings}
                  />
              </TabsContent>
            )}
          </Tabs>
          {isLoading && <p className="sr-only">Memuat dashboard...</p>}
        </main>
      </div>
    </div>
  );
}

function formatDateRange(startDate: string, endDate: string) {
  if (!startDate || !endDate) return "Menyiapkan rentang tanggal…";

  const formatDate = (date: string) =>
    new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeZone: "Asia/Jakarta",
    }).format(new Date(`${date}T00:00:00+07:00`));

  return startDate === endDate
    ? formatDate(startDate)
    : `${formatDate(startDate)} - ${formatDate(endDate)}`;
}

function FinancialSummaryCards({
  title,
  summary,
}: {
  title: string;
  summary: FinancialSummary;
}) {
  const metrics = [
    { label: "Omzet", value: summary.revenue, icon: Wallet, tone: "bg-amber-100 text-amber-900" },
    { label: "Pemasukan Tunai", value: summary.cashSales, icon: Banknote, tone: "bg-emerald-100 text-emerald-800" },
    { label: "Pemasukan Online", value: summary.onlineSales, icon: CreditCard, tone: "bg-sky-100 text-sky-800" },
    { label: "Laba Kotor", value: summary.grossProfit, icon: TrendingUp, tone: "bg-violet-100 text-violet-800" },
    { label: "Biaya Operasional", value: summary.expenses, icon: ReceiptText, tone: "bg-rose-100 text-rose-800" },
    { label: "Laba Bersih", value: summary.netProfit, icon: CircleDollarSign, tone: "bg-lime-100 text-lime-800" },
  ];

  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">
          Omzet, pemasukan, biaya operasional, dan laba dihitung dari transaksi
          PAID.
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric, index) => {
          const Icon = metric.icon;
          return (
          <Card
            className={
              index === 0
                ? "min-w-0 border-amber-900/10 bg-gradient-to-br from-card to-amber-50/70 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                : "min-w-0 transition hover:-translate-y-0.5 hover:shadow-md"
            }
            key={metric.label}
          >
            <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
              <div className="min-w-0 space-y-1">
                <CardDescription>{metric.label}</CardDescription>
                <CardTitle className="break-all text-xl leading-tight tabular-nums sm:text-2xl">
                  {formatRupiah(metric.value)}
                </CardTitle>
              </div>
              <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${metric.tone}`}>
                <Icon className="size-5" />
              </span>
            </CardHeader>
          </Card>
          );
        })}
      </div>
    </section>
  );
}

function formatDateTime(value: string | null) {
  if (!value) return "Belum ditutup";

  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

function ShiftAuditTable({ shifts }: { shifts: ShiftAudit[] }) {
  return (
    <Card className="min-w-0 max-w-full">
      <CardHeader>
        <CardTitle>Riwayat &amp; Audit Shift Kasir</CardTitle>
        <CardDescription>
          Penjualan shift menghitung transaksi berstatus PAID.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="max-w-full min-w-0 overflow-x-auto rounded-xl border">
          <Table className="min-w-[1100px]">
            <TableHeader>
              <TableRow>
                <TableHead>Cabang</TableHead>
                <TableHead>Kasir</TableHead>
                <TableHead>Waktu Buka</TableHead>
                <TableHead>Waktu Tutup</TableHead>
                <TableHead className="text-right">Modal Awal</TableHead>
                <TableHead className="text-right">Penjualan Tunai</TableHead>
                <TableHead className="text-right">Penjualan Online</TableHead>
                <TableHead className="text-right">Uang Fisik Akhir</TableHead>
                <TableHead>Selisih Kas</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shifts.map((shift) => (
                <TableRow key={shift.id}>
                  <TableCell className="min-w-40 font-medium">
                    {shift.outletName}
                  </TableCell>
                  <TableCell className="min-w-36">{shift.cashierName}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(shift.openedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(shift.closedAt)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatRupiah(shift.openingCash)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatRupiah(shift.cashSales)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatRupiah(shift.onlineSales)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {shift.closingCash === null
                      ? "Belum ditutup"
                      : formatRupiah(shift.closingCash)}
                  </TableCell>
                  <TableCell>
                    <CashDifferenceBadge value={shift.cashDifference} />
                  </TableCell>
                </TableRow>
              ))}
              {shifts.length === 0 && (
                <TableRow>
                  <TableCell
                    className="py-10 text-center text-muted-foreground"
                    colSpan={9}
                  >
                    Tidak ada shift pada periode ini.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function formatExpenseDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

function CashDifferenceBadge({ value }: { value: string | null }) {
  if (value === null) {
    return <Badge variant="outline">Belum ditutup</Badge>;
  }

  const difference = Number(value);
  if (difference === 0) {
    return (
      <Badge
        className="border-emerald-200 bg-emerald-50 text-emerald-700"
        variant="outline"
      >
        Sesuai
      </Badge>
    );
  }

  return (
    <Badge variant="destructive">
      {difference < 0
        ? `Kurang ${formatRupiah(Math.abs(difference))}`
        : `Lebih ${formatRupiah(difference)}`}
    </Badge>
  );
}

function ExpensesPanel({
  outlets,
  selectedOutletId,
  startDate,
  endDate,
}: {
  outlets: Outlet[];
  selectedOutletId: string;
  startDate: string;
  endDate: string;
}) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [outletId, setOutletId] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setExpenseDate(getJakartaDateKey()),
      0,
    );
    return () => window.clearTimeout(timer);
  }, []);

  const effectiveExpenseOutletId =
    selectedOutletId !== "all"
      ? selectedOutletId
      : outlets.some((outlet) => outlet.id === outletId)
        ? outletId
        : outlets[0]?.id ?? "";

  useEffect(() => {
    if (!startDate || !endDate) return;
    let active = true;
    const params = new URLSearchParams({ startDate, endDate });
    if (selectedOutletId !== "all") params.set("outletId", selectedOutletId);

    apiRequest<{ expenses: Expense[] }>(
      `/api/expenses?${params.toString()}`,
    )
      .then(({ expenses: rows }) => {
        if (active) setExpenses(rows);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(
            error instanceof Error ? error.message : "Biaya operasional gagal dimuat.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [endDate, refreshKey, selectedOutletId, startDate]);

  async function submitExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    try {
      await apiRequest("/api/expenses", {
        method: "POST",
        body: JSON.stringify({
          outletId: effectiveExpenseOutletId,
          category,
          description,
          amount: Number(amount),
          expenseDate,
        }),
      });
      toast.success("Biaya operasional berhasil dicatat.");
      setCategory("");
      setDescription("");
      setAmount("");
      setRefreshKey((key) => key + 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Biaya operasional gagal dicatat.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  const total = expenses.reduce(
    (sum, expense) => sum + Number(expense.amount),
    0,
  );

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.7fr)]">
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ReceiptText className="size-5 text-primary" />
            Catat biaya operasional
          </CardTitle>
          <CardDescription>
            Biaya disimpan per cabang dan digunakan menghitung laba bersih.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={submitExpense}>
            <FormField id="expense-outlet" label="Cabang">
              <Select
                value={effectiveExpenseOutletId}
                onValueChange={setOutletId}
              >
                <SelectTrigger id="expense-outlet" className="w-full">
                  <SelectValue placeholder="Pilih cabang" />
                </SelectTrigger>
                <SelectContent>
                  {outlets.map((outlet) => (
                    <SelectItem key={outlet.id} value={outlet.id}>
                      {outlet.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="expense-category" label="Kategori">
              <Input
                id="expense-category"
                maxLength={100}
                required
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="Contoh: Bahan baku"
              />
            </FormField>
            <FormField id="expense-description" label="Keterangan">
              <Input
                id="expense-description"
                maxLength={500}
                required
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Contoh: Pembelian susu"
              />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id="expense-amount" label="Jumlah (Rupiah)">
                <Input
                  id="expense-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </FormField>
              <FormField id="expense-date" label="Tanggal biaya">
                <Input
                  id="expense-date"
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(event) => setExpenseDate(event.target.value)}
                />
              </FormField>
            </div>
            <Button
              className="w-full"
              disabled={isSaving || !effectiveExpenseOutletId}
              type="submit"
            >
              {isSaving ? "Menyimpan..." : "Simpan biaya"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Riwayat biaya operasional</CardTitle>
            <CardDescription>
              Periode {formatDateRange(startDate, endDate)} · Total{" "}
              <span className="font-semibold tabular-nums">
                {formatRupiah(total)}
              </span>
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="max-w-full overflow-x-auto rounded-xl border">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Cabang</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead>Pencatat</TableHead>
                  <TableHead className="whitespace-nowrap text-right">
                    Jumlah
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((expense) => (
                  <TableRow key={expense.id}>
                    <TableCell className="whitespace-nowrap">
                      {formatExpenseDate(expense.expenseDate)}
                    </TableCell>
                    <TableCell>{expense.outlet.name}</TableCell>
                    <TableCell>{expense.category}</TableCell>
                    <TableCell className="min-w-40">
                      {expense.description}
                    </TableCell>
                    <TableCell>{expense.recordedBy.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {formatRupiah(expense.amount)}
                    </TableCell>
                  </TableRow>
                ))}
                {expenses.length === 0 && (
                  <TableRow>
                    <TableCell
                      className="py-10 text-center text-muted-foreground"
                      colSpan={6}
                    >
                      Tidak ada biaya pada periode ini.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function LoadingScreen() {
  return (
    <main className="grid min-h-screen place-items-center">
      <div className="flex items-center gap-3 text-muted-foreground">
        <Coffee className="size-5 animate-pulse text-primary" />
        Memuat POS Warphi...
      </div>
    </main>
  );
}

function BrandMark({ name }: { name: string }) {
  return (
    <BrandLogo className="px-2" logoClassName="h-8" name={name} />
  );
}

function OutletsPanel({
  outlets,
  canManage,
  isOwner,
  onChanged,
}: {
  outlets: Outlet[];
  canManage: boolean;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Outlet | null>(null);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [taxRate, setTaxRate] = useState("0");

  function startEdit(outlet?: Outlet) {
    setEditing(outlet ?? null);
    setName(outlet?.name ?? "");
    setAddress(outlet?.address ?? "");
    setTaxRate(String(outlet?.taxRate ?? 0));
    setOpen(true);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing && !isOwner) {
      toast.error("Hanya Owner yang dapat menambahkan cabang.");
      return;
    }

    setSaving(true);
    try {
      const body = {
        name,
        address,
        taxRate: Number(taxRate),
      };
      if (editing) {
        if (isOwner) {
          await apiRequest("/api/outlets", {
            method: "PATCH",
            body: JSON.stringify({ outletId: editing.id, ...body }),
          });
        } else {
          await apiRequest(`/api/outlets/${encodeURIComponent(editing.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ taxRate: body.taxRate }),
          });
        }
      } else {
        await apiRequest("/api/outlets", {
          method: "POST",
          body: JSON.stringify(body),
        });
      }
      toast.success(editing ? "Cabang diperbarui." : "Cabang ditambahkan.");
      setOpen(false);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cabang gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Cabang Warphi</CardTitle>
          <CardDescription className="mt-1">
            Data cabang dan tarif pajak transaksi.
          </CardDescription>
        </div>
        {canManage && (
          <Dialog open={open} onOpenChange={setOpen}>
            {isOwner && (
              <Button onClick={() => startEdit()} className="shrink-0">
                Tambah cabang
              </Button>
            )}
            <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {editing
                    ? isOwner
                      ? "Edit cabang"
                      : "Ubah pajak cabang"
                    : "Tambah cabang"}
                </DialogTitle>
                <DialogDescription>
                  {isOwner
                    ? "Tarif pajak berupa persentase tambahan."
                    : "Manager dapat mengubah tarif pajak pada cabang tugasnya."}
                </DialogDescription>
              </DialogHeader>
              <form className="space-y-4" onSubmit={submit}>
                {isOwner && (
                  <>
                    <FormField id="outlet-name" label="Nama cabang">
                      <Input id="outlet-name" maxLength={120} required value={name} onChange={(event) => setName(event.target.value)} />
                    </FormField>
                    <FormField id="outlet-address" label="Alamat">
                      <Input id="outlet-address" maxLength={255} value={address} onChange={(event) => setAddress(event.target.value)} />
                    </FormField>
                  </>
                )}
                <FormField id="outlet-tax" label="Pajak (%)">
                  <Input id="outlet-tax" type="number" min="0" max="100" step="0.01" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} />
                </FormField>
                <Button className="w-full" disabled={saving} type="submit">
                  {saving ? "Menyimpan..." : "Simpan perubahan"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>
      <CardContent>
        <div className="max-w-full overflow-x-auto rounded-xl border">
          <Table className="min-w-[560px]">
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Alamat</TableHead>
                <TableHead>Pajak</TableHead>
                {canManage && <TableHead className="text-right">Aksi</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {outlets.map((outlet) => (
                <TableRow key={outlet.id}>
                  <TableCell className="min-w-40 font-medium">{outlet.name}</TableCell>
                  <TableCell className="min-w-48">{outlet.address || "—"}</TableCell>
                  <TableCell>{Number(outlet.taxRate)}%</TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => startEdit(outlet)}>
                        Edit
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {outlets.length === 0 && (
                <TableRow><TableCell colSpan={canManage ? 4 : 3} className="py-10 text-center text-muted-foreground">Belum ada cabang aktif.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function StaffPanel({
  canManage,
  canCreate,
  outlets,
  staff,
  selectedOutletId,
  onChanged,
}: {
  canManage: boolean;
  canCreate: boolean;
  outlets: Outlet[];
  staff: Staff[];
  selectedOutletId: string;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"MANAGER" | "CASHIER">("CASHIER");
  const [securityPin, setSecurityPin] = useState("");
  const [outletId, setOutletId] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const rows = selectedOutletId === "all"
    ? staff
    : staff.filter((member) => member.outlets.some((outlet) => outlet.id === selectedOutletId));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editingStaff) {
        await apiRequest("/api/staff", {
          method: "PATCH",
          body: JSON.stringify({
            staffId: editingStaff.id,
            name,
            email,
            ...(password ? { password } : {}),
            ...(securityPin ? { securityPin } : {}),
            ...(canCreate ? { role, outletId } : {}),
          }),
        });
        toast.success("Data staff berhasil diperbarui.");
      } else {
        await apiRequest("/api/staff", {
          method: "POST",
          body: JSON.stringify({ name, email, password, role, securityPin, outletId }),
        });
        toast.success("Akun staff berhasil dibuat.");
      }
      setOpen(false);
      setEditingStaff(null);
      setName("");
      setEmail("");
      setPassword("");
      setSecurityPin("");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Data staff gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(member: Staff) {
    setEditingStaff(member);
    setName(member.name);
    setEmail(member.email);
    setPassword("");
    setSecurityPin("");
    setRole(member.role === "MANAGER" ? "MANAGER" : "CASHIER");
    setOutletId(member.outlets[0]?.id ?? selectedOutletId);
    setOpen(true);
  }

  async function deleteMember(member: Staff) {
    if (!window.confirm(`Hapus akun staff ${member.name}?`)) return;
    try {
      await apiRequest("/api/staff", {
        method: "DELETE",
        body: JSON.stringify({ staffId: member.id }),
      });
      toast.success("Akun staff berhasil dihapus.");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Akun staff gagal dihapus.");
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Manajemen staff</CardTitle>
          <CardDescription className="mt-1">Akun dan penugasan cabang aktif.</CardDescription>
        </div>
        {canManage && (
          <Dialog open={open} onOpenChange={setOpen}>
            {canCreate && <DialogTrigger asChild>
                <Button onClick={() => {
                  setEditingStaff(null);
                  setName("");
                  setEmail("");
                  setPassword("");
                  setSecurityPin("");
                  setRole("CASHIER");
                  setOutletId(selectedOutletId === "all" ? outlets[0]?.id ?? "" : selectedOutletId);
                }}>
                  Tambah staff
                </Button>
              </DialogTrigger>}
            <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto p-4 sm:max-w-lg sm:p-6">
              <DialogHeader>
                <DialogTitle>{editingStaff ? "Edit staff" : "Buat akun staff"}</DialogTitle>
                <DialogDescription>Password dan PIN disimpan dalam bentuk hash. Kosongkan keduanya jika tidak ingin mengubah.</DialogDescription>
              </DialogHeader>
              <form className="space-y-4" onSubmit={submit}>
                <FormField id="staff-name" label="Nama">
                  <Input id="staff-name" maxLength={100} required value={name} onChange={(event) => setName(event.target.value)} />
                </FormField>
                <FormField id="staff-email" label="Email">
                  <Input id="staff-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
                </FormField>
                <FormField id="staff-password" label={editingStaff ? "Password baru (opsional)" : "Password"}>
                  <Input id="staff-password" type="password" minLength={8} required={!editingStaff} value={password} onChange={(event) => setPassword(event.target.value)} />
                </FormField>
                {canCreate && <FormField id="staff-role" label="Role">
                  <Select value={role} onValueChange={(value) => {
                    if (value === "MANAGER" || value === "CASHIER") {
                      setRole(value);
                      setSecurityPin("");
                    }
                  }}>
                    <SelectTrigger id="staff-role" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MANAGER">Manager</SelectItem>
                      <SelectItem value="CASHIER">Kasir</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>}
                <FormField id="staff-pin" label={editingStaff ? `PIN baru ${role === "CASHIER" ? "4" : "6"} digit (opsional)` : `PIN ${role === "CASHIER" ? "4" : "6"} digit`}>
                  <Input id="staff-pin" inputMode="numeric" maxLength={role === "CASHIER" ? 4 : 6} pattern={`\\d{${role === "CASHIER" ? 4 : 6}}`} required={!editingStaff} value={securityPin} onChange={(event) => setSecurityPin(event.target.value.replace(/\D/g, ""))} />
                </FormField>
                {canCreate && <FormField id="staff-outlet" label="Cabang tugas">
                  <Select value={outletId} onValueChange={setOutletId}>
                    <SelectTrigger id="staff-outlet" className="w-full"><SelectValue placeholder="Pilih cabang" /></SelectTrigger>
                    <SelectContent>{outlets.map((outlet) => <SelectItem key={outlet.id} value={outlet.id}>{outlet.name}</SelectItem>)}</SelectContent>
                  </Select>
                </FormField>}
                <Button className="w-full" disabled={saving || (canCreate && !outletId)} type="submit">
                  {saving ? "Menyimpan..." : editingStaff ? "Simpan perubahan" : "Buat akun"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>
      <CardContent>
        <div className="max-w-full overflow-x-auto rounded-xl border">
          <Table className="min-w-[720px]">
            <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Cabang</TableHead>{canManage && <TableHead className="text-right">Aksi</TableHead>}</TableRow></TableHeader>
            <TableBody>
              {rows.map((member) => (
                <TableRow key={member.id}>
                  <TableCell className="min-w-36 font-medium">{member.name}</TableCell>
                  <TableCell className="min-w-48">{member.email}</TableCell>
                  <TableCell><Badge variant="secondary">{member.role}</Badge></TableCell>
                  <TableCell className="min-w-40">{member.outlets.map((outlet) => outlet.name).join(", ") || "—"}</TableCell>
                  {canManage && <TableCell className="space-x-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => startEdit(member)}>Edit</Button>
                    <Button size="sm" variant="destructive" onClick={() => void deleteMember(member)}>Hapus</Button>
                  </TableCell>}
                </TableRow>
              ))}
              {rows.length === 0 && <TableRow><TableCell colSpan={canManage ? 5 : 4} className="py-10 text-center text-muted-foreground">Tidak ada staff pada filter ini.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function ProductsPanel({
  isOwner,
  categories,
  outlets,
  selectedOutletId,
}: {
  isOwner: boolean;
  categories: Category[];
  outlets: Outlet[];
  selectedOutletId: string;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedOutletId, setLoadedOutletId] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [stock, setStock] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [outletId, setOutletId] = useState("");
  const [modifierType, setModifierType] = useState<"DRINK" | "FOOD" | "NONE">("DRINK");
  const [imageUrl, setImageUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (selectedOutletId === "all") return;
    let cancelled = false;
    apiRequest<{ products: Product[] }>(
      `/api/products?outletId=${encodeURIComponent(selectedOutletId)}`,
    )
      .then(({ products: nextProducts }) => {
        if (cancelled) return;
        setProducts(nextProducts);
        setLoadedOutletId(selectedOutletId);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setProducts([]);
        setLoadedOutletId(selectedOutletId);
        toast.error(error instanceof Error ? error.message : "Menu gagal dimuat.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOutletId]);

  async function uploadImage(file?: File) {
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const { url } = await apiRequest<{ url: string }>("/api/upload", {
        method: "POST",
        body: formData,
      });
      setImageUrl(url);
      toast.success("Foto berhasil dikompres ke WebP.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Foto gagal diunggah.");
    } finally {
      setUploading(false);
    }
  }

  async function saveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest("/api/products", {
        method: editingProduct ? "PATCH" : "POST",
        body: JSON.stringify({
          ...(editingProduct ? { productId: editingProduct.id } : {}),
          ...(!isOwner ? { outletId: selectedOutletId } : {}),
          name,
          description,
          costPrice: Number(costPrice),
          basePrice: Number(basePrice),
          ...(editingProduct
            ? {
                categoryId,
                modifierType,
                imageUrl: imageUrl || null,
              }
            : {
                categoryId,
                outletId,
                stock: Number(stock),
                modifierType,
                ...(imageUrl ? { imageUrl } : {}),
              }),
        }),
      });
      toast.success(editingProduct ? "Menu berhasil diperbarui." : "Menu berhasil ditambahkan.");
      setOpen(false);
      setEditingProduct(null);
      setName("");
      setDescription("");
      setCostPrice("");
      setBasePrice("");
      setStock("0");
      setImageUrl("");
      const { products: nextProducts } = await apiRequest<{ products: Product[] }>(
        `/api/products?outletId=${encodeURIComponent(selectedOutletId)}`,
      );
      setProducts(nextProducts);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Menu gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  function startEditProduct(product: Product) {
    setEditingProduct(product);
    setName(product.name);
    setDescription(product.description ?? "");
    setCostPrice(String(product.costPrice));
    setBasePrice(String(product.basePrice));
    setCategoryId(product.category.id);
    setModifierType(product.modifierType);
    setImageUrl(product.imageUrl ?? "");
    setOutletId(selectedOutletId);
    setOpen(true);
  }

  async function deleteProduct(product: Product) {
    const message = isOwner
      ? `Hapus menu ${product.name} dari seluruh cabang?`
      : `Hapus menu ${product.name} dari cabang ini?`;
    if (!window.confirm(message)) return;
    try {
      await apiRequest("/api/products", {
        method: "DELETE",
        body: JSON.stringify({ productId: product.id, outletId: selectedOutletId }),
      });
      setProducts((current) => current.filter(({ id }) => id !== product.id));
      toast.success(isOwner ? "Menu dinonaktifkan di seluruh cabang." : "Menu dihapus dari cabang ini.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Menu gagal dihapus.");
    }
  }

  async function updateStock(productId: string, value: string) {
    const nextStock = Number(value);
    if (!Number.isInteger(nextStock) || nextStock < 0) {
      toast.error("Stok harus berupa bilangan bulat minimal 0.");
      return;
    }
    try {
      await apiRequest("/api/products", {
        method: "PATCH",
        body: JSON.stringify({ productId, outletId: selectedOutletId, stock: nextStock }),
      });
      setProducts((current) =>
        current.map((product) =>
          product.id === productId
            ? {
                ...product,
                outletProducts: product.outletProducts.map((item) =>
                  item.outletId === selectedOutletId
                    ? { ...item, stock: nextStock, isAvailable: nextStock > 0 }
                    : item,
                ),
              }
            : product,
        ),
      );
      toast.success("Stok diperbarui.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Stok gagal diperbarui.");
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Menu & stok</CardTitle>
          <CardDescription className="mt-1">Pilih satu cabang untuk melihat dan memperbarui stok.</CardDescription>
        </div>
        {selectedOutletId !== "all" && (
          <Dialog open={open} onOpenChange={setOpen}>
            {isOwner && <DialogTrigger asChild><Button onClick={() => {
              setEditingProduct(null);
              setName("");
              setDescription("");
              setCostPrice("");
              setBasePrice("");
              setStock("0");
              setImageUrl("");
              setOutletId(selectedOutletId);
              setCategoryId(categories[0]?.id ?? "");
            }}>Tambah menu</Button></DialogTrigger>
            }
            <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto p-4 sm:max-w-lg sm:p-6">
              <DialogHeader><DialogTitle>{editingProduct ? "Edit menu" : "Tambah menu"}</DialogTitle><DialogDescription>{isOwner ? "Perubahan nama akan memperbarui slug global menu." : "Perubahan hanya berlaku untuk cabang tugas dan nama baru akan memperbarui slug cabang. Data dasar cabang lain tidak berubah."} Foto disimpan sebagai WebP 400×400.</DialogDescription></DialogHeader>
              <form className="space-y-4" onSubmit={saveProduct}>
                <FormField id="product-name" label="Nama menu"><Input id="product-name" required maxLength={150} value={name} onChange={(event) => setName(event.target.value)} /></FormField>
                <FormField id="product-description" label="Deskripsi"><Input id="product-description" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} /></FormField>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="product-cost" label="HPP"><Input id="product-cost" type="number" min="0" step="0.01" required value={costPrice} onChange={(event) => setCostPrice(event.target.value)} /></FormField>
                  <FormField id="product-price" label="Harga jual"><Input id="product-price" type="number" min="0" step="0.01" required value={basePrice} onChange={(event) => setBasePrice(event.target.value)} /></FormField>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="product-category" label="Kategori">
                    <Select value={categoryId} onValueChange={setCategoryId}><SelectTrigger id="product-category" className="w-full"><SelectValue placeholder="Pilih" /></SelectTrigger><SelectContent>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select>
                  </FormField>
                  {!editingProduct && <FormField id="product-stock" label="Stok awal"><Input id="product-stock" type="number" min="0" step="1" required value={stock} onChange={(event) => setStock(event.target.value)} /></FormField>}
                </div>
                <FormField id="product-type" label="Jenis modifier">
                  <Select value={modifierType} onValueChange={(value) => {
                    if (value === "DRINK" || value === "FOOD" || value === "NONE") setModifierType(value);
                  }}><SelectTrigger id="product-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="DRINK">Minuman</SelectItem><SelectItem value="FOOD">Makanan</SelectItem><SelectItem value="NONE">Tanpa modifier</SelectItem></SelectContent></Select>
                </FormField>
                <FormField id="product-image" label="Foto menu (opsional)">
                  <Input id="product-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadImage(event.target.files?.[0])} />
                  {imageUrl && <p className="text-xs text-muted-foreground">Tersimpan: {imageUrl}</p>}
                </FormField>
                <Button className="w-full" disabled={saving || uploading || !categoryId} type="submit">{uploading ? "Memproses foto..." : saving ? "Menyimpan..." : editingProduct ? "Simpan perubahan" : "Simpan menu"}</Button>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>
      <CardContent>
        {selectedOutletId === "all" ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Pilih satu cabang dari filter di atas untuk melihat stok menu.</div>
        ) : loading || loadedOutletId !== selectedOutletId ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Memuat menu...</div>
        ) : (
          <div className="max-w-full overflow-x-auto rounded-xl border">
            <Table className="min-w-[760px]">
              <TableHeader><TableRow><TableHead>Menu</TableHead><TableHead>Kategori</TableHead><TableHead>Harga</TableHead><TableHead>HPP</TableHead><TableHead>Status</TableHead><TableHead>Stok</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
              <TableBody>
                {products.map((product) => {
                  const outletProduct = product.outletProducts.find((item) => item.outletId === selectedOutletId);
                  const stockValue = outletProduct?.stock ?? 0;
                  return (
                    <TableRow key={product.id}>
                      <TableCell className="min-w-52">
                        <div className="flex items-center gap-3">
                          {product.imageUrl ? <span className="relative size-10 shrink-0 overflow-hidden rounded-lg"><Image className="object-cover" fill sizes="40px" src={product.imageUrl} alt="" unoptimized /></span> : <span className="grid size-10 place-items-center rounded-lg bg-secondary"><Coffee className="size-4" /></span>}
                          <span className="font-medium">{product.name}</span>
                        </div>
                      </TableCell>
                      <TableCell>{product.category.name}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{formatRupiah(product.basePrice)}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{formatRupiah(product.costPrice)}</TableCell>
                      <TableCell>{stockValue > 0 ? <Badge variant="secondary">Tersedia</Badge> : <Badge variant="destructive">Habis</Badge>}</TableCell>
                      <TableCell><Input className="h-9 w-24" aria-label={`Stok ${product.name}`} type="number" min="0" defaultValue={stockValue} onBlur={(event) => {
                        if (Number(event.target.value) !== stockValue) void updateStock(product.id, event.target.value);
                      }} /></TableCell>
                      <TableCell className="space-x-2 text-right">
                        <Button size="sm" variant="outline" onClick={() => startEditProduct(product)}>Edit</Button>
                        <Button size="sm" variant="destructive" onClick={() => void deleteProduct(product)}>Hapus</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {products.length === 0 && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Belum ada menu untuk cabang ini.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        )}
        {outlets.length === 0 && <p className="mt-4 text-sm text-muted-foreground">Belum ada cabang yang dapat dikelola.</p>}
      </CardContent>
    </Card>
  );
}

function SettingsPanel({
  settings,
  onSaved,
}: {
  settings: StoreSettings;
  onSaved: (settings: StoreSettings) => void;
}) {
  const [brandName, setBrandName] = useState(settings.brandName);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const { settings: updated } = await apiRequest<{ settings: StoreSettings }>(
        "/api/settings",
        {
          method: "PATCH",
          body: JSON.stringify({ brandName, receiptFooter }),
        },
      );
      onSaved(updated);
      toast.success("Pengaturan toko diperbarui.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Pengaturan gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Pengaturan toko</CardTitle>
        <CardDescription>Nama brand dan catatan yang dicetak pada struk.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-5" onSubmit={submit}>
          <FormField id="settings-brand" label="Nama toko utama">
            <Input id="settings-brand" maxLength={191} required value={brandName} onChange={(event) => setBrandName(event.target.value)} />
          </FormField>
          <FormField id="settings-footer" label="Footer struk">
            <Input id="settings-footer" maxLength={191} required value={receiptFooter} onChange={(event) => setReceiptFooter(event.target.value)} />
          </FormField>
          <Button disabled={saving} type="submit">{saving ? "Menyimpan..." : "Simpan pengaturan"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function FormField({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
