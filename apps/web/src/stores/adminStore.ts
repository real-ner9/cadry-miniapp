import { create } from "zustand";
import { useAuthStore } from "@/stores/authStore";

/** How an admin is looking at the app: with the admin tools, or exactly as an ordinary account would */
export type ViewAs = "admin" | "user";

const KEY = "cadry:viewAs";
const stored = (): ViewAs => {
  try {
    return localStorage.getItem(KEY) === "user" ? "user" : "admin";
  } catch {
    return "admin";
  }
};

export const useAdminStore = create<{ viewAs: ViewAs; setViewAs: (viewAs: ViewAs) => void }>((set) => ({
  viewAs: stored(),
  setViewAs: (viewAs) => {
    try {
      localStorage.setItem(KEY, viewAs);
    } catch {
      // Private mode: the choice lasts until the app is closed
    }
    set({ viewAs });
  },
}));

/**
 * `isAdmin`: the account runs the service (the API says so, ADMIN_TELEGRAM_IDS).
 * `active`: and is looking at the app as an admin right now. Everything an
 * admin gets (the tools in the profile, the admin price of plans) hangs on
 * `active`, so "as a user" really is what a user sees. The block in the profile itself hangs on
 * `isAdmin`: it holds the switch, so it has to stay whichever way the app is looked at.
 */
export function useAdmin() {
  const isAdmin = useAuthStore((s) => !!s.user?.isAdmin);
  const viewAs = useAdminStore((s) => s.viewAs);
  const setViewAs = useAdminStore((s) => s.setViewAs);
  return { isAdmin, active: isAdmin && viewAs === "admin", viewAs, setViewAs };
}
