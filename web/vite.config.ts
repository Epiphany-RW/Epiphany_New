import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// Two sites from one codebase:
//   public app:  npm run build        -> dist/        (no admin pages in the bundle at all)
//   admin site:  npm run build:admin  -> dist-admin/  (admins only; everyone else is signed out)
export default defineConfig(({ mode }) => {
  const adminSite = mode === "admin";
  const noIndex: Plugin = {
    name: "admin-noindex",
    transformIndexHtml: (html) =>
      html
        .replace("<head>", '<head>\n    <meta name="robots" content="noindex, nofollow" />')
        .replace(/<title>[^<]*<\/title>/, "<title>Epiphany admin</title>"),
  };
  return {
    server: { host: "127.0.0.1", port: adminSite ? 5174 : 5173, strictPort: true },
    preview: { host: "127.0.0.1", port: adminSite ? 4174 : 4173 },
    plugins: [react(), ...(adminSite ? [noIndex] : [])],
    define: { __ADMIN_SITE__: JSON.stringify(adminSite) },
    build: { outDir: adminSite ? "dist-admin" : "dist" },
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  };
});
