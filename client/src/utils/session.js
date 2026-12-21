import { api } from "./api.js";
import useUserStore from "../store/userStore.js";
import useBusinessStore from "../store/businessStore.js";
import useCartStore from "../store/cartStore.js";

export function clearLocalSession() {
  useUserStore.getState().clearUser();
  useBusinessStore.getState().clearBusiness();
  useCartStore.getState().clearCart();
}

export async function signOut() {
  await api("/api/auth/logout", { method: "POST" });
  clearLocalSession();
}

// Switch the token to another business and load it into the store.
export async function enterBusiness(businessId) {
  const res = await api("/api/auth/switch-business", { method: "POST", body: { businessId } });
  if (res.success) {
    useCartStore.getState().clearCart();
    useBusinessStore.getState().setCurrent(res.data.business, res.data.role);
  }
  return res;
}
