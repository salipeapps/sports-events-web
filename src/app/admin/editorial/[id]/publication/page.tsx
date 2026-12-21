import Link from "next/link";
import { notFound } from "next/navigation";
import { createLiveAdminReader } from "@/integrations/admin/remoteAdminRepository";
import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { isCandidateUuid } from "@/presentation/admin/candidateDetailLinks";
import { loadAdminView } from "@/presentation/admin/AdminReadState";

export default async function PublicationAccessPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminAccess("catalog.review");
  const { id } = await params;
  if (!isCandidateUuid(id)) notFound();
  return loadAdminView("publication", async () => {
    const linked = await createLiveAdminReader().getLinkedPublicationRegistration(id);
    if (!linked.candidateFound) notFound();
    const publication = linked.item;
    const registration = publication?.registration;
    return (
      <section className="admin-page admin-workbench">
        <h1>Acceso de la publicación enlazada</h1>
        <Link href={`/admin/editorial/${id}`}>Volver a la inspección editorial</Link>
        {publication && registration ? (
          <dl className="admin-workbench-card admin-workbench-facts">
            <dt>Estado de la publicación</dt>
            <dd>{publication.status}</dd>
            <dt>Inscripción</dt>
            <dd>
              {registration.method === "OPEN_ACCESS"
                ? "Acceso libre · Sin inscripción"
                : (registration.method ?? "Por confirmar")}
            </dd>
            <dt>Verificación</dt>
            <dd>{registration.verified ? "Verificada" : "Por confirmar"}</dd>
            {registration.method === "WEB" && registration.url && (
              <>
                <dt>URL de inscripción</dt>
                <dd>
                  <a href={registration.url} rel="noreferrer">
                    Consultar inscripción
                  </a>
                </dd>
              </>
            )}
          </dl>
        ) : (
          <p>No hay una publicación enlazada.</p>
        )}
      </section>
    );
  });
}
