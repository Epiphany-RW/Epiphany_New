import { useParams } from "react-router-dom";
import { useUser } from "@/hooks/use-store";
import { PostWizard, type FrameProps } from "@/pages/Post";
import { AdminFrame } from "./AdminFrame";
import { AdminPage } from "./AdminShell";

/** The admin layout with a back control to the listings (or wherever the admin came from). */
function EditorFrame(props: FrameProps) {
  return <AdminFrame {...props} back="/admin/listings" />;
}

/** /admin/listings/new and /admin/listings/:id/edit: the post form in admin mode, inside the admin layout. */
export default function ListingEditor() {
  const { id } = useParams();
  const user = useUser();
  if (!user || user.role !== "admin" || user.suspended) return <AdminPage title="Admin">{null}</AdminPage>;
  // key: switching between listings starts a fresh form.
  return <PostWizard key={id ?? "new"} user={user} admin={{ editId: id ?? null, Frame: EditorFrame }} />;
}
