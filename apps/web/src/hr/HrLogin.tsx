import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { TelegramLogo } from "@phosphor-icons/react";
import { QRCodeSVG } from "qrcode.react";
import type { ApiResponse, AuthResponse } from "@cadry/types";
import { Button } from "@/components/Button/Button";
import { useAuthStore } from "@/stores/authStore";
import { getInitDataRaw } from "@/telegram/init";
import { testMode } from "@/lib/testMode";
import styles from "./Hr.module.scss";

type Login = { loginId: string; botUrl: string };

/**
 * Sign-in for the browser: the bot confirms who you are. The page asks for a
 * one-time link, opens it in Telegram and polls until the bot confirms. On a
 * big screen the same link is also a QR code for the phone's camera.
 */
export function HrLogin() {
  const { t } = useTranslation();
  const startWebSession = useAuthStore((s) => s.startWebSession);
  const [login, setLogin] = useState<Login | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    try {
      const res = await fetch("/api/auth/web/start", { method: "POST" });
      const json = (await res.json()) as ApiResponse<Login>;
      if (!json.data) throw new Error(json.error);
      setLogin(json.data);
      window.open(json.data.botUrl, "_blank", "noopener");
    } catch {
      setError(t("hr.login.failed"));
    }
  };

  useEffect(() => {
    if (!login) return;
    const id = setInterval(async () => {
      const res = await fetch(`/api/auth/web/${login.loginId}`).catch(
        () => null,
      );
      if (!res) return;
      if (res.status === 404) {
        setLogin(null);
        setError(t("hr.login.expired"));
        return;
      }
      const json = (await res.json()) as ApiResponse<
        { status: "pending" } | (AuthResponse & { status: "confirmed" })
      >;
      if (json.data?.status === "confirmed") startWebSession(json.data);
    }, 2000);
    return () => clearInterval(id);
  }, [login, startWebSession, t]);

  // The automated tests carry a mocked Telegram user; sign it in without the bot
  const devLogin = async () => {
    const res = await fetch("/api/auth/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: getInitDataRaw() }),
    });
    const json = (await res.json()) as ApiResponse<AuthResponse>;
    if (json.data) startWebSession(json.data);
  };

  return (
    <div className={styles.loginPage}>
      <div className={styles.loginCard}>
        <img
          src="/brand/brand-logo.svg"
          alt="Cadry"
          className={styles.loginLogo}
        />
        <h1 className={styles.loginTitle}>{t("hr.login.title")}</h1>
        <p className={styles.loginText}>{t("hr.login.text")}</p>

        {login ? (
          <div className={styles.loginWaiting}>
            <span className={styles.spinner} />
            <p>{t("hr.login.waiting")}</p>
            <a
              href={login.botUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.loginLink}
            >
              {t("hr.login.openAgain")}
            </a>
            <div className={styles.loginQr} aria-label={t("hr.login.scan")}>
              <QRCodeSVG
                value={login.botUrl}
                size={160}
                bgColor="#ffffff"
                fgColor="#111111"
                marginSize={0}
              />
              <span>{t("hr.login.scan")}</span>
            </div>
          </div>
        ) : (
          <Button variant="primary" size="lg" onClick={start}>
            <TelegramLogo size={20} weight="fill" /> {t("hr.login.button")}
          </Button>
        )}
        {error && <p className={styles.error}>{error}</p>}
        {testMode && (
          <button type="button" className={styles.devLink} onClick={devLogin}>
            {t("hr.login.dev")}
          </button>
        )}
      </div>
    </div>
  );
}
