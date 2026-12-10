import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useHeaderStore } from "@/stores/headerStore";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { useScreen } from "@/components/TabPager/scope";
import { useTelegramBackButton } from "@/telegram/useBackButton";

/**
 * Renders the fixed top bar a page configured through useHeader(), for the
 * screen it is placed in (each tab screen has its own, see TabPager). Inside
 * Telegram the native BackButton in the app chrome handles "back", so the
 * in-page arrow is only drawn in a plain browser.
 */
export function MobileHeader() {
  const { t } = useTranslation();
  const screen = useScreen().header;
  const pageHeader = useHeaderStore((s) => s.headers[screen] ?? null);
  const nativeBack = useTelegramBackButton(pageHeader?.onBack);

  if (!pageHeader) return null;

  const showArrow = !!pageHeader.onBack && !nativeBack;

  return (
    <PageHeader
      position={pageHeader.position ?? "fixed"}
      autoHide={pageHeader.autoHide ?? false}
      title={pageHeader.title}
      center={pageHeader.center}
      left={
        showArrow ? (
          <PageHeader.IconButton onClick={pageHeader.onBack} aria-label={t("common.back")}>
            <ArrowLeft size={22} weight="bold" />
          </PageHeader.IconButton>
        ) : pageHeader.right !== undefined ? (
          <span />
        ) : undefined
      }
      right={pageHeader.right}
    />
  );
}
