/// <reference types="vite/client" />

declare module "*.module.scss" {
  const classes: Record<string, string>;
  export default classes;
}

/** The dev account from apps/api/.env (vite.config.ts); null in a production build. */
declare const __DEV_TELEGRAM_USER__: {
  id: number;
  first_name: string;
  username: string;
  language_code: string;
} | null;
