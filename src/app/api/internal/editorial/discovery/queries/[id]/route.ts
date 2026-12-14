import { handleEditorialDiscoveryQuery } from "@/integrations/editorial/boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// A read gets room for a cold Engine (45 s) within the Hobby 60 s limit.
export const maxDuration = 60;

/** Current configuration of one Discovery query and its configurationVersion (engine #385). Admin only. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleEditorialDiscoveryQuery(request, "read", id);
}
