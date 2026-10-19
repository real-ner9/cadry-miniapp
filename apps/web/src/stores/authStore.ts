import { create } from "zustand";
import type { AuthResponse, User } from "@cadry/types";

type AuthStatus = "idle" | "loading" | "authed" | "error";

interface AuthState {
  user: User | null;
  token: string | null;
  status: AuthStatus;
  error: string | null;
  /** Exchange Telegram initData for a session. */
  authenticate: (initDataRaw: string) => Promise<User | null>;
  /** Re-run the last authenticate() — used when the API answers 401. */
  reauth: () => Promise<User | null>;
  /** Re-fetch /auth/me (onboarding polls this for the video note). */
  refresh: () => Promise<User | null>;
  updateUser: (user: User) => void;
  logout: () => void;
}

// The token lives in memory only: every launch re-authenticates through
// initData, so there is nothing to persist and nothing to leak.
let lastInitData: string | null = null;

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  token: null,
  status: "idle",
  error: null,

  authenticate: async (initDataRaw) => {
    lastInitData = initDataRaw;
    set({ status: "loading", error: null });
    try {
      const res = await fetch("/api/auth/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData: initDataRaw }),
      });
      const json = (await res.json()) as { success: boolean; data?: AuthResponse; error?: string };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || `Auth failed (${res.status})`);
      }
      set({ token: json.data.token, user: json.data.user, status: "authed" });
      return json.data.user;
    } catch (err) {
      set({ status: "error", error: err instanceof Error ? err.message : "Auth failed", token: null, user: null });
      return null;
    }
  },

  reauth: () => (lastInitData ? get().authenticate(lastInitData) : Promise.resolve(null)),

  refresh: async () => {
    const { token } = get();
    if (!token) return null;
    const res = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) return get().reauth();
    const json = (await res.json()) as { success: boolean; data?: User };
    if (json.success && json.data) {
      set({ user: json.data });
      return json.data;
    }
    return null;
  },

  updateUser: (user) => set({ user }),

  logout: () => set({ user: null, token: null, status: "idle" }),
}));
