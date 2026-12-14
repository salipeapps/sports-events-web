import { revalidatePath } from "next/cache";
import { handleEditorialDiscoveryQuery } from "@/integrations/editorial/boundary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// Readiness probe (38 s) + command (12 s) + margin within the Hobby 60 s limit.
export const maxDuration = 60;

/** Creates a Discovery query, always paused and unscheduled (engine #385). */
export async function POST(request: Request) {
  const response = await handleEditorialDiscoveryQuery(request, "create", null);
  if (response.status === 200) revalidatePath("/admin/discovery");
  return response;
}
