import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/use-store";

export default function NotFound() {
  const user = useUser();
  return (
    <Layout title="Page not found" back>
      <div className="container py-16 md:py-24">
        <h1 className="sr-only">Page not found</h1>
        <EmptyState
          level={2}
          icon={Compass}
          title="We couldn't find that page"
          action={
            <>
              <Button asChild variant="gold"><Link to={user ? "/home" : "/"}>Go home</Link></Button>
              <Button asChild variant="outline"><Link to="/explore">Explore what's on</Link></Button>
            </>
          }
        >
          The link may be old or mistyped.
        </EmptyState>
      </div>
    </Layout>
  );
}
