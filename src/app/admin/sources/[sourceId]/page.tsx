import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { notFound } from "next/navigation";

import { getAdminRepository } from "@/data/adminRepositoryProvider";
import { AdminSourceDetail } from "@/presentation/admin/AdminSourceRunViews";
import { loadAdminView } from "@/presentation/admin/AdminReadState";

export default async function SourceDetailPage({ params }: { params: Promise<{ sourceId: string }> }) {
  await requireAdminAccess("sources.manage");
  return loadAdminView("source", async () => {
    const repository = getAdminRepository();
    const { sourceId } = await params;
    const [source, runs] = await Promise.all([repository.getSource(sourceId), repository.listRuns({ sourceId })]);
    if (!source) notFound();

    return <AdminSourceDetail source={source} runs={runs} />;
  });
}
