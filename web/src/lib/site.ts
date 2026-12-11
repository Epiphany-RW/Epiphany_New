/** The public app's address, for "view on the live site" links from the admin site. */
export const PUBLIC_SITE_URL = (import.meta.env.VITE_PUBLIC_SITE_URL?.trim() || "https://epiphany-rw.vercel.app").replace(/\/$/, "");

export const publicListingUrl = (id: string) => `${PUBLIC_SITE_URL}/listing/${encodeURIComponent(id)}`;
