import { notFound } from "next/navigation";
import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { isAdminSupabaseReadEnabled } from "@/integrations/admin/remoteAdminRepository";
import { editorialMaintenanceEnabled } from "@/integrations/editorial/boundary";
import { candidateReturnLink, isCandidateUuid } from "@/presentation/admin/candidateDetailLinks";
import { EditorialInspector } from "@/presentation/admin/EditorialInspector";

export default async function EditorialCandidatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const session = await requireAdminAccess("catalog.review");
  const { id } = await params;
  if (!isCandidateUuid(id)) notFound();
  const { from } = await searchParams;
  return (
    <EditorialInspector
      candidateId={id}
      role={session.role}
      maintenanceEnabled={session.role === "admin" && editorialMaintenanceEnabled()}
      returnLink={candidateReturnLink(from)}
      publicationReadEnabled={isAdminSupabaseReadEnabled()}
    />
  );
}
