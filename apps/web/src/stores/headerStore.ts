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
  title: string | null;
  setTitle: (title: string | null) => void;
  pageHeader: PageHeaderConfig | null;
  setPageHeader: (config: PageHeaderConfig) => void;
  clearPageHeader: () => void;
}

export const useHeaderStore = create<HeaderStore>((set) => ({
  title: null,
  setTitle: (title) => set({ title }),
  pageHeader: null,
  setPageHeader: (config) => set({ pageHeader: config }),
  clearPageHeader: () => set({ pageHeader: null }),
}));
