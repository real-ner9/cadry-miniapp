import { request } from "@playwright/test";
import { OTHER_USER, apiLogin, api } from "./helpers";

/** The second account exists only for the run: delete it so it doesn't linger in the dev lists. */
export default async function teardown() {
  const ctx = await request.newContext({ baseURL: "http://localhost:3002", extraHTTPHeaders: { "X-Cadry-No-AI": "1" } });
  try {
    await api(ctx, await apiLogin(ctx, OTHER_USER), "delete", "/me");
  } finally {
    await ctx.dispose();
  }
}
