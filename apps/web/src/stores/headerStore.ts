import { create } from "zustand";
import type { ReactNode } from "react";

export interface PageHeaderConfig {
  title?: string;
  /** Replaces the title text, e.g. a username that copies on tap. */
  center?: ReactNode;
  onBack?: () => void;
  right?: ReactNode;
  position?: "fixed" | "sticky";
  autoHide?: boolean;
  desktop?: "hidden" | "inline" | "positioned";
}

interface HeaderStore {
  /** One header per screen: "page" for an ordinary page, the pane's name for a tab screen (see TabPager/scope) */
  headers: Record<string, PageHeaderConfig | null>;
  setPageHeader: (screen: string, config: PageHeaderConfig) => void;
  clearPageHeader: (screen: string) => void;
}

export const useHeaderStore = create<HeaderStore>((set) => ({
  headers: {},
  setPageHeader: (screen, config) => set((s) => ({ headers: { ...s.headers, [screen]: config } })),
  clearPageHeader: (screen) => set((s) => ({ headers: { ...s.headers, [screen]: null } })),
}));
