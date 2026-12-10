import { request } from "@playwright/test";
import { apiLogin, api } from "./helpers";

/**
 * The suite rewrites the dev account (resets it, onboards it with made-up data,
 * switches plans), and in dev that account is usually a real person's profile.
 * The API remembers it as it is now; teardown puts it back. A run that was
 * killed leaves its snapshot behind, and this call then keeps that one.
 */
export default async function setup() {
  const ctx = await request.newContext({ baseURL: "http://localhost:3002", extraHTTPHeaders: { "X-Cadry-No-AI": "1" } });
  try {
    const r = await api(ctx, await apiLogin(ctx), "post", "/onboarding/dev-snapshot");
    if (r.status !== 200) throw new Error(`The dev account could not be snapshotted (${r.status}); not running, the suite would overwrite it`);
  } finally {
    await ctx.dispose();
  }
}
