import type { ReactNode } from "react";

interface SwipeTabPanelProps {
  id: string;
  children: ReactNode;
}

export function SwipeTabPanel({ children }: SwipeTabPanelProps) {
  return <>{children}</>;
}
