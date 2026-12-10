import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BottomSheet } from "@/components/BottomSheet/BottomSheet";
import { PlansPanel } from "@/components/PlansPanel/PlansPanel";
import { usePlansSheet } from "@/stores/plansSheetStore";

/**
 * Plans as a sheet over whatever screen is open: a lock, a reached limit or
 * the row in settings opens it (hooks/useOpenPlans), and after paying the
 * person is still where they were. Rendered once, in Layout.
 */
export function PlansSheet() {
  const { t } = useTranslation();
  const open = usePlansSheet((s) => s.open);
  const limit = usePlansSheet((s) => s.limit);
  const closeSheet = usePlansSheet((s) => s.closeSheet);
  // Going somewhere else leaves the sheet behind
  const { pathname } = useLocation();
  useEffect(() => closeSheet(), [pathname, closeSheet]);

  return (
    <BottomSheet open={open} onClose={closeSheet} title={t("plans.title")}>
      <PlansPanel limit={limit} />
    </BottomSheet>
  );
}
