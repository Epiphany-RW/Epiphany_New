# Epiphany UX proofread, 15 Dec 2026

Designer's proofread of the pages shipped on 14 Dec (commits `96f7c59` and `c31e9c0`): live public site (signed out) plus local copies of the signed-in app and the admin site, built with Supabase blanked and seeded with test accounts, bookings, a 5-day trip, a featured carousel and analytics events.

- **Viewports:** 375x812 (primary), 390x844, 360x740, 1366x768, plus an 820px tablet spot check. Light and dark for each main screen.
- **Screenshots:** `C:\Users\oluwa\AppData\Local\Temp\claude\6130f382513777ab\b9d932fc-f8e8-4f29-9ba4-17b643c89620\scratchpad\ux\` (tall pages are split into parts in `ux\crops\`, named `<file>-p1.png`, `-p2.png` and so on). This is a temp folder, so copy it somewhere durable if you want to keep it.
  - `live-*`: https://epiphany-rw.vercel.app, signed out
  - `loc-*`: local public build, signed in as Test Operator (has bookings, saved places, listings, a trip)
  - `adm-*`: local admin build, signed in as Test Admin
  - Name pattern: `<set>-<screen>-<width>-<theme>.png`
- **Severity:** **Broken** = visibly wrong, or blocks or misleads people. **Confusing** = works but people will hesitate or get it wrong. **Polish** = inconsistency or rough edges.
- Code paths are relative to `web/src/`.

## Tobi's four observations

| Observation | Verdict | Notes |
|---|---|---|
| "Add to my trip" calendar-plus icon alone on card photos, meaning unclear | **Confirmed** | Also no state: after adding, the icon looks the same, so people can't tell what's already in the trip. See C1. |
| "Places to go" now shows before "Happening soon" | **Confirmed, and it's a bug** | `components/DiscoverRows.tsx` renders the filled rows first and pushes every empty row to the end, ignoring the order set in Admin > Homepage. See B4. |
| Empty "Happening soon" and "Things to buy" are large dashed boxes | **Confirmed** | About 230px tall each, side by side on desktop and about 600px stacked on phones. To a visitor they read as "this site is empty" and they ask tourists to post events. See C2. |
| Footer doesn't link My trip | **Confirmed** | `components/SiteFooter.tsx`, Explore column. See P1. |

---

## Mobile (375 / 390 / 360): its own section, as requested

### Broken

**M1. Home and Account pages are wider than the phone, so the Add to trip dialog opens off-centre and clipped**
- **Screen / viewport / theme:** /home and /account, signed in with at least one saved place. 360, 375 and 390, both themes.
- **What's wrong:** The page is 398px wide on a 360px phone (24 to 38px too wide), so it wobbles sideways. Mobile Chrome lays the page out at the wider width, which pushes fixed elements off-centre. The Add to trip dialog opened from a Home card has its close X and the select arrow cut off at 360.
- **Why it matters:** This is the signed-in landing page for every returning user, and it's where people add to their trip. On a cheap Android phone it feels broken right away.
- **Cause:** The "Saved for later" rows in `components/SavedList.tsx`. The `<ul className="grid gap-3">` has no column template, so each `<li>` takes the full width of its truncated title.
- **Fix:** Add `min-w-0` to the `<li>` (`className="flex min-w-0 items-center gap-3 ..."`), or give the list `grid-cols-[minmax(0,1fr)]`. Then check `document.documentElement.scrollWidth === clientWidth` on /home and /account at 360.
- **Screenshots:** `loc-addtrip-dialog-360-light.png`, `loc-addtrip-dialog-375-light.png`, `loc-home-375-light.png` (the image is 399px wide).

**M2. Admin "Add a section" / "Edit section" dialog is wider than the phone**
- **Screen / viewport / theme:** Admin > Homepage, Add a section, "Pick by hand". 375, light.
- **What's wrong:** The inputs, radio cards and the close X run off the right edge, so you can't see what you're typing or close the dialog.
- **Why it matters:** The homepage can't be managed from a phone.
- **Fix:**
  - In `components/ui/dialog.tsx`, change the base `DialogContent` to `w-[calc(100%-2rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl` (always rounded, not just `sm:rounded-lg`) and add `[&>*]:min-w-0`.
  - In `pages/admin/Homepage.tsx`, also add `min-w-0` to the picked list and the result list items.
- **Screenshots:** `adm-homepage-add-pick-375-light.png`, `adm-homepage-add-375-light.png`.

**M3. Analytics drill-down chart: date labels overlap on phones**
- **Screen / viewport / theme:** Admin > Analytics > a listing. 375, light and dark.
- **What's wrong:** The x-axis reads "Mon, 16 NoMon, 23 NoMon, 30 NovMon,7 Dec14 Dec".
- **Why it matters:** The chart can't be read on a phone.
- **Fix:** In `pages/admin/AnalyticsListing.tsx`, below 640px show at most 3 to 4 ticks (first, middle, last) in the short format "16 Nov" with no weekday.
- **Screenshot:** `adm-analytics-kgm-375-light.png` (`crops\...-p1.png`).

**M4. Map on phones has no list, and the Kigali pins pile on top of each other**
- **Screen / viewport / theme:** /map. 375, light and dark (live and local).
- **What's wrong:** The results list and the "25 on the map" count are `hidden md:block` (`pages/MapPage.tsx` lines 103 and 108). On a phone the only way in is tapping pins. About 10 Kigali pins are stacked in one spot, and each is 32x38px.
- **Why it matters:** Anna or Marie in Kigali can't pick a place in Kigali, which is the most important area.
- **Fix:**
  - Add a phone-only toggle under the filter chips: `Map | List (25)`, a segmented control `h-11`. List shows the same `<ul>` that desktop uses.
  - Cluster pins (count bubble) below zoom 12, or auto-zoom to Kigali when "Kigali" is chosen.
- **Screenshots:** `live-map-375-light.png`, `loc-map-375-light.png`.

### Confusing

**M5. Listing page: the action row wraps badly, and the phone action bar has unlabelled icons**
- **Screen / viewport / theme:** /listing/* at 360 and 375, both themes.
- **What's wrong:**
  - "Add to my trip" and "Share" share a row with the category chip, so they wrap unevenly. On events and items "Share" sits alone on its own line. On places both drop to a right-aligned second row.
  - The sticky bottom bar has two icon-only buttons (bookmark = Save, arrow = Directions) next to the big gold button.
- **Why it matters:** Jean and Anna won't guess what a bookmark or arrow means. The page looks unfinished.
- **Fix:**
  - In `pages/ListingDetail.tsx`, put the chip on its own line. Under the title add a two-button grid, `grid grid-cols-2 gap-2`, with outline `h-11` buttons labelled "Add to my trip" and "Share".
  - In the phone bar, give each icon a 10 to 11px label under it ("Save", "Directions"), or replace both with one "More" button that opens a sheet.
- **Screenshots:** `loc-listing-ahaic-top-375-light.png`, `loc-listing-basket-top-375-light.png`, `loc-listing-kgm-top-375-light.png`, `live-listing-kgm-375-light.png`.

**M6. My trip on a phone: the plan is buried**
- **Screen / viewport / theme:** /trip with dates and 6 stops. 360 and 375, both themes.
- **What's wrong:**
  - The date form (two 44px inputs plus a disabled button) fills the whole first screen, even when dates are already set.
  - "Ideas", the list of things still to schedule, comes after every day card, at the very bottom.
  - Every stop always shows Time, Move to, up, down and delete, so each stop is about 250px and one 3-stop day is about 900px.
- **Why it matters:** The point of the page (what am I doing each day) is two screens down, and the editing controls make it feel like a form rather than a plan.
- **Fix (`pages/Trip.tsx`):**
  - When both dates are saved, collapse `TripDates` to one line: "Sat 26 Dec to Wed 30 Dec, 5 days" plus a "Change dates" ghost button that expands the form.
  - Below `lg`, render `IdeasTray` above the day cards (`order-first lg:order-none`), or make it a third tab "Ideas (4)".
  - Show the stop controls only after an "Edit" toggle on each stop, or one "Edit plan" switch per day. Keep the delete confirmation.
- **Screenshots:** `loc-trip-top-360-light.png`, `loc-trip-day-375-light.png` (p1 to p3).

**M7. Dialogs on phones are full-bleed, square-cornered and have a 16px close button**
- **Screen / viewport / theme:** All shadcn dialogs (Add to trip, Confirm, Admin). 375.
- **What's wrong:** `DialogContent` is `w-full` with corners only from `sm`, and the close X is a 16px icon with no padding.
- **Why it matters:** The close target is a quarter of the 44px minimum, and the dialog looks like a page glitch.
- **Fix:** Same container change as M2. Make the close button `h-11 w-11 inline-flex items-center justify-center right-2 top-2`. Optional: on phones show Add to trip as a bottom sheet (`components/ui/sheet.tsx`, `side="bottom"`).
- **Screenshot:** `loc-addtrip-dialog-375-light.png`.

**M8. Tap targets under 44px on phone pages**
- **Screen / viewport / theme:** Several screens at 375. Measured sizes:

| Control | Size | Where |
|---|---|---|
| Explore category chips | 32px tall | `pages/Explore.tsx` |
| "See all events / places / items" links | 20px tall | `components/DiscoverRows.tsx` |
| Base `Button` (Back, saved-row Directions and Remove, My listings, Post a listing, trip tabs) | 40px | `components/ui/button.tsx` |
| Map zoom buttons | 40px | |
| Map pins | 32x38px | |
| Admin listing icon buttons | about 36px | |

- **Why it matters:** WCAG 2.5.8 and the "cheap Android, big fingers" brief.
- **Fix:**
  - `button.tsx`: default and icon sizes become `h-11` / `h-11 w-11` (keep `sm` for dense desktop admin only).
  - Chips: `h-11 px-4`.
  - "See all" links: `inline-flex min-h-11 items-center`.
- **Evidence:** measured with a script on /home, /listing/p-kgm, /trip, /account, /explore?type=place and /map.

**M9. Explore on phones is one giant card per screen**
- **Screen / viewport / theme:** /explore and /explore?type=place. 375, live.
- **What's wrong:** 25 results make an 11,600px page of 343x257 photos.
- **Why it matters:** Heavy on data and slow to scan. Marie wants to skim names.
- **Fix:** Below `sm`, render a compact row instead of `ListingCard`: 88x88 thumb, category, title, location, price, with the trip button at the right. Use the same component as the map list. Or use `grid-cols-2` with shorter `aspect-[4/3]` cards.
- **Screenshots:** `live-explore-375-dark.png` and `live-explore-375-light.png` (8 parts).

**M10. Admin on phones: icon-only row actions, a cut-off table and a fake button**
- **Screen / viewport / theme:** Admin Listings and Overview. 375, both themes.
- **What's wrong:**
  - Each listing row has five icon-only buttons: open, star, image-off, eye-off, trash.
  - The Overview "Listings" table is cut off on the right ("Taken down" is clipped, "Needs fixes" is hidden) with no scroll hint.
  - The gold shield at the top right of the phone header looks tappable but does nothing.
  - "From the scraper, 24 h" wraps to "24 / h".
- **Fix:**
  - In `pages/admin/Listings.tsx`, on phones move secondary actions into a "More" menu (Feature on homepage, Remove photo, Take down, Delete) and keep only Edit visible.
  - In `pages/admin/Overview.tsx`, wrap the table in `overflow-x-auto` with a right-edge fade, or show it as stacked rows on phones.
  - Remove the decorative shield from `AdminFrame.tsx` line 163.
  - Rename the tile to "Scraped, last 24 hours".
- **Screenshots:** `adm-listings-375-light.png`, `adm-overview-375-light.png`.

### Polish

**M11. Search placeholder cut mid-word**
- **Where:** Landing and Home at 375.
- **What's wrong:** It reads "Search events, places, craf".
- **Fix:** In `components/SearchBar.tsx`, set the placeholder to "Search Rwanda" or "Events, places, crafts", or shorten it below `sm`.
- **Screenshots:** `live-landing-375-light.png`, `loc-home-top-375-light.png`.

**M12. Landing hero chips: "Near me" wraps alone onto a second line at 375**
- **Fix:** Use `grid grid-cols-2 gap-2` for the four chips on phones, or make them a horizontal scroll row.
- **Screenshot:** `live-landing-375-light.png`.

**M13. Month view: "today" looks exactly like keyboard focus**
- **Where:** `pages/Trip.tsx` line 553.
- **What's wrong:** `ring-2 ring-gold` on 14 Dec is indistinguishable from a focus ring.
- **Fix:** Use a small gold dot under the number (`after:` pseudo-element) plus sr-only "today". Keep rings for focus only.
- **Screenshots:** `loc-trip-month-375-light.png`, `loc-trip-month-1366-light.png`.

**M14. Share plan on a phone shows a raw, truncated URL field**
- **What's wrong:** It shows "http://127.0.0.1:4521/trip/shared/ux..." in the local copy, and the same pattern on live.
- **Fix:** In `SharePlan` (`pages/Trip.tsx`), make the primary button "Share link". It calls `navigator.share({ url })` when available, which opens WhatsApp and the other share targets; otherwise it copies. Add a secondary "Send on WhatsApp" link (`https://wa.me/?text=<url>`). Hide the input behind "Show link".
- **Screenshot:** `loc-trip-day-375-light.png` (p3).

**M15. Map page shows a Back arrow although Map is a bottom-nav tab**
- **Fix:** Drop `back` on `/map`. Tabs shouldn't have back arrows.
- **Screenshot:** `live-map-375-light.png`.

**M16. Tablet (820px): header and saved cards don't fit**
- **What's wrong:** The header nav wraps "My trip" and "Post a listing" onto two lines. Saved cards truncate to "Volc..." and "Aka..." because of `md:grid-cols-3`.
- **Fix:**
  - `SiteHeader.tsx`: add `whitespace-nowrap` to links, and show the full nav from `lg`, using the bottom nav until then. Or turn "Post a listing" into a compact gold button at `md`.
  - `Home.tsx`: change saved and bookings to `lg:grid-cols-3 md:grid-cols-2`.
- **Screenshot:** `loc-home-top-820-light.png`.

**What's fine on mobile:** the 6-item bottom nav fits at 360 with no clipped labels, and the active state is clear. The sticky listing action bar doesn't cover content (`pb-28`). The header and Back button are 64px high and readable. The theme menu fits.

---

## Broken (all viewports)

**B1. Privacy policy is live with template placeholders, and there's no contact anywhere**
- **Screen / viewport / theme:** /privacy (live), all viewports and themes.
- **What's wrong:**
  - The page shows "run by [company name, registration number, address]", "at [contact email]", "[hosting provider, AI provider, where data is stored]" and "for [period]" twice, plus "Version: December 2026 draft".
  - `CONTACT_EMAIL` is `""` (`lib/constants.ts` line 51), so the footer has no contact.
  - The suspended-account message says "Contact Epiphany" with no way to do it.
- **Why it matters:** This is the biggest trust hit on the site, and Rwanda's data protection law (Law N° 058/2021) expects a reachable controller. It looks like a demo.
- **Fix:** In `pages/Privacy.tsx` (lines 25, 67, 72, 76), fill every bracket. Tobi needs to supply: registered name "Epiphany", address, contact email, hosting (Vercel, Supabase region), AI provider (Groq) and retention periods. Set `CONTACT_EMAIL`. Until then, remove "draft" from the subtitle only once it's complete.
- **Screenshot:** `live-privacy-375-light.png` (p1, p2).

**B2. Listings without a photo render as blank grey boxes everywhere**
- **Screen / viewport / theme:** Every event today (none has a photo) and any listing whose image is still loading. Home rows, Featured carousel slide, listing hero (a 280px grey block on phones), trip thumbnails, Account, admin Review (a tall grey column). Both themes, all viewports.
- **Why it matters:** "Empty grey box" reads as broken. Events are a whole pillar, and all of them look broken right now.
- **Fix:** In `components/ListingImage.tsx`, replace the `bg-muted` div with a branded placeholder:
  - Navy panel `bg-navy` with the `rw-pattern` overlay.
  - The category icon (`CATEGORY_ICON[l.category]`) centred in gold at about 40px.
  - Below it, small white/80 text with the type ("Event", "Place", "For sale").
  - Pass `category` and `type` into the component.
  - On `ListingDetail`, when there's no image, don't render the 4:3 hero at all; show a 96px-high band instead.
  - Admin Review: shrink "No photo yet" to the image's aspect ratio, not the card's height.
- **Screenshots:** `loc-home-375-light.png` (p2), `loc-listing-ahaic-top-375-light.png`, `loc-listing-ahaic-360-light.png`, `loc-trip-day-375-light.png`, `adm-review-1366-light.png`.

**B3. Home ignores the admin's section order when a row is empty**
- **Screen / viewport / theme:** Landing / and /home, all viewports.
- **What's wrong:**
  - `DiscoverRows` renders `filled` rows first, then all empty ones in a separate block at the bottom. So "Places to go" (admin position 3) jumps above "Happening soon" (position 2).
  - Admin > Homepage shows a different order from what visitors see.
- **Why it matters:** It undermines the new homepage editor, and the empty event row becomes an afterthought.
- **Fix:** In `components/DiscoverRows.tsx`, render `rows` in position order. For an empty automatic row, render the compact invite (see C2) in its own slot instead of collecting it at the end. Keep "one invite per type".
- **Screenshots:** `live-landing-1366-light.png` (p1, p2), `adm-homepage-1366-light.png`.

**B4. No way to recover a forgotten password**
- **Screen / viewport / theme:** /login, all viewports.
- **What's wrong:** There's no "Forgot password?" link, and Google sign-in doesn't show on live (`googleSignInAvailable` is false).
- **Why it matters:** A returning user who forgets their password is locked out of their bookings and trip for good. Jean will forget.
- **Fix:** In `pages/Login.tsx`, add a "Forgot password?" text link under the password field. It sends a reset email through `supabase.auth.resetPasswordForEmail` and lands on a "Set a new password" screen. Turn Google on, or explain why it's off.
- **Screenshots:** `live-login-375-light.png`, `live-login-1366-light.png`.

---

## Confusing (all viewports)

**C1. "Add to my trip" on cards: unlabelled, and no state**
- **Screen / viewport / theme:** Cards on Landing, Home, Explore and Map. All viewports, both themes.
- **What's wrong:** A 44px calendar-plus circle sits on the photo with only a hover `title`, and it looks identical before and after adding.
- **Why it matters:** Most people won't guess "calendar plus = trip", and they can't see what's already planned.
- **Fix:** In `components/AddToTrip.tsx` (`AddToTripButton`):
  - Make it a labelled pill in the photo's top-right: `inline-flex h-11 items-center gap-1.5 rounded-full bg-background/90 px-3.5 text-sm font-semibold shadow backdrop-blur`, with `CalendarPlus` and the text "Trip". In the card footer the text can be "Add to trip".
  - When the listing is in the trip (`getMyTrip` items), show `Check` and "In trip" with `bg-gold text-gold-foreground`.
  - Keep the current aria-label and add `aria-pressed`.
- **Screenshots:** `live-landing-1366-light.png` (p1), `loc-home-375-light.png` (p2).

**C2. Empty rows on the visitor landing are big dashed "post here" boxes**
- **Screen / viewport / theme:** / (live), all viewports.
- **What's wrong:**
  - "No upcoming events listed yet" and "Nothing for sale yet" panels, each with a gold vendor CTA, are the 2nd and 3rd things a tourist sees.
  - /explore?type=event also shows time filters (Today, This weekend, Next 7 days) and 8 category chips over zero results.
- **Why it matters:** The site looks empty and aimed at sellers, the opposite of what Anna needs.
- **Fix:**
  - On Landing (signed out), skip empty rows entirely. Instead, after the last filled row, show one slim strip: `rounded-xl border bg-card p-4 flex items-center gap-3`, with text "Run events or sell crafts? Post for free." and a "Post a listing" link button.
  - On /home (signed in), keep an invite but make it one line, not a dashed panel.
  - On Explore, hide the time and category chip rows when the type has 0 results.
  - Change the empty-state icon from `SearchX` (looks like a failed search) to the type icon.
- **Screenshots:** `live-landing-1366-light.png` (p2), `live-landing-375-light.png` (p1, p2), `live-explore-event-1366-light.png`.

**C3. Signed-in Home puts the "carousel at the top" in the middle of the page**
- **Screen / viewport / theme:** /home, all viewports.
- **What's wrong:** The Featured carousel renders after Your bookings, Saved for later and the operator card. On phones it starts about 1,300px down. The admin option is literally labelled "Carousel at the top".
- **Fix:** In `pages/Home.tsx`, render the featured carousel straight after the shortcut tiles (export the hero from `DiscoverRows`, or add a `heroSlot` prop). Or rename the admin option to "Carousel (shown first)" and keep it first on the landing only.
- **Screenshots:** `loc-home-375-light.png` (p1), `loc-home-1366-light.png` (p1, p2).

**C4. The same listing repeats down the page**
- **Screen / viewport / theme:** /home.
- **What's wrong:** Kigali Genocide Memorial appears in the carousel, "Places to go" and "Remember and learn".
- **Fix:** In `DiscoverRows`, keep a `Set` of ids already shown (the carousel first, then rows in order). Automatic rows skip shown ids; picked rows keep theirs.
- **Screenshot:** `loc-home-375-light.png` (p2, p3).

**C5. Place page repeats itself and contradicts itself**
- **Screen / viewport / theme:** /listing/p-kgm, desktop and phone.
- **What's wrong:**
  - "Free entry. Book guided tours..." appears three times (side panel, fact grid, under the button).
  - "Check prices with the place" sits next to "Free entry".
  - There are three ways to get directions (fact link "Directions", panel "Get directions", "Open in Google Maps").
  - "Save for later" and "Add to my trip" are two separate lists with no explanation of the difference.
- **Fix:** In `pages/ListingDetail.tsx`:
  - Show the booking note once, in the facts.
  - When `bookingNote` mentions free entry, or `price === 0`, show "Free entry" instead of "Check prices with the place".
  - Keep one directions control in the panel and drop the fact-row link.
  - Long term, merge Save into Trip (saved = ideas without a day), since trip ideas already list saved places.
- **Screenshots:** `live-listing-kgm-1366-light.png` (p1), `live-listing-kgm-375-light.png`.

**C6. Shared trip page talks to the wrong person**
- **Screen / viewport / theme:** /trip/shared/<token>, both themes.
- **What's wrong:**
  - A friend opening the link sees the heading "My trip", and the header highlights "My trip".
  - For an unknown or mistyped link the copy says "This trip isn't shared any more", which assumes it once was.
- **Fix:** In `pages/SharedTrip.tsx`:
  - Title "Trip plan shared with you" (or "<First name>'s trip" if the owner opts in). Don't set the nav active on `/trip/shared`: change `SiteHeader` to `pathname === "/trip"`.
  - End with a CTA row: "Plan your own trip" (gold) and "Explore Rwanda".
  - Not-found copy: title "We can't open this trip", body "The link may be mistyped, or the person stopped sharing it."
- **Screenshots:** `loc-shared-1366-light.png`, `loc-shared-375-dark.png`, `live-shared-unknown-375-dark.png`.

**C7. Admin Listings: "Feature on homepage" has no state, and "Remove photo" is a mystery icon**
- **Screen / viewport / theme:** Admin > Listings, desktop and phone.
- **What's wrong:**
  - The star is outlined even when the listing is already in the carousel; you only find out from a toast ("Already in the carousel").
  - The `ImageOff` button has an aria-label but no visible label or tooltip.
- **Fix:** In `pages/admin/Listings.tsx`:
  - When the id is in any featured section, show a filled gold star with "Featured" (`fill-current text-gold`). Clicking it offers "Remove from homepage".
  - Give Remove photo `title="Remove photo"` and a text label at `xl`.
- **Screenshots:** `adm-listings-1366-light.png`, `adm-listings-featured-toast-375-light.png`.

**C8. Homepage editor copy and states**
- **Screen / viewport / theme:** Admin > Homepage, both viewports.
- **What's wrong:**
  - Places and items rows read "soonest first" (they have no dates).
  - The Order option is cut off: "Soonest first (nearest first for places and it...".
  - A pending listing in a pick list is labelled "Deleted listing".
  - Rows don't say when they're currently empty for visitors.
  - Cancel and Save fall below the fold at 768px high.
- **Fix:** In `pages/admin/Homepage.tsx`:
  - Sort labels by type: "Soonest first" for events, "Newest first" or "Nearest first" for places and items. Use a short option text plus help text under the select.
  - Line 309: look the id up in all listings and show the real title with its status ("Waiting for review: hidden on the home page"). Only say "Deleted" when the listing really doesn't exist.
  - Add a muted badge "Empty now: visitors see an invite" or "Empty now: hidden".
  - Make the dialog footer sticky: `sticky bottom-0 bg-card border-t pt-3`.
- **Screenshots:** `adm-homepage-1366-light.png`, `adm-homepage-edit-featured-1366-light.png`, `adm-homepage-add-1366-light.png`.

**C9. Review cards repeat the same blockers three times, and the disabled Approve looks enabled**
- **Screen / viewport / theme:** Admin > Review, both viewports and themes.
- **What's wrong:**
  - Blockers appear in "Before it can go live", again in red "Can't approve yet: ...", and again in "Only the photo is missing".
  - The red sentence is built by lowercasing and joining rules, so it reads "...the date is in the past. events must be upcoming." (`pages/admin/Review.tsx` line 84).
  - "Only the photo is missing" shows next to "Needs checking" items (midnight start time, missing price).
  - There are two edit buttons ("Edit and add photo" and "Open in editor").
  - A past event (PFL Africa, 12 Dec) can only be "Rejected".
  - Disabled Approve is pale gold (light) or olive (dark) and looks clickable.
- **Fix:**
  - Keep only the "Before it can go live" list. Remove the red sentence and use `aria-describedby` on Approve pointing at that list.
  - Show "Only the photo is missing" only when there are no `flags`.
  - One "Edit" button.
  - For past events add "Archive (it's over)" as the primary action.
  - Disabled Approve: `disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100` with a lock icon.
- **Screenshots:** `adm-review-1366-light.png`, `adm-review-1366-dark.png`, `adm-review-375-light.png`.

**C10. Analytics numbers and labels**
- **Screen / viewport / theme:** Admin > Analytics and the drill-down.
- **What's wrong:**
  - "Visitors" is larger than "Views" (120 vs 54) because visitors counts every event kind. The helper text "Different browsers, per listing, added up" doesn't explain it.
  - The referrer shows the raw key "home".
  - Table rows don't look clickable.
  - "Show as table" looks like plain text.
- **Fix:**
  - Count visitors from `view` events only, or rename to "People who did anything".
  - Map referrer keys to words ("Home page", "Explore", "Search", "Shared link").
  - Add a `ChevronRight` and hover state to rows, with the whole row as a link.
  - Style "Show as table" as `variant="outline" size="sm"`.
- **Screenshots:** `adm-analytics-1366-light.png`, `adm-analytics-kgm-1366-light.png`.

**C11. Operator stats use jargon**
- **Screen / viewport / theme:** /account, My listings.
- **What's wrong:** "Last 30 days: 9 views, 18 clicks".
- **Why it matters:** Jean won't know what a "click" is.
- **Fix:** In `pages/Account.tsx`, write "Seen 9 times. 18 taps on Order, WhatsApp or Directions (last 30 days)".
- **Screenshot:** `loc-account-375-light.png` (p1, p2).

---

## Polish

**P1. Footer has no My trip link**
- **Fix:** In `components/SiteFooter.tsx`, Explore column, add `{ to: "/trip", label: "My trip" }` after Map.

**P2. Theme controls**
- **What's wrong:**
  - The header theme menu stays dark navy in light mode (it renders inside the `.dark` header island), and the selected option is only slightly darker than the menu, with no check mark.
  - The admin sidebar theme control is `grid-cols-3` with two options, a leftover from removing "System", so there's an empty third column.
- **Fix:**
  - Render the menu panel with `className="light"` when theme is light, or portal it out of the header.
  - Add a `Check` icon on the chosen option.
  - In `components/ThemeToggle.tsx` (`ThemeChoices`), change `grid-cols-3` to `grid-cols-2`.
- **Screenshots:** `loc-theme-menu-375-light.png`, `adm-overview-1366-light.png`, `adm-phone-menu-375-light.png`.

**P3. Logo turns brown in light mode**
- **What's wrong:** The footer and admin logo mark use `text-gold`, which maps to the dark `--gold-ink` in light mode.
- **Fix:** In `components/Logo.tsx`, use `fill-[hsl(var(--gold))]` or `text-[hsl(var(--gold))]` for the mark. The logo is a fill, not text.
- **Screenshots:** `live-landing-1366-light.png` (p3), `adm-overview-1366-light.png`.

**P4. Card noise**
- **What's wrong:** "Added by Epiphany" with a shield is on every card (10 times per row). Events show "Found on the web".
- **Fix:** Show the footer line only for operator listings ("By ..."). For scraped listings show the source domain ("From ahaic.org"), which is a real trust signal. Also reserve two lines for titles (`min-h-[2.75rem]`) so location lines align across a row.

**P5. Add to trip dialog**
- **What's wrong:**
  - Picking an event outside the trip dates defaults silently to that date ("Sun, 28 Feb") with no warning.
  - The title says "Add to my trip" but the button says "Add to trip".
- **Fix:** Show a muted line "Outside your trip dates (26 to 30 Dec)" under the select when that's the case. Use "Add to my trip" for both.
- **Screenshot:** `loc-addtrip-dialog-event-375-light.png`.

**P6. My trip details**
- **What's wrong:**
  - The dates inputs stretch to about 540px each on desktop.
  - The disabled "Save dates" button looks dead.
  - Time inputs show "10:00 AM" while stop lines show "10:00".
  - Both tabs use the same `CalendarDays` icon.
  - The active tab (light `bg-background` on a light track) barely stands out.
  - The header subtitle "Times are Kigali time (CAT, UTC+2)" is jargon for a hero line.
- **Fix:**
  - Use `sm:grid-cols-[14rem_14rem_auto]`.
  - Hide Save until something changes.
  - Use `List` / `CalendarDays` icons for the two tabs.
  - Active tab: `data-[state=active]:bg-card data-[state=active]:shadow`.
  - Move the time note to small text near the times: "All times are Kigali time."
- **Screenshots:** `loc-trip-day-1366-light.png`, `live-trip-1366-dark.png`.

**P7. Home grid gaps**
- **What's wrong:** Your bookings and Saved use `md:grid-cols-3` with two items, which leaves a hole and pushes "See all bookings" far right.
- **Fix:** Use `md:grid-cols-2` when there are fewer than 3 items.
- **Screenshot:** `loc-home-1366-light.png` (p1).

**P8. Switch colours**
- **What's wrong:** Switches are blue in the Homepage editor but gold in the Scraper. The Scraper also says "AI (Grok)" in source notes but "Groq" in settings, and uses "JSON-LD" and "Supabase" in admin copy.
- **Fix:** Pick one switch colour (gold, the accent). Use one AI name. Replace the jargon with "doesn't publish structured event data" and "saved in the database".
- **Screenshots:** `adm-scraper-1366-light.png`, `adm-homepage-1366-light.png`.

**P9. Header nav**
- **What's wrong:** On /explore with no type, nothing is highlighted, and the header has no "Explore" item although the bottom nav does.
- **Fix:** Highlight "Events / Places / Shop" based on type, or add an "Explore" item.

**P10. Operator band secondary CTA**
- **What's wrong:** "How we use your data" is an odd partner for "Post a listing".
- **Fix:** Use "See how it works" (link to `/account/operator`), and link privacy in the small print.
- **Screenshot:** `live-landing-1366-light.png` (p3).

**P11. Screen readers lose card details**
- **What's wrong:** Card link `aria-label` (`ListingCard.tsx`) replaces all inner text, so the date, price and category aren't announced.
- **Fix:** Remove `aria-label` and let the content speak, or include date and price in it.

**P12. Admin Listings select circles look like radio buttons**
- **Fix:** Use square `Checkbox` (`components/ui/checkbox.tsx`) for multi-select.
- **Screenshot:** `adm-listings-1366-light.png`.

**P13. Language**
- **What's wrong:** No Kinyarwanda or French option anywhere.
- **Fix:** Not a quick fix, but worth flagging for Marie and Jean. Start with a language switch in Account and the footer, and translate the bottom nav, buttons and empty states first.

---

## Counts

| Section | Broken | Confusing | Polish | Total |
|---|---|---|---|---|
| Mobile | 4 (M1 to M4) | 6 (M5 to M10) | 6 (M11 to M16) | 16 |
| All viewports | 4 (B1 to B4) | 11 (C1 to C11) | 13 (P1 to P13) | 28 |
| **Total** | **8** | **17** | **19** | **44** |

Dark mode held up well: no dark-only contrast failures were found, apart from the olive disabled Approve (C9). Most theme problems are light-mode ones (P2, P3).
