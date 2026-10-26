import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";

import { initTelegram, getInitDataRaw, getTelegramLanguage, isInTelegram } from "./telegram/init";
import { setupI18n, setLanguage } from "./i18n";
import { queryClient } from "./lib/queryClient";
import { useAuthStore } from "./stores/authStore";
import { AppRoutes } from "./router";
import "./styles/global.scss";

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

// Must run before anything reads launch params (mocks the Telegram env in
// a plain dev browser, expands the viewport, paints Telegram chrome dark).
initTelegram();
setupI18n(getTelegramLanguage());

// /hr is the browser workspace for employers. A production visit from outside
// Telegram lands there too (the mini app can't work without initData); the
// public documents stay where they are.
const onWorkspacePath = location.pathname.startsWith("/hr");
const webMode =
  onWorkspacePath || (!import.meta.env.DEV && !isInTelegram() && !location.pathname.startsWith("/legal"));
if (webMode && !onWorkspacePath) history.replaceState(null, "", "/hr");

/** Fade out the pre-React splash injected by index.html. */
function removeSplash() {
  const splash = document.getElementById("__splash__");
  if (!splash) return;
  splash.classList.add("fade");
  setTimeout(() => splash.remove(), 220);
}

function App() {
  const authenticate = useAuthStore((s) => s.authenticate);
  const restoreWebSession = useAuthStore((s) => s.restoreWebSession);
  const status = useAuthStore((s) => s.status);
  const language = useAuthStore((s) => s.user?.language);

  useEffect(() => {
    if (webMode) {
      void restoreWebSession();
      return;
    }
    const raw = getInitDataRaw();
    if (raw) {
      void authenticate(raw);
    } else {
      useAuthStore.setState({ status: "error", error: "No Telegram init data" });
    }
  }, [authenticate, restoreWebSession]);

  // The server is the source of truth for language (Telegram code or the
  // user's manual override in Settings).
  useEffect(() => {
    if (language) setLanguage(language);
  }, [language]);

  useEffect(() => {
    if (status === "authed" || status === "error" || status === "guest") {
      const t = setTimeout(removeSplash, 50);
      return () => clearTimeout(t);
    }
  }, [status]);

  return <AppRoutes />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
