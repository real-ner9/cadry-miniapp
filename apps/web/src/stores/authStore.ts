import { create } from "zustand";
import type { AuthResponse, User } from "@cadry/types";

type AuthStatus = "idle" | "loading" | "authed" | "error" | "guest";

/**
 * "telegram": the mini app, signed in from initData on every launch.
 * "web": the browser workspace (/hr), signed in through the bot; the session is kept in localStorage.
 */
export type AuthMode = "telegram" | "web";

const WEB_TOKEN_KEY = "cadry:web-token";

function storeWebToken(token: string | null) {
  try {
    if (token) localStorage.setItem(WEB_TOKEN_KEY, token);
    else localStorage.removeItem(WEB_TOKEN_KEY);
  } catch {
    /* private mode: the session lasts until the tab closes */
  }
}

function readWebToken(): string | null {
  try {
    return localStorage.getItem(WEB_TOKEN_KEY);
  } catch {
    return null;
  }
}

interface AuthState {
  mode: AuthMode;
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
  /** Web workspace: restore the saved session, or become a guest who has to sign in */
  restoreWebSession: () => Promise<User | null>;
  /** Web workspace: keep the session the bot sign-in produced */
  startWebSession: (session: AuthResponse) => void;
}

// In the mini app the token lives in memory only: every launch re-authenticates
// through initData, so there is nothing to persist. The web workspace has no
// initData and keeps its session in localStorage instead.
let lastInitData: string | null = null;

export const useAuthStore = create<AuthState>()((set, get) => ({
  mode: "telegram",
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

  reauth: async () => {
    if (get().mode === "web") {
      // An expired web session can't renew itself: back to the sign-in screen
      storeWebToken(null);
      set({ user: null, token: null, status: "guest" });
      return null;
    }
    return lastInitData ? get().authenticate(lastInitData) : null;
  },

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

  logout: () => {
    if (get().mode === "web") {
      storeWebToken(null);
      set({ user: null, token: null, status: "guest" });
      return;
    }
    set({ user: null, token: null, status: "idle" });
  },

  restoreWebSession: async () => {
    const token = readWebToken();
    set({ mode: "web", status: token ? "loading" : "guest", error: null });
    if (!token) return null;
    try {
      const res = await fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } });
      const json = (await res.json()) as { success: boolean; data?: User };
      if (!res.ok || !json.data) throw new Error("expired");
      set({ token, user: json.data, status: "authed" });
      return json.data;
    } catch {
      storeWebToken(null);
      set({ token: null, user: null, status: "guest" });
      return null;
    }
  },

  startWebSession: (session) => {
    storeWebToken(session.token);
    set({ mode: "web", token: session.token, user: session.user, status: "authed", error: null });
  },
}));
