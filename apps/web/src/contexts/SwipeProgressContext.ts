import { createContext, useContext } from "react";

export const SwipeProgressContext = createContext(0);

export function useSwipeProgress() {
  return useContext(SwipeProgressContext);
}
