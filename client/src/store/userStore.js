import { create } from "zustand";
import { devtools, persist } from "zustand/middleware";

const userStore = (set) => ({
  user: null,
  setUser: (user) => set(() => ({ user })),
  clearUser: () => set(() => ({ user: null })),
});

const useUserStore = create(devtools(persist(userStore, { name: "wbt-pos-user" })));
export default useUserStore;
