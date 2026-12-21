import { create } from "zustand";

let nextId = 1;
const MAX_VISIBLE = 3;

const useToastStore = create((set) => ({
  toasts: [],
  push: (message, type = "info") => {
    const id = nextId++;
    // keep the stack short so it never covers the page's own controls
    set((s) => ({ toasts: [...s.toasts, { id, message, type }].slice(-MAX_VISIBLE) }));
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
