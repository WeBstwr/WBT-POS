import { create } from "zustand";

let nextId = 1;

const useToastStore = create((set) => ({
  toasts: [],
  push: (message, type = "info") => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, message, type }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  success: (m) => useToastStore.getState().push(m, "success"),
  error: (m) => useToastStore.getState().push(m, "error"),
  info: (m) => useToastStore.getState().push(m, "info"),
};

export default useToastStore;
