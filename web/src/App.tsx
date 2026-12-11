import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { useUser } from "@/hooks/use-store";
import { signOut } from "@/lib/store";
import Landing from "@/pages/Landing";
import Explore from "@/pages/Explore";

const Home = lazy(() => import("@/pages/Home"));
const ListingDetail = lazy(() => import("@/pages/ListingDetail"));
const MapPage = lazy(() => import("@/pages/MapPage"));
const Login = lazy(() => import("@/pages/Login"));
const Account = lazy(() => import("@/pages/Account"));
const Operator = lazy(() => import("@/pages/Operator"));
const Post = lazy(() => import("@/pages/Post"));
// Only the admin site build contains the admin pages; the public app has none.
const Admin = __ADMIN_SITE__ ? lazy(() => import("@/pages/admin")) : null;
const Privacy = lazy(() => import("@/pages/Privacy"));
const NotFound = lazy(() => import("@/pages/NotFound"));

/** Signed-in people go straight into the app, not the marketing page. */
function Root() {
  const user = useUser();
  return user ? <Navigate to="/home" replace /> : <Landing />;
}

/** Sends visitors to sign in, then back to where they were. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const user = useUser();
  const { pathname, search } = useLocation();
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  return <>{children}</>;
}

/** Admin site: anyone who isn't an active admin is signed out on the spot. */
function NoAccess() {
  useEffect(() => {
    void signOut();
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      <ShieldAlert className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-xl font-semibold">No access</h1>
      <p className="max-w-sm text-sm text-muted-foreground">This site is for the Epiphany team only. You've been signed out.</p>
    </div>
  );
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const user = useUser();
  const { pathname, search } = useLocation();
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (user.role !== "admin" || user.suspended) return <NoAccess />;
  return <>{children}</>;
}

function PageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-gold" aria-hidden="true" />
      <span className="sr-only">Loading</span>
    </div>
  );
}

function AdminSiteRoutes() {
  const A = (el: ReactNode) => <RequireAdmin>{el}</RequireAdmin>;
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Navigate to="/admin" replace />} />
      {Admin && <Route path="/admin/*" element={A(<Admin />)} />}
      {/* Public pages stay reachable here so admin links to them work, but only for admins. */}
      <Route path="/home" element={A(<Home />)} />
      <Route path="/explore" element={A(<Explore />)} />
      <Route path="/listing/:id" element={A(<ListingDetail />)} />
      <Route path="/map" element={A(<MapPage />)} />
      <Route path="/account" element={A(<Account />)} />
      <Route path="/account/operator" element={A(<Operator />)} />
      <Route path="/post" element={A(<Post />)} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="*" element={A(<NotFound />)} />
    </Routes>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Root />} />
      <Route path="/home" element={<RequireAuth><Home /></RequireAuth>} />
      <Route path="/explore" element={<Explore />} />
      <Route path="/listing/:id" element={<ListingDetail />} />
      <Route path="/map" element={<MapPage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
      <Route path="/account/operator" element={<RequireAuth><Operator /></RequireAuth>} />
      <Route path="/post" element={<Post />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Toaster />
      <Suspense fallback={<PageLoading />}>{__ADMIN_SITE__ ? <AdminSiteRoutes /> : <AppRoutes />}</Suspense>
    </BrowserRouter>
  );
}
