"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Check,
  Coffee,
  CreditCard,
  History,
  LockKeyhole,
  LogOut,
  Minus,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  ShieldCheck,
  Sparkles,
  UserRound,
  Trash2,
  UnlockKeyhole,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { apiRequest, formatRupiah } from "@/lib/api-client";
import { BrandLogo } from "@/components/brand-logo";
import { usePosStore, type CartItem } from "@/lib/pos-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  getJakartaDateKey,
  getWeekStartDateKey,
} from "@/lib/business-date";

type Role = "OWNER" | "MANAGER" | "CASHIER";
type Outlet = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  taxRate: string | number;
};
type Product = {
  id: string;
  name: string;
  basePrice: string | number;
  imageUrl: string | null;
  modifierType: "DRINK" | "FOOD" | "NONE";
  category: { id: string; name: string };
  outletProducts: { outletId: string; stock: number; isAvailable: boolean }[];
};
type Settings = { brandName: string; receiptFooter: string };
type Shift = {
  id: string;
  openingCash: string | number;
  openedAt: string;
  cashSales?: string | number;
  onlineSales?: string | number;
  expectedCash?: string | number;
};
type SupervisorResult = {
  valid: boolean;
  approvedById?: string;
  approvedByName?: string;
};
type Transaction = {
  id: string;
  shiftId?: string | null;
  businessDate?: string;
  orderNumber: number;
  customerName: string;
  subtotalAmount: string | number;
  discountAmount: string | number;
  taxAmount: string | number;
  totalAmount: string | number;
  cashReceived?: string | number | null;
  changeAmount?: string | number | null;
  paymentMethod: string;
  paymentStatus: string;
  isPayLater?: boolean;
  qrisUrl?: string | null;
  cashierName?: string;
  approvedByName?: string | null;
  createdAt: string;
  items: {
    productName: string;
    quantity: number;
    unitPrice: string | number;
    lineTotal: string | number;
    modifiers?: Record<string, string> | null;
    notes?: string | null;
  }[];
};
type Approval = { pin: string; approvedById: string; approvedByName: string };
type ApprovalAction = "discount" | "void" | null;
type HistoryStatus = "ALL" | "PAID" | "PENDING";
type HistoryPeriod = "TODAY" | "WEEK" | "MONTH" | "CUSTOM";

const paymentOptions = [
  { value: "CASH", label: "Tunai", icon: Banknote },
  { value: "QRIS_MIDTRANS", label: "QRIS Midtrans", icon: QrCode },
  { value: "QRIS_MANUAL", label: "QRIS Manual", icon: QrCode },
  { value: "TRANSFER", label: "Transfer", icon: CreditCard },
] as const;

