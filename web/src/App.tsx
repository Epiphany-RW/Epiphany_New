import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { signingOut, useUser } from "@/hooks/use-store";
import { signOut } from "@/lib/store";
import Landing from "@/pages/Landing";
import Explore from "@/pages/Explore";

const Home = lazy(() => import("@/pages/Home"));
const ListingDetail = lazy(() => import("@/pages/ListingDetail"));
const MapPage = lazy(() => import("@/pages/MapPage"));
const SearchPage = lazy(() => import("@/pages/Search"));
const Login = lazy(() => import("@/pages/Login"));
const Account = lazy(() => import("@/pages/Account"));
const Operator = lazy(() => import("@/pages/Operator"));
const Post = lazy(() => import("@/pages/Post"));
// Only the admin site build contains the admin pages; the public app has none.
const Admin = __ADMIN_SITE__ ? lazy(() => import("@/pages/admin")) : null;
const AdminLogin = __ADMIN_SITE__ ? lazy(() => import("@/pages/admin/AdminLogin")) : null;
const Privacy = lazy(() => import("@/pages/Privacy"));
const Trip = lazy(() => import("@/pages/Trip"));
const SharedTrip = lazy(() => import("@/pages/SharedTrip"));
const ResetPassword = lazy(() => import("@/pages/ResetPassword"));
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
  // Signing out on purpose: the page that signed out moves on; no flash of the sign-in page.
  if (!user && signingOut.current) return null;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  return <>{children}</>;
}

/**
 * Admin site: anyone who isn't an active admin is signed out on the spot and
 * sent to the sign-in page, which says why (not a silent bounce).
 */
function NoAccess() {
  const navigate = useNavigate();
  useEffect(() => {
    signingOut.current = true;
    void signOut()
      .catch(() => undefined)
      .finally(() => {
        navigate("/login?denied=1", { replace: true });
        window.setTimeout(() => (signingOut.current = false), 0);
      });
  }, [navigate]);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center" role="status">
      <ShieldAlert className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-xl font-semibold">No access</h1>
      <p className="max-w-sm text-sm text-muted-foreground">This account isn't an Epiphany admin. Signing you out...</p>
    </div>
  );
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const user = useUser();
  const { pathname, search } = useLocation();
  if (!user && signingOut.current) return <PageLoading />;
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

/** Admin site: its own sign-in and the admin area only. No public pages. */
function AdminSiteRoutes() {
  return (
    <Routes>
      {AdminLogin && <Route path="/login" element={<AdminLogin />} />}
      <Route path="/reset-password" element={<ResetPassword />} />
      {Admin && <Route path="/admin/*" element={<RequireAdmin><Admin /></RequireAdmin>} />}
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Root />} />
      <Route path="/home" element={<RequireAuth><Home /></RequireAuth>} />
      <Route path="/explore" element={<Explore />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/listing/:id" element={<RequireAuth><ListingDetail /></RequireAuth>} />
      <Route path="/map" element={<RequireAuth><MapPage /></RequireAuth>} />
      <Route path="/trip" element={<RequireAuth><Trip /></RequireAuth>} />
      <Route path="/trip/shared/:token" element={<RequireAuth><SharedTrip /></RequireAuth>} />
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />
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
