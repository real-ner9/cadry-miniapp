import { defineConfig, createLogger } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

// Filter out noisy proxy errors when API is not yet ready
const logger = createLogger();
const originalError = logger.error.bind(logger);
logger.error = (msg, options) => {
  if (typeof msg === "string" && msg.includes("proxy socket error")) return;
  originalError(msg, options);
};

export default defineConfig({
  customLogger: logger,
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
      // Media (video notes, resumes, avatars) lives in MinIO. The API stores
      // relative `/s3/<bucket>/<key>` URLs so the same links work through the
      // dev tunnel (phones can't reach localhost) and behind nginx in prod.
      "/s3": {
        target: "http://localhost:9004",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/s3/, ""),
      },
    },
    // Telegram opens the app through a public tunnel (cloudflared/ngrok)
    allowedHosts: true,
  },
});
