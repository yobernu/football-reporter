export * from "./football-data-provider";
export * from "./normalize";
export * from "./rest-provider";
export * from "./sanitize";
export * from "./rss-provider";
export * from "./types";

import { RestSourceProvider } from "./rest-provider";
import { RssSourceProvider } from "./rss-provider";
import type { SourceProvider } from "./types";

export function createDefaultSourceProviders(
  fetchFn: ConstructorParameters<typeof RssSourceProvider>[0],
  options: { allowLocalhost?: boolean; timeoutMs?: number } = {},
): SourceProvider[] {
  return [new RssSourceProvider(fetchFn, options), new RestSourceProvider(fetchFn, options)];
}

export function resolveSourceProvider(
  providers: readonly SourceProvider[],
  sourceType: string,
): SourceProvider {
  const provider = providers.find((candidate) => candidate.supports(sourceType));
  if (!provider) {
    throw new Error(`No source provider registered for type "${sourceType}"`);
  }
  return provider;
}
