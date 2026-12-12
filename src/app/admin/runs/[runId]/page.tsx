import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { notFound } from "next/navigation";

import { getAdminRepository } from "@/data/adminRepositoryProvider";
import { AdminRunDetail } from "@/presentation/admin/AdminSourceRunViews";
import { loadAdminView } from "@/presentation/admin/AdminReadState";
import type { AdminSearchParams } from "@/presentation/admin/adminActivityQuery";
import { resolveRunCandidatePage } from "@/presentation/admin/sourceRunPresentation";

export default async function RunDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ runId: string }>;
  searchParams: Promise<AdminSearchParams>;
}) {
  await requireAdminAccess("runs.execute");
  return loadAdminView("run", async () => {
    const repository = getAdminRepository();
    const [{ runId }, query] = await Promise.all([params, searchParams]);
    const [run, sources] = await Promise.all([repository.getRun(runId), repository.listSources()]);
    if (!run || run.kind === "discovery") notFound();

    const linked = await repository.listRunCandidates(runId, { page: resolveRunCandidatePage(query) });
    return <AdminRunDetail run={run} sources={sources} candidates={linked} />;
  });
}
