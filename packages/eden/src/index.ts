import { treaty } from "@elysiajs/eden";
import type { ApiApp } from "../../../services/api/src/app";

/** Creates a type-safe Eden Treaty client for the backend API. */
export function createApiClient(baseUrl: string) {
  return treaty<ApiApp>(baseUrl);
}
