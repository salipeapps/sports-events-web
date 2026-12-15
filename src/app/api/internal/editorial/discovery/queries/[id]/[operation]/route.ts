import { discoveryQueryOperations, type DiscoveryQueryOperation } from "@/domain/discoveryQueries";
import { revalidatePath } from "next/cache";
import { handleEditorialDiscoveryQuery, handleEditorialDiscoveryRunRequest } from "@/integrations/editorial/boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// Readiness probe (38 s) + command (12 s) + margin within the Hobby 60 s limit.
export const maxDuration = 60;

/**
 * update | pause | resume | schedule one Discovery query (engine #385), or request one run of it (`run-request`,
 * engine #419, behind its own switch). Any other operation is not a route.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string; operation: string }> }) {
  const { id, operation } = await context.params;
  if (operation === "run-request") return handleEditorialDiscoveryRunRequest(request, id);
  if (!discoveryQueryOperations.includes(operation as DiscoveryQueryOperation))
    return Response.json(
      { code: "NOT_FOUND" },
      {
        status: 404,
        headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
      },
    );
  const response = await handleEditorialDiscoveryQuery(request, operation as DiscoveryQueryOperation, id);
  if (response.status === 200) revalidatePath("/admin/discovery");
  return response;
}
