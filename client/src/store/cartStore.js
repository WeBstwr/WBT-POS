import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

const cartStore = (set) => ({
  items: [],
  discount: 0,
  customerName: "",

  addItem: (product) =>
    set((s) => {
      const existing = s.items.find((i) => i.productId === product.id);
      if (existing) {
        return {
          items: s.items.map((i) =>
            i.productId === product.id ? { ...i, qty: i.qty + 1 } : i,
          ),
        };
      }
      return {
        items: [
          ...s.items,
          {
            productId: product.id,
            name: product.name,
            price: Number(product.price),
            unit: product.unit,
            stockQty: product.stockQty,
            trackStock: product.trackStock,
            qty: 1,
          },
        ],
      };
    }),
  setQty: (productId, qty) =>
    set((s) => ({
      items:
        qty <= 0
          ? s.items.filter((i) => i.productId !== productId)
          : s.items.map((i) => (i.productId === productId ? { ...i, qty } : i)),
    })),
  removeItem: (productId) =>
    set((s) => ({ items: s.items.filter((i) => i.productId !== productId) })),
  setDiscount: (discount) => set(() => ({ discount })),
  setCustomerName: (customerName) => set(() => ({ customerName })),
  clearCart: () => set(() => ({ items: [], discount: 0, customerName: "" })),
});

const useCartStore = create(devtools(persist(cartStore, { name: "wbt-pos-cart" })));
export default useCartStore;
