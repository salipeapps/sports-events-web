import { requireAdminAccess } from "@/integrations/auth/adminAuth";
import { EditorialImportPanel } from "@/presentation/admin/EditorialImportPanel";

// The B1 import is admin-only in the BFF and the Engine; `sources.manage` is an admin-only capability.
export default async function EditorialImportPage() {
  await requireAdminAccess("sources.manage");
  return <EditorialImportPanel />;
}
