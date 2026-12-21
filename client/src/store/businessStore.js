import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

const businessStore = (set) => ({
  business: null,
  role: null,
  setCurrent: (business, role) => set(() => ({ business, role })),
  updateBusiness: (business) => set((s) => ({ business: { ...s.business, ...business } })),
  clearBusiness: () => set(() => ({ business: null, role: null })),
});

const useBusinessStore = create(devtools(persist(businessStore, { name: "wbt-pos-business" })));
export default useBusinessStore;
