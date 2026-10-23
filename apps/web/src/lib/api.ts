import { useAuthStore } from "@/stores/authStore";

const API_BASE = "/api";

/** API error with the HTTP status and the server's machine-readable code (e.g. "plan_limit") */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function isPlanLimitError(err: unknown): boolean {
  return err instanceof ApiError && err.code === "plan_limit";
}

async function request(path: string, options?: RequestInit): Promise<Response> {
  const token = useAuthStore.getState().token;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetch(`${API_BASE}${path}`, { ...options, headers });
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  let res = await request(path, options);

  // Session expired — re-authenticate through Telegram initData once and retry
  if (res.status === 401) {
    const user = await useAuthStore.getState().reauth();
    if (user) res = await request(path, options);
    if (res.status === 401) throw new Error("Unauthorized");
  }

  if (!res.ok) {
    let errorMessage = `API Error: ${res.status}`;
    let code: string | undefined;
    try {
      const body = await res.json();
      if (body?.error) errorMessage = body.error;
      if (typeof body?.code === "string") code = body.code;
    } catch {
      // Non-JSON response, keep the default message
    }
    throw new ApiError(errorMessage, res.status, code);
  }

  try {
    return await res.json();
  } catch {
    throw new Error("Invalid JSON response from server");
  }
}
