import { create } from "zustand";

/** The plans sheet is rendered once, in Layout, and opened from anywhere; opening it never navigates. */
interface PlansSheetState {
  open: boolean;
  /** Opened because a limit of the plan was reached */
  limit: boolean;
  openSheet: (options?: { limit?: boolean }) => void;
  closeSheet: () => void;
}

export const usePlansSheet = create<PlansSheetState>((set) => ({
  open: false,
  limit: false,
  openSheet: (options) => set({ open: true, limit: !!options?.limit }),
  closeSheet: () => set({ open: false }),
}));
