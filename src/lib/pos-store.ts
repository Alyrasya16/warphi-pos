"use client";

import { create } from "zustand";

export type CartItem = {
  key: string;
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  stock: number;
  imageUrl: string | null;
  modifiers: Record<string, string>;
  notes: string;
};

type CartState = {
  items: CartItem[];
  screenLocked: boolean;
  addItem: (item: Omit<CartItem, "key" | "quantity">) => boolean;
  decrementItem: (key: string) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
  setScreenLocked: (locked: boolean) => void;
};

export const usePosStore = create<CartState>((set, get) => ({
  items: [],
  screenLocked: false,
  addItem: (item) => {
    const key = JSON.stringify([
      item.productId,
      Object.entries(item.modifiers).sort(([a], [b]) => a.localeCompare(b)),
      item.notes.trim(),
    ]);
    const existing = get().items.find((cartItem) => cartItem.key === key);

    if (existing && existing.quantity >= item.stock) {
      return false;
    }

    set((state) => ({
      items: existing
        ? state.items.map((cartItem) =>
            cartItem.key === key
              ? { ...cartItem, quantity: cartItem.quantity + 1 }
              : cartItem,
          )
        : [...state.items, { ...item, key, quantity: 1 }],
    }));
    return true;
  },
  decrementItem: (key) =>
    set((state) => ({
      items: state.items.flatMap((item) => {
        if (item.key !== key) return [item];
        if (item.quantity <= 1) return [];
        return [{ ...item, quantity: item.quantity - 1 }];
      }),
    })),
  removeItem: (key) =>
    set((state) => ({
      items: state.items.filter((item) => item.key !== key),
    })),
  clearCart: () => set({ items: [] }),
  setScreenLocked: (screenLocked) => set({ screenLocked }),
}));