export default function PosScreen() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const role = session?.user.role as Role | undefined;
  const items = usePosStore((state) => state.items);
  const addItem = usePosStore((state) => state.addItem);
  const decrementItem = usePosStore((state) => state.decrementItem);
  const removeItem = usePosStore((state) => state.removeItem);
  const clearCart = usePosStore((state) => state.clearCart);
  const screenLocked = usePosStore((state) => state.screenLocked);
  const setScreenLocked = usePosStore((state) => state.setScreenLocked);
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loadedHistoryQueryKey, setLoadedHistoryQueryKey] = useState("");
  const [settings, setSettings] = useState<Settings>({
    brandName: "WARPHI",
    receiptFooter: "Terima kasih telah berkunjung!",
  });
  const [shift, setShift] = useState<Shift | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [startingCash, setStartingCash] = useState("0");
  const [unlockPin, setUnlockPin] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [posView, setPosView] = useState<"MENU" | "HISTORY">("MENU");
  const [historyFilter, setHistoryFilter] = useState<HistoryStatus>("ALL");
  const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>("TODAY");
  const [todayKey, setTodayKey] = useState("");
  const [customHistoryStartDate, setCustomHistoryStartDate] = useState("");
  const [customHistoryEndDate, setCustomHistoryEndDate] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [modifierDialogOpen, setModifierDialogOpen] = useState(false);
  const [temperature, setTemperature] = useState("Normal Ice");
  const [sugar, setSugar] = useState("Normal Sugar");
  const [spice, setSpice] = useState("Normal");
  const [notes, setNotes] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [orderType, setOrderType] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [selectedTable, setSelectedTable] = useState("01");
  const [manualTable, setManualTable] = useState("");
  const [takeawayName, setTakeawayName] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [payLater, setPayLater] = useState(false);
  const [cashReceived, setCashReceived] = useState("");
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [pinApproval, setPinApproval] = useState<Approval | null>(null);
  const [approvalAction, setApprovalAction] = useState<ApprovalAction>(null);
  const [approvalPin, setApprovalPin] = useState("");
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [discountDraft, setDiscountDraft] = useState("");
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [qrisTransaction, setQrisTransaction] = useState<Transaction | null>(null);
  const [receipt, setReceipt] = useState<Transaction | null>(null);
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [endingCash, setEndingCash] = useState("");
  const [closeShiftLoading, setCloseShiftLoading] = useState(false);
  const [settlementTarget, setSettlementTarget] = useState<Transaction | null>(
    null,
  );
  const [settlementMethod, setSettlementMethod] = useState("CASH");
  const [settlementCashReceived, setSettlementCashReceived] = useState("");
  const [settlementConfirmed, setSettlementConfirmed] = useState(false);
  const [settlementLoading, setSettlementLoading] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newSecurityPin, setNewSecurityPin] = useState("");
  const [accountSettingsLoading, setAccountSettingsLoading] = useState(false);

  const historyStartDate =
    !todayKey
      ? ""
      : historyPeriod === "TODAY"
      ? todayKey
      : historyPeriod === "WEEK"
        ? getWeekStartDateKey(todayKey)
        : historyPeriod === "MONTH"
          ? `${todayKey.slice(0, 7)}-01`
          : customHistoryStartDate;
  const historyEndDate =
    !todayKey
      ? ""
      : historyPeriod === "CUSTOM"
        ? customHistoryEndDate
        : todayKey;
  const historyQueryKey = [
    outlet?.id ?? "",
    historyFilter,
    historyPeriod,
    historyStartDate,
    historyEndDate,
  ].join(":");
  const manualTableLabel = manualTable.trim();
  const customerName =
    orderType === "DINE_IN"
      ? `Meja ${
          selectedTable === "MANUAL"
            ? /^\d+$/.test(manualTableLabel)
              ? manualTableLabel.padStart(2, "0")
              : manualTableLabel
            : selectedTable
        }`
      : `Takeaway - ${takeawayName.trim()}`;
  const customerLabelValid =
    orderType === "DINE_IN"
      ? selectedTable !== "MANUAL" || manualTable.trim().length > 0
      : takeawayName.trim().length > 0;
  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [items],
  );
  const discountAmount = Math.round(subtotal * discountPercent) / 100;
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round(
    taxableAmount * Number(outlet?.taxRate ?? 0),
  ) / 100;
  const total = taxableAmount + taxAmount;
  const cashReady =
    payLater ||
    paymentMethod !== "CASH" ||
    (cashReceived !== "" && Number(cashReceived) >= total);
  const cartCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const categories = useMemo(() => {
    const categoryMap = new Map(
      products.map((product) => [product.category.id, product.category]),
    );
    return [...categoryMap.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }, [products]);
  const filteredProducts = products.filter(
    (product) =>
      product.name.toLowerCase().includes(search.toLowerCase()) &&
      (selectedCategoryId === "all" ||
        product.category.id === selectedCategoryId),
  );
  const visibleTransactions =
    loadedHistoryQueryKey === historyQueryKey ? transactions : [];
  const isHistoryLoading =
    historyLoading ||
    (Boolean(outlet) && loadedHistoryQueryKey !== historyQueryKey);

  useEffect(() => {
    if (isPending) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (role !== "CASHIER") router.replace("/dashboard");
  }, [isPending, role, router, session]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const today = getJakartaDateKey();
      setTodayKey(today);
      setCustomHistoryStartDate(today);
      setCustomHistoryEndDate(today);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const loadProductsAndShift = useCallback(async (outletId: string) => {
    const [productResponse, shiftResponse] = await Promise.all([
      apiRequest<{ products: Product[] }>(
        `/api/products?outletId=${encodeURIComponent(outletId)}`,
      ),
      apiRequest<{ shift: Shift | null }>(
        `/api/shifts?outletId=${encodeURIComponent(outletId)}`,
      ),
    ]);
    setProducts(productResponse.products);
    setShift(shiftResponse.shift);
  }, []);

  const loadTransactions = useCallback(
    async (
      outletId: string,
      status: HistoryStatus,
      startDate: string,
      endDate: string,
    ) => {
      const params = new URLSearchParams({
        outletId,
        status,
        startDate,
        endDate,
      });
      return apiRequest<{
        shiftId: string | null;
        transactions: Transaction[];
      }>(
        `/api/transactions?${params.toString()}`,
      );
    },
    [],
  );

  useEffect(() => {
    if (!outlet || !historyStartDate || !historyEndDate) return;

    let active = true;
    loadTransactions(
      outlet.id,
      historyFilter,
      historyStartDate,
      historyEndDate,
    )
      .then((response) => {
        if (!active) return;
        setTransactions(response.transactions);
        setLoadedHistoryQueryKey(historyQueryKey);
      })
      .catch((error: unknown) => {
        if (active) {
          setTransactions([]);
          setLoadedHistoryQueryKey(historyQueryKey);
          toast.error(
            error instanceof Error
              ? error.message
              : "Riwayat transaksi gagal dimuat.",
          );
        }
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    historyEndDate,
    historyFilter,
    historyQueryKey,
    historyStartDate,
    loadTransactions,
    outlet,
  ]);

  useEffect(() => {
    if (!session || role !== "CASHIER") return;
    let active = true;
    Promise.all([
      apiRequest<{ outlets: Outlet[] }>("/api/outlets"),
      apiRequest<{ settings: Settings }>("/api/settings"),
    ])
      .then(async ([outletResponse, settingsResponse]) => {
        if (!active) return;
        const assignedOutlet = outletResponse.outlets[0];
        setSettings(settingsResponse.settings);
        setOutlet(assignedOutlet ?? null);
        if (assignedOutlet) await loadProductsAndShift(assignedOutlet.id);
      })
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "Data POS gagal dimuat."),
      )
      .finally(() => {
        if (active) setPageLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadProductsAndShift, role, session]);

  function startCheckout() {
    setOrderType("DINE_IN");
    setSelectedTable("01");
    setManualTable("");
    setTakeawayName("");
    setPaymentMethod("CASH");
    setCashReceived("");
    setPayLater(false);
    setPaymentConfirmed(false);
    setCheckoutOpen(true);
  }

  async function openShift(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!outlet) return;
    try {
      const { shift: newShift } = await apiRequest<{ shift: Shift }>("/api/shifts", {
        method: "POST",
        body: JSON.stringify({
          action: "OPEN",
          outletId: outlet.id,
          startingCash: Number(startingCash),
        }),
      });
      setShift(newShift);
      toast.success("Shift dibuka. Selamat bertugas!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Shift gagal dibuka.");
    }
  }

  async function verifyUnlock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUnlocking(true);
    try {
      const result = await apiRequest<{ valid: boolean }>("/api/verify-pin", {
        method: "POST",
        body: JSON.stringify({ type: "SCREEN_UNLOCK", pin: unlockPin }),
      });
      if (!result.valid) {
        toast.error("PIN kasir tidak cocok.");
        setUnlockPin("");
        return;
      }
      setScreenLocked(false);
      setUnlockPin("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PIN gagal diverifikasi.");
    } finally {
      setUnlocking(false);
    }
  }

  function chooseProduct(product: Product) {
    const inventory = product.outletProducts.find((item) => item.outletId === outlet?.id);
    if (!inventory || inventory.stock <= 0 || !inventory.isAvailable) return;
    setSelectedProduct(product);
    setTemperature("Normal Ice");
    setSugar("Normal Sugar");
    setSpice("Normal");
    setNotes("");
    setModifierDialogOpen(true);
  }

  function addSelectedProduct() {
    if (!selectedProduct || !outlet) return;
    const inventory = selectedProduct.outletProducts.find((item) => item.outletId === outlet.id);
    if (!inventory) return;
    const modifiers: Record<string, string> = {};
    if (selectedProduct.modifierType === "DRINK") {
      modifiers.temperature = temperature;
      modifiers.sugar = sugar;
    } else if (selectedProduct.modifierType === "FOOD") {
      modifiers.spiceLevel = spice;
    }
    const added = addItem({
      productId: selectedProduct.id,
      name: selectedProduct.name,
      unitPrice: Number(selectedProduct.basePrice),
      stock: inventory.stock,
      imageUrl: selectedProduct.imageUrl,
      modifiers,
      notes: notes.trim(),
    });
    if (!added) {
      toast.error("Jumlah di keranjang sudah mencapai stok tersedia.");
      return;
    }
    setModifierDialogOpen(false);
    setSelectedProduct(null);
    toast.success(`${selectedProduct.name} ditambahkan.`);
  }

  function beginDiscount() {
    setVoidTarget(null);
    setApprovalAction("discount");
    setApprovalPin("");
    setApprovalDialogOpen();
  }

  function beginVoid(transaction: Transaction) {
    setVoidTarget(transaction);
    setApprovalAction("void");
    setApprovalPin("");
    setApprovalDialogOpen();
  }

  function updateDiscountForCart(nextSubtotal: number) {
    if (nextSubtotal <= 0) {
      setDiscountPercent(0);
      setPinApproval(null);
    }
  }

  function decreaseCartItem(item: CartItem) {
    updateDiscountForCart(subtotal - item.unitPrice);
    decrementItem(item.key);
  }

  function removeCartItem(item: CartItem) {
    updateDiscountForCart(subtotal - item.unitPrice * item.quantity);
    removeItem(item.key);
  }

  function setApprovalDialogOpen() {
    setSupervisorDialogOpen(true);
  }

  const [supervisorDialogOpen, setSupervisorDialogOpen] = useState(false);

  async function approveAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!outlet || !approvalAction) return;

    if (approvalAction === "void") {
      if (!voidTarget) return;
      setApprovalLoading(true);
      try {
        await apiRequest("/api/transactions", {
          method: "PATCH",
          body: JSON.stringify({
            action: "VOID",
            transactionId: voidTarget.id,
            supervisorPin: approvalPin,
          }),
        });
        const history = await loadTransactions(
          outlet.id,
          historyFilter,
          historyStartDate,
          historyEndDate,
        );
        setTransactions(history.transactions);
        setLoadedHistoryQueryKey(historyQueryKey);
        toast.success("Transaksi di-void dan stok dikembalikan.");
        setSupervisorDialogOpen(false);
        setVoidTarget(null);
        setApprovalAction(null);
        setApprovalPin("");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Transaksi gagal di-void.",
        );
      } finally {
        setApprovalLoading(false);
      }
      return;
    }

    const percent = Number(discountDraft);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
      toast.error("Diskon harus lebih dari 0% dan tidak boleh melebihi 100%.");
      return;
    }

    setApprovalLoading(true);
    try {
      const result = await apiRequest<SupervisorResult>("/api/verify-pin", {
        method: "POST",
        body: JSON.stringify({
          type: "SUPERVISOR_APPROVAL",
          outletId: outlet.id,
          pin: approvalPin,
        }),
      });
      if (!result.valid || !result.approvedById || !result.approvedByName) {
        toast.error("PIN manager atau owner tidak cocok.");
        setApprovalPin("");
        return;
      }
      setDiscountPercent(Math.round(percent * 100) / 100);
      setPinApproval({
        pin: approvalPin,
        approvedById: result.approvedById,
        approvedByName: result.approvedByName,
      });
      toast.success(`Diskon disetujui ${result.approvedByName}.`);
      setSupervisorDialogOpen(false);
      setApprovalAction(null);
      setApprovalPin("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PIN supervisor gagal diverifikasi.");
    } finally {
      setApprovalLoading(false);
    }
  }

  async function checkout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!outlet || items.length === 0) return;
    if (!customerLabelValid) {
      toast.error(
        orderType === "DINE_IN"
          ? "Masukkan nomor meja."
          : "Masukkan nama pelanggan.",
      );
      return;
    }
    if (!payLater && paymentMethod === "CASH" && Number(cashReceived) < total) {
      toast.error("Uang yang diterima kurang dari total pembayaran.");
      return;
    }
    if (
      !payLater &&
      (paymentMethod === "QRIS_MANUAL" || paymentMethod === "TRANSFER") &&
      !paymentConfirmed
    ) {
      toast.error("Konfirmasi pembayaran yang sudah diterima terlebih dahulu.");
      return;
    }

    setCheckoutLoading(true);
    const checkoutKey = idempotencyKey || crypto.randomUUID();
    setIdempotencyKey(checkoutKey);
    try {
      const result = await apiRequest<{
        transaction: Transaction;
        qrisUrl?: string;
      }>("/api/transactions", {
        method: "POST",
        body: JSON.stringify({
          outletId: outlet.id,
          idempotencyKey: checkoutKey,
          customerName: customerName.trim(),
          paymentMethod: payLater ? "CASH" : paymentMethod,
          payLater,
          ...(!payLater && paymentMethod === "CASH"
            ? { cashReceived: Number(cashReceived) }
            : {}),
          discountPercent,
          ...(pinApproval ? { supervisorPin: pinApproval.pin } : {}),
          items: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            ...(Object.keys(item.modifiers).length
              ? { modifiers: item.modifiers }
              : {}),
            ...(item.notes ? { notes: item.notes } : {}),
          })),
        }),
      });

      if (result.transaction.paymentStatus === "PENDING" && result.qrisUrl) {
        setQrisTransaction({ ...result.transaction, qrisUrl: result.qrisUrl });
      } else {
        setReceipt(result.transaction);
      }
      clearCart();
      setDiscountPercent(0);
      setPinApproval(null);
      setIdempotencyKey("");
      setOrderType("DINE_IN");
      setSelectedTable("01");
      setManualTable("");
      setTakeawayName("");
      setCashReceived("");
      setPaymentConfirmed(false);
      setPayLater(false);
      setCheckoutOpen(false);
      setCartOpen(false);
      try {
        const history = await loadTransactions(
          outlet.id,
          historyFilter,
          historyStartDate,
          historyEndDate,
        );
        setTransactions(history.transactions);
        setLoadedHistoryQueryKey(historyQueryKey);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Transaksi berhasil, tetapi riwayat gagal diperbarui: ${error.message}`
            : "Transaksi berhasil, tetapi riwayat gagal diperbarui.",
        );
      }
      try {
        await loadProductsAndShift(outlet.id);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Transaksi berhasil, tetapi menu gagal diperbarui: ${error.message}`
            : "Transaksi berhasil, tetapi menu gagal diperbarui.",
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Checkout gagal diproses.");
    } finally {
      setCheckoutLoading(false);
    }
  }

  function beginSettlement(transaction: Transaction) {
    setSettlementTarget(transaction);
    setSettlementMethod(
      transaction.paymentMethod === "QRIS_MIDTRANS"
        ? "QRIS_MIDTRANS"
        : "CASH",
    );
    setSettlementCashReceived("");
    setSettlementConfirmed(false);
  }

  async function settleTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settlementTarget || !outlet) return;

    if (
      settlementMethod === "CASH" &&
      Number(settlementCashReceived) < Number(settlementTarget.totalAmount)
    ) {
      toast.error("Uang yang diterima kurang dari total pembayaran.");
      return;
    }

    if (
      (settlementMethod === "QRIS_MANUAL" ||
        settlementMethod === "TRANSFER") &&
      !settlementConfirmed
    ) {
      toast.error("Konfirmasi pembayaran yang sudah diterima terlebih dahulu.");
      return;
    }

    setSettlementLoading(true);
    try {
      const result = await apiRequest<{
        transaction: Transaction;
        qrisUrl?: string;
      }>("/api/transactions", {
        method: "PATCH",
        body: JSON.stringify({
          action: "SETTLE",
          transactionId: settlementTarget.id,
          paymentMethod: settlementMethod,
          ...(settlementMethod === "CASH"
            ? { cashReceived: Number(settlementCashReceived) }
            : {}),
        }),
      });

      if (result.transaction.paymentStatus === "PENDING" && result.qrisUrl) {
        setQrisTransaction({
          ...result.transaction,
          qrisUrl: result.qrisUrl,
        });
      } else {
        setReceipt(result.transaction);
      }

      setSettlementTarget(null);
      setSettlementConfirmed(false);
      setSettlementCashReceived("");
      const history = await loadTransactions(
        outlet.id,
        historyFilter,
        historyStartDate,
        historyEndDate,
      );
      setTransactions(history.transactions);
      setLoadedHistoryQueryKey(historyQueryKey);
      try {
        await loadProductsAndShift(outlet.id);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Pelunasan diproses, tetapi stok gagal diperbarui: ${error.message}`
            : "Pelunasan diproses, tetapi stok gagal diperbarui.",
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Pelunasan gagal.");
    } finally {
      setSettlementLoading(false);
    }
  }

  async function closeShift(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!outlet) return;
    setCloseShiftLoading(true);
    try {
      await apiRequest("/api/shifts", {
        method: "POST",
        body: JSON.stringify({
          action: "CLOSE",
          outletId: outlet.id,
          endingCash: Number(endingCash),
        }),
      });
      setShift(null);
      setCloseShiftOpen(false);
      clearCart();
      setDiscountPercent(0);
      setPinApproval(null);
      toast.success("Shift ditutup. Anda akan keluar dari POS.");
      await signOut();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Shift gagal ditutup.");
    } finally {
      setCloseShiftLoading(false);
    }
  }

  async function updateAccountSettings(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!newPassword && !newSecurityPin) {
      toast.error("Masukkan password baru dan/atau PIN baru.");
      return;
    }
    if (newPassword && !currentPassword) {
      toast.error("Password saat ini wajib diisi untuk mengganti password.");
      return;
    }
    if (newSecurityPin && !/^\d{4}$/.test(newSecurityPin)) {
      toast.error("PIN kasir harus tepat 4 digit.");
      return;
    }

    setAccountSettingsLoading(true);
    try {
      await apiRequest("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          ...(newPassword ? { currentPassword, password: newPassword } : {}),
          ...(newSecurityPin ? { securityPin: newSecurityPin } : {}),
        }),
      });
      toast.success("Pengaturan akun berhasil diperbarui.");
      setCurrentPassword("");
      setNewPassword("");
      setNewSecurityPin("");
      setAccountSettingsOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Pengaturan akun gagal diperbarui.",
      );
    } finally {
      setAccountSettingsLoading(false);
    }
  }

  async function signOut() {
    try {
      const result = await authClient.signOut();
      if (result.error) {
        throw new Error(result.error.message || "Sesi gagal diakhiri.");
      }
      clearCart();
      setDiscountPercent(0);
      setPinApproval(null);
      setScreenLocked(false);
      router.replace("/login");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Sesi gagal diakhiri.",
      );
    }
  }

  if (isPending || !session || role !== "CASHIER") return <PosLoading />;
  if (pageLoading) return <PosLoading />;
  if (!outlet) {
    return (
      <main className="grid min-h-screen place-items-center p-6 text-center">
        <Card className="max-w-md">
          <CardHeader><CardTitle>Belum ada cabang tugas</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Hubungi Owner untuk menugaskan akun kasir ke cabang aktif.</p>
            <Button onClick={signOut} variant="outline">Keluar</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const shiftDialogOpen = !shift && !screenLocked;

  return (
    <main className="min-h-screen bg-background pb-24 md:pb-6">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-background/95 px-3 backdrop-blur sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <BrandLogo
              className="min-w-0 max-w-full"
              logoClassName="h-7 max-w-full"
              name={settings.brandName}
              textClassName="max-w-[28vw] truncate"
            />
            <p className="truncate text-xs text-muted-foreground">{outlet.name}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <div className="min-w-0 max-w-[34vw] text-right sm:max-w-none">
            <p className="truncate text-sm font-medium">{session.user.name}</p>
            <p className="hidden text-xs text-muted-foreground sm:block">Kasir aktif</p>
          </div>
          <Button size="sm" variant="outline" className="gap-2" onClick={() => setScreenLocked(true)}>
            <LockKeyhole className="size-4" /><span className="hidden sm:inline">Kunci layar</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button aria-label="Menu kasir" size="icon" variant="ghost"><ShoppingBag /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setAccountSettingsOpen(true)}>
              <UserRound className="mr-2 size-4" />
              Pengaturan akun
            </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { setEndingCash(""); setCloseShiftOpen(true); }}>Tutup shift</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={signOut}><LogOut className="mr-2 size-4" />Keluar</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] p-3 sm:p-4 md:p-6 lg:p-8">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold sm:text-2xl">Kasir</h1>
            <p className="text-sm text-muted-foreground">Pilih menu dan buat pesanan pelanggan.</p>
          </div>
          {posView === "MENU" && (
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Cari menu..." value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          <section className="min-w-0 md:col-span-7 lg:col-span-8">
            <div className="mb-4 flex flex-wrap gap-2">
              <Button
                className="gap-2"
                onClick={() => setPosView("MENU")}
                variant={posView === "MENU" ? "default" : "outline"}
              >
                <Coffee className="size-4" />
                Menu
              </Button>
              <Button
                className="gap-2"
                onClick={() => setPosView("HISTORY")}
                variant={posView === "HISTORY" ? "default" : "outline"}
              >
                <History className="size-4" />
                Riwayat Transaksi
              </Button>
            </div>
            {posView === "MENU" ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-semibold">Menu tersedia</h2>
                  <Badge variant="secondary">{filteredProducts.length} menu</Badge>
                </div>
                <div className="mb-4 max-w-sm space-y-1">
                  <Label
                    className="text-xs text-muted-foreground"
                    htmlFor="menu-category-filter"
                  >
                    Kategori
                  </Label>
                  <Select
                    value={selectedCategoryId}
                    onValueChange={setSelectedCategoryId}
                  >
                    <SelectTrigger
                      className="w-full bg-card"
                      id="menu-category-filter"
                    >
                      <SelectValue placeholder="Semua kategori" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Semua kategori</SelectItem>
                      {categories.map((category) => (
                        <SelectItem key={category.id} value={category.id}>
                          {category.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                  {filteredProducts.map((product) => {
                    const inventory = product.outletProducts.find((item) => item.outletId === outlet.id);
                    const available = Boolean(inventory && inventory.stock > 0 && inventory.isAvailable);
                    return (
                      <button
                        className="group min-w-0 overflow-hidden rounded-2xl border bg-card text-left transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 disabled:hover:shadow-none"
                        disabled={!available || !shift}
                        key={product.id}
                        onClick={() => chooseProduct(product)}
                        type="button"
                      >
                        <div className="relative aspect-[4/3] overflow-hidden bg-secondary/60">
                          {product.imageUrl ? (
                            <Image className="object-cover transition group-hover:scale-105" fill sizes="(max-width: 640px) 50vw, 25vw" src={product.imageUrl} alt={product.name} unoptimized />
                          ) : (
                            <div className="grid size-full place-items-center"><Coffee className="size-10 text-primary/50" /></div>
                          )}
                          {!available && <span className="absolute inset-0 grid place-items-center bg-black/50 text-sm font-bold tracking-widest text-white">HABIS</span>}
                        </div>
                        <div className="space-y-1 p-3">
                          <p className="line-clamp-2 min-h-10 text-sm font-medium">{product.name}</p>
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="font-semibold tabular-nums text-primary">{formatRupiah(product.basePrice)}</span>
                            <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{inventory?.stock ?? 0} stok</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {filteredProducts.length === 0 && (
                    <div className="col-span-full rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                      Menu tidak ditemukan.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <section className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-semibold">Riwayat Transaksi</h2>
                    <p className="text-sm text-muted-foreground">
                      {formatDateRange(historyStartDate, historyEndDate)} · hanya transaksi kasir ini.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                    <div className="space-y-1">
                      <Label
                        className="text-xs text-muted-foreground"
                        htmlFor="history-period-filter"
                      >
                        Periode
                      </Label>
                      <Select
                        value={historyPeriod}
                        onValueChange={(value) =>
                          setHistoryPeriod(value as HistoryPeriod)
                        }
                      >
                        <SelectTrigger
                          className="w-full bg-card"
                          id="history-period-filter"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="TODAY">Hari Ini</SelectItem>
                          <SelectItem value="WEEK">Mingguan</SelectItem>
                          <SelectItem value="MONTH">Bulanan</SelectItem>
                          <SelectItem value="CUSTOM">Custom Tanggal</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label
                        className="text-xs text-muted-foreground"
                        htmlFor="history-status-filter"
                      >
                        Status
                      </Label>
                      <Select
                        value={historyFilter}
                        onValueChange={(value) =>
                          setHistoryFilter(value as HistoryStatus)
                        }
                      >
                        <SelectTrigger
                          className="w-full bg-card"
                          id="history-status-filter"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">Semua</SelectItem>
                          <SelectItem value="PAID">Lunas / PAID</SelectItem>
                          <SelectItem value="PENDING">
                            Belum Bayar / PENDING
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      aria-label="Muat ulang riwayat transaksi"
                      className="justify-self-end sm:justify-self-auto"
                      disabled={isHistoryLoading}
                      onClick={async () => {
                        if (!outlet) return;
                        setHistoryLoading(true);
                        try {
                          const history = await loadTransactions(outlet.id, historyFilter, historyStartDate, historyEndDate);
                          setTransactions(history.transactions);
                          setLoadedHistoryQueryKey(historyQueryKey);
                        } catch (error) {
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : "Riwayat transaksi gagal dimuat.",
                          );
                        } finally {
                          setHistoryLoading(false);
                        }
                      }}
                      size="icon"
                      variant="outline"
                    >
                      <RefreshCw className="size-4" />
                    </Button>
                  </div>
                </div>
                {historyPeriod === "CUSTOM" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="history-start-date">Dari tanggal</Label>
                      <Input
                        id="history-start-date"
                        type="date"
                        max={customHistoryEndDate}
                        value={customHistoryStartDate}
                        onChange={(event) => setCustomHistoryStartDate(event.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="history-end-date">Sampai tanggal</Label>
                      <Input
                        id="history-end-date"
                        type="date"
                        min={customHistoryStartDate}
                        max={todayKey}
                        value={customHistoryEndDate}
                        onChange={(event) => setCustomHistoryEndDate(event.target.value)}
                      />
                    </div>
                  </div>
                )}
                {isHistoryLoading ? (
                  <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Memuat riwayat transaksi...
                  </div>
                ) : visibleTransactions.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Belum ada transaksi pada filter ini.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleTransactions.map((transaction) => (
                      <div
                        className="min-w-0 rounded-xl border bg-card p-3 sm:p-4"
                        key={transaction.id}
                      >
                        <button
                          className="min-h-11 w-full text-left"
                          onClick={() => setReceipt(transaction)}
                          type="button"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block truncate font-semibold">
                                #{String(transaction.orderNumber).padStart(3, "0")} · {transaction.customerName}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {formatDateTime(transaction.createdAt)} · {transaction.cashierName ?? session.user.name}
                              </span>
                            </span>
                            <Badge
                              variant={
                                transaction.paymentStatus === "PAID"
                                  ? "secondary"
                                  : transaction.paymentStatus === "PENDING"
                                    ? "outline"
                                    : "destructive"
                              }
                            >
                              {transaction.paymentStatus}
                            </Badge>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-muted-foreground">
                              {transaction.items.length} jenis menu · {transaction.paymentMethod.replaceAll("_", " ")}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {formatRupiah(transaction.totalAmount)}
                            </span>
                          </div>
                        </button>
                        {transaction.paymentStatus === "PENDING" &&
                          transaction.shiftId === shift?.id && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {transaction.paymentMethod === "QRIS_MIDTRANS" &&
                            transaction.qrisUrl ? (
                              <Button
                                className="flex-1"
                                onClick={() =>
                                  setQrisTransaction(transaction)
                                }
                                size="sm"
                                variant="outline"
                              >
                                <QrCode className="size-4" />
                                Lihat QRIS
                              </Button>
                            ) : (
                              <Button
                                className="flex-1"
                                onClick={() => beginSettlement(transaction)}
                                size="sm"
                              >
                                <Check className="size-4" />
                                Lunasi
                              </Button>
                            )}
                          </div>
                        )}
                        {transaction.paymentStatus === "PAID" &&
                          transaction.shiftId === shift?.id && (
                          <div className="mt-3 flex justify-end">
                            <Button
                              onClick={() => beginVoid(transaction)}
                              size="sm"
                              variant="destructive"
                            >
                              <XCircle className="size-4" />
                              Void
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </section>

          <aside className="hidden min-w-0 md:col-span-5 md:block lg:col-span-4">
            <CartPanel
              items={items}
              subtotal={subtotal}
              discountPercent={discountPercent}
              discountAmount={discountAmount}
              taxAmount={taxAmount}
              total={total}
              approvedByName={pinApproval?.approvedByName}
              onDecrease={decreaseCartItem}
              onRemove={removeCartItem}
              onDiscount={beginDiscount}
              onCheckout={startCheckout}
            />
          </aside>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        <Sheet open={cartOpen} onOpenChange={setCartOpen}>
          <SheetTrigger asChild>
            <Button className="h-12 w-full justify-between px-4">
              <span className="flex items-center gap-2"><ShoppingBag className="size-4" />Keranjang · {cartCount} item</span>
              <span>{formatRupiah(total)}</span>
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto rounded-t-2xl">
            <SheetHeader>
              <SheetTitle>Keranjang pesanan</SheetTitle>
              <SheetDescription>{outlet.name} · {session.user.name}</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-6">
              <CartPanel
                compact
                items={items}
                subtotal={subtotal}
                discountPercent={discountPercent}
                discountAmount={discountAmount}
                taxAmount={taxAmount}
                total={total}
                approvedByName={pinApproval?.approvedByName}
                onDecrease={decreaseCartItem}
                onRemove={removeCartItem}
                onDiscount={beginDiscount}
                onCheckout={startCheckout}
              />
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <Dialog open={shiftDialogOpen} onOpenChange={() => undefined}>
        <DialogContent showCloseButton={false} onEscapeKeyDown={(event) => event.preventDefault()} onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Wallet className="size-5 text-primary" />Buka shift</DialogTitle>
            <DialogDescription>Masukkan kas awal untuk mulai melayani transaksi di {outlet.name}.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={openShift}>
            <div className="space-y-2">
              <Label htmlFor="starting-cash">Kas awal</Label>
              <Input id="starting-cash" type="number" min="0" step="0.01" value={startingCash} onChange={(event) => setStartingCash(event.target.value)} required />
            </div>
            <Button className="w-full" type="submit">Mulai shift</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={screenLocked} onOpenChange={(open) => {
        if (open) setScreenLocked(true);
      }}>
        <DialogContent showCloseButton={false} onEscapeKeyDown={(event) => event.preventDefault()} onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><LockKeyhole className="size-5 text-primary" />Layar terkunci</DialogTitle>
            <DialogDescription>Masukkan PIN 4 digit kasir untuk melanjutkan.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={verifyUnlock}>
            <Input autoFocus inputMode="numeric" maxLength={4} pattern="\d{4}" type="password" value={unlockPin} onChange={(event) => setUnlockPin(event.target.value.replace(/\D/g, ""))} />
            <Button className="w-full" disabled={unlocking || unlockPin.length !== 4} type="submit"><UnlockKeyhole className="size-4" />Buka kunci</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={accountSettingsOpen} onOpenChange={setAccountSettingsOpen}>
        <DialogContent className="max-h-[90dvh] w-[95vw] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pengaturan akun</DialogTitle>
            <DialogDescription>
              Ubah password dan PIN kasir. Nama serta cabang hanya dapat diubah
              oleh Owner.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-muted/50 p-3 text-sm">
            <p><strong>{session.user.name}</strong></p>
            <p className="text-muted-foreground">{outlet.name} · CASHIER</p>
          </div>
          <form className="space-y-4" onSubmit={updateAccountSettings}>
            <div className="space-y-2">
              <Label htmlFor="account-current-password">Password saat ini</Label>
              <Input
                id="account-current-password"
                autoComplete="current-password"
                type="password"
                required={Boolean(newPassword)}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-new-password">Password baru</Label>
              <Input
                id="account-new-password"
                autoComplete="new-password"
                minLength={8}
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="Kosongkan jika tidak ingin mengganti"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="account-new-pin">PIN baru (4 digit)</Label>
              <Input
                id="account-new-pin"
                inputMode="numeric"
                maxLength={4}
                pattern="\d{4}"
                type="password"
                value={newSecurityPin}
                onChange={(event) =>
                  setNewSecurityPin(event.target.value.replace(/\D/g, ""))
                }
                placeholder="Kosongkan jika tidak ingin mengganti"
              />
            </div>
            <Button className="w-full" disabled={accountSettingsLoading} type="submit">
              {accountSettingsLoading ? "Menyimpan..." : "Simpan pengaturan akun"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={modifierDialogOpen} onOpenChange={setModifierDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{selectedProduct?.name}</DialogTitle>
            <DialogDescription>Pilih modifier dan tambahkan catatan untuk barista.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {selectedProduct?.modifierType === "DRINK" && (
              <>
                <ChoiceGroup label="Suhu / es" value={temperature} options={["Hot", "Normal Ice", "Less Ice", "No Ice"]} onChange={setTemperature} />
                <ChoiceGroup label="Gula" value={sugar} options={["Normal Sugar", "Less Sugar", "No Sugar"]} onChange={setSugar} />
              </>
            )}
            {selectedProduct?.modifierType === "FOOD" && (
              <ChoiceGroup label="Level pedas" value={spice} options={["Not Spicy", "Normal", "Spicy", "Extra Spicy"]} onChange={setSpice} />
            )}
            <div className="space-y-2">
              <Label htmlFor="barista-notes">Catatan barista (opsional)</Label>
              <Input id="barista-notes" maxLength={500} placeholder="Contoh: saus dipisah" value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            <Button className="w-full" onClick={addSelectedProduct}><Plus className="size-4" />Tambah · {formatRupiah(selectedProduct?.basePrice)}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={supervisorDialogOpen} onOpenChange={(open) => {
        setSupervisorDialogOpen(open);
        if (!open) {
          setApprovalAction(null);
          setApprovalPin("");
          setVoidTarget(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" />{approvalAction === "void" ? "Persetujuan Void" : "Persetujuan supervisor"}</DialogTitle>
            <DialogDescription>
              {approvalAction === "void"
                ? `Void pesanan #${String(voidTarget?.orderNumber ?? 0).padStart(3, "0")} memerlukan PIN 6 digit Manager atau Owner.`
                : "Masukkan persentase diskon dan PIN 6 digit Manager atau Owner."}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={approveAction}>
            {approvalAction === "discount" && (
              <div className="space-y-2">
                <Label htmlFor="discount-percent">Diskon (%)</Label>
                <Input id="discount-percent" autoFocus type="number" min="0.01" max="100" step="0.01" value={discountDraft} onChange={(event) => setDiscountDraft(event.target.value)} required />
                <p className="text-sm text-muted-foreground">
                  Potongan: {formatRupiah(
                    Math.round(subtotal * (Number(discountDraft) || 0)) / 100,
                  )}
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="supervisor-pin">PIN supervisor</Label>
              <Input id="supervisor-pin" inputMode="numeric" maxLength={6} pattern="\d{6}" type="password" value={approvalPin} onChange={(event) => setApprovalPin(event.target.value.replace(/\D/g, ""))} required />
            </div>
            <Button className="w-full" disabled={approvalLoading || approvalPin.length !== 6} type="submit">
              {approvalLoading
                ? "Memverifikasi..."
                : approvalAction === "void"
                  ? "Setujui Void"
                  : "Setujui"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Checkout</DialogTitle>
            <DialogDescription>Pesanan akan masuk ke antrean harian cabang.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={checkout}>
            <div className="space-y-2">
              <Label>Tipe pesanan</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={orderType === "DINE_IN" ? "default" : "outline"}
                  onClick={() => setOrderType("DINE_IN")}
                >
                  Dine-In
                </Button>
                <Button
                  type="button"
                  variant={orderType === "TAKEAWAY" ? "default" : "outline"}
                  onClick={() => setOrderType("TAKEAWAY")}
                >
                  Takeaway
                </Button>
              </div>
            </div>
            {orderType === "DINE_IN" ? (
              <div className="space-y-2">
                <Label htmlFor="table-number">Nomor meja</Label>
                <Select value={selectedTable} onValueChange={setSelectedTable}>
                  <SelectTrigger id="table-number" className="w-full">
                    <SelectValue placeholder="Pilih meja" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 15 }, (_, index) =>
                      String(index + 1).padStart(2, "0"),
                    ).map((table) => (
                      <SelectItem key={table} value={table}>
                        Meja {table}
                      </SelectItem>
                    ))}
                    <SelectItem value="MANUAL">Nomor meja manual</SelectItem>
                  </SelectContent>
                </Select>
                {selectedTable === "MANUAL" && (
                  <Input
                    id="manual-table"
                    maxLength={20}
                    required
                    value={manualTable}
                    onChange={(event) => setManualTable(event.target.value)}
                    placeholder="Contoh: 16 atau VIP"
                  />
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="takeaway-name">Nama pelanggan</Label>
                <Input
                  id="takeaway-name"
                  maxLength={108}
                  required
                  value={takeawayName}
                  onChange={(event) => setTakeawayName(event.target.value)}
                  placeholder="Nama untuk pesanan takeaway"
                />
              </div>
            )}
            <p className="rounded-lg bg-secondary/60 px-3 py-2 text-sm">
              Nomor antrean: <strong>{customerName.trim()}</strong>
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm">
              <input
                className="size-5 accent-primary"
                type="checkbox"
                checked={payLater}
                onChange={(event) => {
                  setPayLater(event.target.checked);
                  setPaymentConfirmed(false);
                }}
              />
              Simpan sebagai pesanan belum bayar (Pay-Later)
            </label>
            {payLater ? (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                Pesanan mendapat nomor antrean dan masuk Riwayat Shift Ini tanpa
                mengurangi stok. Lunasi setelah pembayaran diterima.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="payment-method">Metode pembayaran</Label>
                  <Select value={paymentMethod} onValueChange={(value) => {
                    setPaymentMethod(value);
                    setPaymentConfirmed(false);
                  }}>
                    <SelectTrigger id="payment-method" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {paymentOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
            {!payLater && paymentMethod === "CASH" && (
              <div className="space-y-2">
                <Label htmlFor="cash-received">Uang diterima</Label>
                <Input
                  id="cash-received"
                  type="number"
                  min={total}
                  step="1"
                  required
                  value={cashReceived}
                  onChange={(event) => setCashReceived(event.target.value)}
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["Uang Pas", total.toFixed(2)],
                    ["Rp 20.000", "20000"],
                    ["Rp 50.000", "50000"],
                    ["Rp 100.000", "100000"],
                  ].map(([label, amount]) => (
                    <Button
                      className="text-xs"
                      key={label}
                      type="button"
                      variant="outline"
                      onClick={() => setCashReceived(amount)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  Kembalian:{" "}
                  <span className="font-semibold tabular-nums text-foreground">
                    {formatRupiah(
                      Math.max(0, Number(cashReceived || 0) - total),
                    )}
                  </span>
                </p>
              </div>
            )}
            {!payLater &&
              (paymentMethod === "QRIS_MANUAL" || paymentMethod === "TRANSFER") && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm">
                <input className="mt-1 accent-primary" type="checkbox" checked={paymentConfirmed} onChange={(event) => setPaymentConfirmed(event.target.checked)} />
                Saya sudah menerima pembayaran dari pelanggan.
              </label>
            )}
            <div className="space-y-2 rounded-xl bg-secondary/60 p-4 text-sm">
              <AmountRow label="Subtotal" value={formatRupiah(subtotal)} />
              <AmountRow label={`Diskon${discountPercent > 0 ? ` (${discountPercent}%)` : ""}`} value={`− ${formatRupiah(discountAmount)}`} />
              <AmountRow label={`Pajak (${Number(outlet.taxRate)}%)`} value={formatRupiah(taxAmount)} />
              <div className="mt-2 border-t pt-2"><AmountRow strong label="Total" value={formatRupiah(total)} /></div>
              {pinApproval && <p className="pt-1 text-xs text-muted-foreground">Disetujui: {pinApproval.approvedByName}</p>}
            </div>
            <Button
              className="w-full"
              disabled={
                checkoutLoading ||
                items.length === 0 ||
                !customerLabelValid ||
                !cashReady ||
                (!payLater &&
                  (paymentMethod === "QRIS_MANUAL" ||
                    paymentMethod === "TRANSFER") &&
                  !paymentConfirmed)
              }
              type="submit"
            >
              {checkoutLoading
                ? "Memproses transaksi..."
                : payLater
                  ? `Simpan pesanan · ${formatRupiah(total)}`
                  : `Bayar ${formatRupiah(total)}`}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(settlementTarget)}
        onOpenChange={(open) => {
          if (!open) setSettlementTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lunasi pesanan</DialogTitle>
            <DialogDescription>
              #{String(settlementTarget?.orderNumber ?? 0).padStart(3, "0")} ·{" "}
              {settlementTarget?.customerName} ·{" "}
              {formatRupiah(settlementTarget?.totalAmount)}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={settleTransaction}>
            <div className="space-y-2">
              <Label htmlFor="settlement-method">Metode pembayaran</Label>
              <Select
                value={settlementMethod}
                onValueChange={(value) => {
                  setSettlementMethod(value);
                  setSettlementConfirmed(false);
                }}
              >
                <SelectTrigger id="settlement-method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paymentOptions
                    .filter(
                      ({ value }) =>
                        (settlementTarget?.isPayLater &&
                          settlementTarget.paymentMethod !==
                            "QRIS_MIDTRANS") ||
                        value === "QRIS_MIDTRANS",
                    )
                    .map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {settlementMethod === "CASH" && (
              <div className="space-y-2">
                <Label htmlFor="settlement-cash">Uang diterima</Label>
                <Input
                  id="settlement-cash"
                  type="number"
                  min={Number(settlementTarget?.totalAmount ?? 0)}
                  step="1"
                  required
                  value={settlementCashReceived}
                  onChange={(event) =>
                    setSettlementCashReceived(event.target.value)
                  }
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    ["Uang Pas", Number(settlementTarget?.totalAmount ?? 0).toFixed(2)],
                    ["Rp 20.000", "20000"],
                    ["Rp 50.000", "50000"],
                    ["Rp 100.000", "100000"],
                  ].map(([label, amount]) => (
                    <Button
                      className="text-xs"
                      key={label}
                      type="button"
                      variant="outline"
                      onClick={() => setSettlementCashReceived(amount)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  Kembalian:{" "}
                  {formatRupiah(
                    Math.max(
                      0,
                      Number(settlementCashReceived || 0) -
                        Number(settlementTarget?.totalAmount ?? 0),
                    ),
                  )}
                </p>
              </div>
            )}
            {(settlementMethod === "QRIS_MANUAL" ||
              settlementMethod === "TRANSFER") && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm">
                <input
                  className="size-5 accent-primary"
                  type="checkbox"
                  checked={settlementConfirmed}
                  onChange={(event) =>
                    setSettlementConfirmed(event.target.checked)
                  }
                />
                Saya sudah menerima pembayaran.
              </label>
            )}
            {settlementMethod === "QRIS_MIDTRANS" && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                QRIS akan dibuat dengan nilai tagihan yang terkunci. Stok baru
                dikurangi setelah Midtrans mengonfirmasi settlement.
              </p>
            )}
            <Button
              className="w-full"
              disabled={
                settlementLoading ||
                (settlementMethod === "CASH" &&
                  Number(settlementCashReceived) <
                    Number(settlementTarget?.totalAmount ?? 0)) ||
                ((settlementMethod === "QRIS_MANUAL" ||
                  settlementMethod === "TRANSFER") &&
                  !settlementConfirmed)
              }
              type="submit"
            >
              {settlementLoading
                ? "Memproses pelunasan..."
                : settlementMethod === "QRIS_MIDTRANS"
                  ? "Buat QRIS"
                  : "Konfirmasi pelunasan"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(qrisTransaction)} onOpenChange={(open) => {
        if (!open) setQrisTransaction(null);
      }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-center">Pindai QRIS</DialogTitle>
            <DialogDescription className="text-center">
              Pesanan #{String(qrisTransaction?.orderNumber ?? 0).padStart(3, "0")} · {qrisTransaction?.customerName}
            </DialogDescription>
          </DialogHeader>
          {qrisTransaction?.qrisUrl && (
            <div className="space-y-3 text-center">
              <span className="relative mx-auto block aspect-square w-56 overflow-hidden rounded-xl border bg-white p-2">
                <Image className="object-contain p-2" fill sizes="224px" src={qrisTransaction.qrisUrl} alt="QR pembayaran Midtrans" unoptimized />
              </span>
              <p className="text-xl font-semibold">{formatRupiah(qrisTransaction.totalAmount)}</p>
              <Badge variant="secondary">Menunggu pembayaran</Badge>
            </div>
          )}
          <Button className="w-full" variant="outline" onClick={() => setQrisTransaction(null)}>Tutup</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(receipt)} onOpenChange={(open) => {
        if (!open) setReceipt(null);
      }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ReceiptText className="size-5 text-primary" />Struk Digital</DialogTitle>
            <DialogDescription>
              {receipt?.paymentStatus === "PENDING"
                ? "Pesanan tercatat dan menunggu pembayaran."
                : receipt?.paymentStatus === "VOIDED"
                  ? `Transaksi di-void oleh ${receipt.approvedByName ?? "supervisor"}.`
                  : "Pesanan telah dibayar dan stok diperbarui."}
            </DialogDescription>
          </DialogHeader>
          {receipt && (
            <>
              <Receipt transaction={receipt} outlet={outlet} settings={settings} />
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => window.print()}><ReceiptText className="size-4" />Cetak Struk Fisik (Thermal 58mm)</Button>
                <Button className="flex-1" variant="outline" onClick={() => setReceipt(null)}>Pesanan baru</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {receipt && (
        <div className="thermal-print-root" aria-hidden="true">
          <Receipt
            transaction={receipt}
            outlet={outlet}
            settings={settings}
            printable
          />
        </div>
      )}

      <Dialog open={closeShiftOpen} onOpenChange={setCloseShiftOpen}>
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>Tutup shift</DialogTitle><DialogDescription>Masukkan uang kas aktual untuk menghitung selisih kas sistem.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={closeShift}>
            <div className="grid gap-3 rounded-xl border bg-muted/40 p-3 sm:grid-cols-2 sm:p-4">
              <ShiftCashSummary label="Modal Awal" value={shift?.openingCash ?? 0} />
              <ShiftCashSummary label="Total Penjualan Tunai (CASH)" value={shift?.cashSales ?? 0} />
              <ShiftCashSummary label="Total Penjualan Online (QRIS & TRANSFER)" value={shift?.onlineSales ?? 0} />
              <ShiftCashSummary label="Estimasi Uang Tunai di Laci" value={shift?.expectedCash ?? Number(shift?.openingCash ?? 0) + Number(shift?.cashSales ?? 0)} emphasis />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ending-cash">Uang fisik aktual di laci</Label>
              <Input id="ending-cash" type="number" min="0" step="0.01" required value={endingCash} onChange={(event) => setEndingCash(event.target.value)} />
            </div>
            <Button
              className="w-full"
              type="button"
              variant="outline"
              onClick={() =>
                setEndingCash(
                  Number(
                    shift?.expectedCash ??
                      Number(shift?.openingCash ?? 0) +
                        Number(shift?.cashSales ?? 0),
                  ).toFixed(2),
                )
              }
            >
              Sesuai Sistem
            </Button>
            <Button className="w-full" disabled={closeShiftLoading} type="submit">{closeShiftLoading ? "Menutup..." : "Tutup shift"}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function ShiftCashSummary({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string | number;
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`break-words font-semibold tabular-nums ${emphasis ? "text-primary" : ""}`}>
        {formatRupiah(value)}
      </p>
    </div>
  );
}

function CartPanel({
  items,
  subtotal,
  discountPercent,
  discountAmount,
  taxAmount,
  total,
  approvedByName,
  onDecrease,
  onRemove,
  onDiscount,
  onCheckout,
  compact = false,
}: {
  items: CartItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  approvedByName?: string;
  onDecrease: (item: CartItem) => void;
  onRemove: (item: CartItem) => void;
  onDiscount: () => void;
  onCheckout: () => void;
  compact?: boolean;
}) {
  return (
    <Card className={compact ? "border-0 shadow-none" : "sticky top-20"}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center justify-between text-base">
          Keranjang
          <Badge variant="secondary">{items.reduce((sum, item) => sum + item.quantity, 0)} item</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-h-[min(42dvh,28rem)] space-y-3 overflow-y-auto pr-1">
          {items.map((item) => (
            <div className="flex gap-3 border-b pb-3 last:border-0" key={item.key}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.quantity}× {item.name}</p>
                {Object.values(item.modifiers).map((value) => <p className="truncate text-xs text-muted-foreground" key={value}>{value}</p>)}
                {item.notes && <p className="truncate text-xs italic text-muted-foreground">Catatan: {item.notes}</p>}
                <p className="mt-1 text-sm font-semibold">{formatRupiah(item.unitPrice * item.quantity)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button aria-label={`Kurangi satu ${item.name}`} size="icon" type="button" variant="outline" onClick={() => onDecrease(item)}>
                  <Minus className="size-4" />
                </Button>
                <Button aria-label={`Hapus ${item.name}`} className="text-destructive" size="icon" type="button" variant="ghost" onClick={() => onRemove(item)}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
          {items.length === 0 && (
            <div className="grid min-h-32 place-items-center rounded-xl border border-dashed text-center text-sm text-muted-foreground">
              Belum ada menu.<br />Pilih menu untuk mulai.
            </div>
          )}
        </div>
        {items.length > 0 && (
          <>
            <Button className="w-full" variant="outline" onClick={onDiscount}><Sparkles className="size-4" />Diskon supervisor</Button>
            {approvedByName && <p className="text-xs text-muted-foreground">Persetujuan: {approvedByName}</p>}
            <div className="space-y-2 border-t pt-3 text-sm">
              <AmountRow label="Subtotal" value={formatRupiah(subtotal)} />
              <AmountRow label={`Diskon${discountPercent > 0 ? ` (${discountPercent}%)` : ""}`} value={`− ${formatRupiah(discountAmount)}`} />
              <AmountRow label="Pajak" value={formatRupiah(taxAmount)} />
              <div className="border-t pt-2"><AmountRow strong label="Total" value={formatRupiah(total)} /></div>
            </div>
            <Button className="h-11 w-full" disabled={items.length === 0} onClick={onCheckout}>
              Lanjut pembayaran <span className="ml-auto">{formatRupiah(total)}</span>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ChoiceGroup({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button
            className="rounded-full"
            key={option}
            size="sm"
            type="button"
            variant={value === option ? "default" : "outline"}
            onClick={() => onChange(option)}
          >
            {value === option && <Check className="size-3" />}
            {option}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function AmountRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${strong ? "text-base font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

function formatDateRange(startDate: string, endDate: string) {
  if (!startDate || !endDate) return "Pilih rentang tanggal";

  const formatter = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  });
  const formatDate = (date: string) =>
    formatter.format(new Date(`${date}T00:00:00+07:00`));

  return startDate === endDate
    ? formatDate(startDate)
    : `${formatDate(startDate)} - ${formatDate(endDate)}`;
}

function Receipt({
  transaction,
  outlet,
  settings,
  printable = false,
}: {
  transaction: Transaction;
  outlet: Outlet;
  settings: Settings;
  printable?: boolean;
}) {
  return (
    <div className={`${printable ? "thermal-receipt" : "digital-receipt"} mx-auto w-full max-w-[58mm] rounded-xl border bg-white p-4 font-mono text-xs text-black`}>
      <div className="text-center">
        <BrandLogo
          className="justify-center"
          logoClassName="h-7"
          name={settings.brandName}
        />
        <p className="mt-1 font-semibold">{outlet.name}</p>
        {outlet.address && <p>{outlet.address}</p>}
        {outlet.phone && <p>{outlet.phone}</p>}
      </div>
      <div className="my-3 border-t border-dashed border-black" />
      <p className="font-bold">#{String(transaction.orderNumber).padStart(3, "0")} - {transaction.customerName}</p>
      <p>Kasir: {transaction.cashierName ?? "—"}</p>
      <p>{new Intl.DateTimeFormat("id-ID", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(transaction.createdAt))}</p>
      <div className="my-3 border-t border-dashed border-black" />
      <div className="space-y-2">
        {transaction.items.map((item, index) => (
          <div key={`${item.productName}-${index}`}>
            <div className="flex justify-between gap-2">
              <span>{item.quantity}× {item.productName}</span>
              <span>{formatRupiah(item.lineTotal)}</span>
            </div>
            {item.modifiers && Object.values(item.modifiers).map((modifier) => <p className="pl-3" key={modifier}>· {modifier}</p>)}
            {item.notes && <p className="pl-3">Catatan: {item.notes}</p>}
          </div>
        ))}
      </div>
      <div className="my-3 border-t border-dashed border-black" />
      <AmountRow label="Subtotal" value={formatRupiah(transaction.subtotalAmount)} />
      <AmountRow label="Diskon" value={`− ${formatRupiah(transaction.discountAmount)}`} />
      <AmountRow label="Pajak" value={formatRupiah(transaction.taxAmount)} />
      {transaction.cashReceived !== null &&
        transaction.cashReceived !== undefined && (
          <AmountRow
            label="Tunai Diterima"
            value={formatRupiah(transaction.cashReceived)}
          />
        )}
      {transaction.changeAmount !== null &&
        transaction.changeAmount !== undefined && (
          <AmountRow
            label="Kembalian"
            value={formatRupiah(transaction.changeAmount)}
          />
        )}
      <div className="my-2 border-t border-dashed border-black" />
      <AmountRow strong label="TOTAL" value={formatRupiah(transaction.totalAmount)} />
      <p className="mt-2 text-center">{transaction.paymentMethod.replaceAll("_", " ")}</p>
      <p className="text-center font-bold">{transaction.paymentStatus}</p>
      <div className="my-3 border-t border-dashed border-black" />
      <p className="whitespace-pre-wrap text-center">{settings.receiptFooter}</p>
    </div>
  );
}

function PosLoading() {
  return (
    <main className="grid min-h-screen place-items-center">
      <div className="flex items-center gap-3 text-muted-foreground"><Coffee className="size-5 animate-pulse text-primary" />Memuat kasir...</div>
    </main>
  );
}
