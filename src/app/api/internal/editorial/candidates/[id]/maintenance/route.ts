import { handleEditorialMaintenance } from "@/integrations/editorial/boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// Readiness probe (38 s) + command (12 s) + margin within the Hobby 60 s limit.
export const maxDuration = 60;

/** Records a requery/reprocess request; it does not change the candidate, so no page needs revalidating. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handleEditorialMaintenance(request, id);
}
