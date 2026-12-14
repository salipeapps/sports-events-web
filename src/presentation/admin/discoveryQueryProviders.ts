import "server-only";

import { getDiscoveryMode, getLiveDiscoveryRepository } from "@/integrations/discovery/readApi";
import type { DiscoveryProviderOption } from "./DiscoveryQueryManager";

/** Provider catalog for the query form. A failed read leaves a free text field: the Engine checks the catalog. */
export async function discoveryQueryProviders(): Promise<DiscoveryProviderOption[]> {
  if (getDiscoveryMode() !== "SUPABASE_READ") return [];
  try {
    const page = await getLiveDiscoveryRepository().providers({ limit: 100 });
    return page.items.map((item) => ({
      providerKey: item.providerKey,
      displayName: item.displayName,
      enabled: item.enabled,
      maxRequestsPerExecution: item.maxRequestsPerExecution,
    }));
  } catch {
    return [];
  }
}
