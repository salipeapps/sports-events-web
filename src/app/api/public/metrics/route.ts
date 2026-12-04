import { publicMetricsEnabled } from "@/config/publicMetrics";
import { parseOutboundClick } from "@/domain/publicMetrics";
import { recordOutboundClick, requestTraits } from "@/integrations/metrics/publicMetrics";

export const dynamic = "force-dynamic";

const maxBytes = 512;
const noContent = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Outbound-click beacon (#53). Same-origin only, tiny and strictly allowlisted; it sets no cookie and
 * reads no identity. Rejected payloads are dropped without echoing them. Disabled → 204, nothing written.
 */
export async function POST(request: Request): Promise<Response> {
  if (!publicMetricsEnabled()) return noContent();
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response(null, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return new Response(null, { status: 413 });
  let payload: unknown;
  try {
    const text = await request.text();
    if (text.length > maxBytes) return new Response(null, { status: 413 });
    payload = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const click = parseOutboundClick(payload);
  if (!click) return new Response(null, { status: 400 });
  recordOutboundClick(click, requestTraits(request.headers));
  return noContent();
}
