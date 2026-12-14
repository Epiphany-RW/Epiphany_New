import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

const Overview = lazy(() => import("./Overview"));
const Listings = lazy(() => import("./Listings"));
const ListingEditor = lazy(() => import("./ListingEditor"));
const Review = lazy(() => import("./Review"));
const Users = lazy(() => import("./Users"));
const UserDetail = lazy(() => import("./UserDetail"));
const Operators = lazy(() => import("./Operators"));
const Bookings = lazy(() => import("./Bookings"));
const Import = lazy(() => import("./Import"));
const Scraper = lazy(() => import("./Scraper"));
const NeedsPhoto = lazy(() => import("./NeedsPhoto"));
const Homepage = lazy(() => import("./Homepage"));
const Analytics = lazy(() => import("./Analytics"));
const AnalyticsListing = lazy(() => import("./AnalyticsListing"));

/** Admin area routes, under /admin. Every page checks the role (AdminPage); the database checks it again. */
export default function AdminRoutes() {
  return (
    <Routes>
      <Route index element={<Overview />} />
      <Route path="listings" element={<Listings />} />
      <Route path="listings/new" element={<ListingEditor />} />
      <Route path="listings/:id/edit" element={<ListingEditor />} />
      <Route path="review" element={<Review />} />
      <Route path="users" element={<Users />} />
      <Route path="users/:id" element={<UserDetail />} />
      <Route path="operators" element={<Operators />} />
      <Route path="bookings" element={<Bookings />} />
      <Route path="import" element={<Import />} />
      <Route path="scraper" element={<Scraper />} />
      <Route path="needs-photo" element={<NeedsPhoto />} />
      <Route path="homepage" element={<Homepage />} />
      <Route path="analytics" element={<Analytics />} />
      <Route path="analytics/:id" element={<AnalyticsListing />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
