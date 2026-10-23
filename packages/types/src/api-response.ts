export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  /** Machine-readable error, e.g. PLAN_LIMIT_ERROR */
  code?: string;
  meta?: Record<string, unknown>;
}
