import { request } from "@playwright/test";
import { OTHER_USER, apiLogin, api } from "./helpers";

/**
 * The second account exists only for the run: delete it so it doesn't linger in
 * the dev lists. Then the dev account goes back to what it was before the run
 * (see setup.ts).
 */
export default async function teardown() {
  const ctx = await request.newContext({ baseURL: "http://localhost:3002", extraHTTPHeaders: { "X-Cadry-No-AI": "1" } });
  try {
    await api(ctx, await apiLogin(ctx, OTHER_USER), "delete", "/me").catch(() => null);
    const r = await api(ctx, await apiLogin(ctx), "post", "/onboarding/dev-restore");
    if (r.status !== 200) console.error(`The dev account was NOT restored (${r.status}); its snapshot is still in the database`);
  } finally {
    await ctx.dispose();
  }
}
