import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { canAdmin } from "@/domain/adminAccess";
import { notFound, redirect } from "next/navigation";

import { isLocalAdminDemo } from "@/config/adminData";
import { getAdminRepository } from "@/data/adminRepositoryProvider";
import { CandidateReview } from "@/presentation/admin/CandidateReview";
import { candidateDetailHref, isCandidateUuid } from "@/presentation/admin/candidateDetailLinks";

/**
 * Live candidates are inspected in `/admin/editorial/[id]`; saved links to this route are redirected there.
 * The review screen below only serves the non-UUID fixtures of the local demo.
 */
export default async function CandidateReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ candidateId: string }>;
  searchParams: Promise<{ result?: string; error?: string }>;
}) {
  const session = await requireAdminAccess("catalog.review");
  const { candidateId } = await params;
  // Publication or source ids are not told apart here: the inspector answers "not found" for them.
  if (isCandidateUuid(candidateId.toLowerCase())) redirect(candidateDetailHref(candidateId.toLowerCase()));
  if (!isLocalAdminDemo()) notFound();

  const query = await searchParams;
  const repository = getAdminRepository();
  const [candidate, organizers, sources] = await Promise.all([
    repository.getCandidate(candidateId),
    repository.listOrganizers(),
    repository.listSources(),
  ]);

  if (!candidate) notFound();
  const publishedOccurrence = await repository.getLinkedPublishedOccurrence(candidateId);

  return (
    <CandidateReview
      canExecute={canAdmin(session.role, "runs.execute")}
      candidate={candidate}
      organizers={organizers}
      sources={sources}
      publishedOccurrence={publishedOccurrence}
      result={query.result}
      error={query.error}
    />
  );
}
