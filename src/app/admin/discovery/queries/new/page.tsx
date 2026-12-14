import Link from "next/link";
import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { editorialDiscoveryQueriesEnabled } from "@/integrations/editorial/boundary";
import { DiscoveryQueryManager } from "@/presentation/admin/DiscoveryQueryManager";
import { discoveryQueryProviders } from "@/presentation/admin/discoveryQueryProviders";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** New Discovery query (engine #385): created paused and unscheduled. Admin only, behind its own switch. */
export default async function NewDiscoveryQueryPage() {
  await requireAdminAccess("discovery.queries.manage");
  return (
    <main className="admin-page admin-discovery-page">
      <p>
        <Link href="/admin/discovery?tab=consultas">← Consultas</Link>
      </p>
      <h1>Nueva consulta de Discovery</h1>
      {editorialDiscoveryQueriesEnabled() ? (
        <DiscoveryQueryManager queryId={null} providers={await discoveryQueryProviders()} />
      ) : (
        <p role="status">La gestión de consultas no está activada en este entorno.</p>
      )}
    </main>
  );
}
