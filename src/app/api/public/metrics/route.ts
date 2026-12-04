import { publicMetricsEnabled } from "@/config/publicMetrics";
import { parseOutboundClick } from "@/domain/publicMetrics";
import { recordOutboundClick, requestTraits } from "@/integrations/metrics/publicMetrics";

export const dynamic = "force-dynamic";

const maxBytes = 512;
const noContent = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Reads at most `limit` bytes, cancelling the stream as soon as it grows past it, so a body without
 * (or lying about) Content-Length is never buffered whole. Returns null when the limit is exceeded.
 */
async function readBounded(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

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
    const text = await readBounded(request, maxBytes);
    if (text === null) return new Response(null, { status: 413 });
    payload = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const click = parseOutboundClick(payload);
  if (!click) return new Response(null, { status: 400 });
  recordOutboundClick(click, requestTraits(request.headers));
  return noContent();
}
