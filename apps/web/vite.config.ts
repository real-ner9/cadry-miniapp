import { defineConfig, createLogger, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

// Filter out noisy proxy errors when API is not yet ready
const logger = createLogger();
const originalError = logger.error.bind(logger);
logger.error = (msg, options) => {
  if (typeof msg === "string" && msg.includes("proxy socket error")) return;
  originalError(msg, options);
};

// The dev account lives in the API's .env (DEV_TELEGRAM_*), so the browser
// mock, the tests and the seed agree on who "you" are. Only the dev server
// reads it: a production build never carries the identity.
function devTelegramUser(mode: string, command: string) {
  if (command !== "serve") return null;
  const env = loadEnv(mode, resolve(__dirname, "../api"), "DEV_TELEGRAM_");
  return {
    id: Number(env.DEV_TELEGRAM_ID) || 1,
    first_name: env.DEV_TELEGRAM_NAME || "Dev",
    username: (env.DEV_TELEGRAM_USERNAME || "dev_user").replace(/^@/, ""),
    language_code: "ru",
  };
}

export default defineConfig(({ mode, command }) => ({
  customLogger: logger,
  define: {
    __DEV_TELEGRAM_USER__: JSON.stringify(devTelegramUser(mode, command)),
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  css: {
    modules: {
      localsConvention: "camelCaseOnly",
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          motion: ["motion/react"],
          telegram: ["@tma.js/sdk-react"],
        },
      },
    },
  },
  server: {
    port: 3002,
    proxy: {
      "/api": {
        target: "http://localhost:3003",
        changeOrigin: true,
      },
    },
    // Telegram opens the app through a public tunnel (cloudflared/ngrok)
    allowedHosts: true,
  },
}));
