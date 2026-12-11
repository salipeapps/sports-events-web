import { handleDiscoveryCommand } from "@/integrations/discovery/commandBoundary";
import { revalidatePath } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// Editorial runtime (engine #384): readiness probe (38 s) + command (12 s) + margin within the Hobby 60 s limit.
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string; operation: string }> }) {
  const { id, operation } = await context.params;
  const response = await handleDiscoveryCommand(request, id, operation);
  if (response.status === 200 || response.status === 409) {
    revalidatePath("/admin/discovery");
    revalidatePath(`/admin/discovery/results/${id}`);
  }
  return response;
}
