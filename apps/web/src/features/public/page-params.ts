/** Next.js passes repeated query keys as arrays; listings only ever use the first value. */
export type SearchParams = Record<string, string | string[] | undefined>;

export function firstValue(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function pageNumber(params: SearchParams): number {
  const raw = firstValue(params, "page");
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}
