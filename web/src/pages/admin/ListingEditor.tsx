import { useParams } from "react-router-dom";
import { useUser } from "@/hooks/use-store";
import { PostWizard } from "@/pages/Post";
import { AdminPage } from "./AdminShell";

/** /admin/listings/new and /admin/listings/:id/edit: the post form in admin mode. */
export default function ListingEditor() {
  const { id } = useParams();
  const user = useUser();
  if (!user || user.role !== "admin" || user.suspended) return <AdminPage title="Admin">{null}</AdminPage>;
  // key: switching between listings starts a fresh form.
  return <PostWizard key={id ?? "new"} user={user} admin={{ editId: id ?? null }} />;
}
