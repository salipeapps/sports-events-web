import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import {
  editorialDiscoveryQueriesEnabled,
  editorialDiscoveryRunRequestsEnabled,
} from "@/integrations/editorial/boundary";
import { DiscoveryQueryManager } from "@/presentation/admin/DiscoveryQueryManager";
import { discoveryQueryProviders } from "@/presentation/admin/discoveryQueryProviders";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * One Discovery query (engine #385): definition, pause/resume and schedule; and, behind their own switch, run
 * requests (engine #419). Admin only.
 */
export default async function DiscoveryQueryPage({ params }: { params: Promise<{ queryId: string }> }) {
  await requireAdminAccess("discovery.queries.manage");
  const { queryId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(queryId)) notFound();
  return (
    <main className="admin-page admin-workbench">
      <p>
        <Link href="/admin/discovery?tab=consultas">← Consultas</Link>
      </p>
      <h1>Consulta de Discovery</h1>
      <p className="admin-muted-copy">
        <code>{queryId}</code>
      </p>
      {editorialDiscoveryQueriesEnabled() ? (
        <DiscoveryQueryManager
          queryId={queryId}
          providers={await discoveryQueryProviders()}
          runRequests={editorialDiscoveryRunRequestsEnabled()}
        />
      ) : (
        <p role="status">La gestión de consultas no está activada en este entorno.</p>
      )}
    </main>
  );
}
