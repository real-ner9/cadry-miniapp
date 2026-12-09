import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useHeaderStore } from "@/stores/headerStore";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { useTelegramBackButton } from "@/telegram/useBackButton";

/**
 * Renders the fixed top bar a page configured through useHeader(). Inside
 * Telegram the native BackButton in the app chrome handles "back", so the
 * in-page arrow is only drawn in a plain browser.
 */
export function MobileHeader() {
  const { t } = useTranslation();
  const pageHeader = useHeaderStore((s) => s.pageHeader);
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
