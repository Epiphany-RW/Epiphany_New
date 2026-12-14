# New scrape sources: summary (checked 14 Dec 2026)

Full details, robots/terms evidence and the rejected list are in `scrape-sources-research.json` next to this file. Nothing has been switched on.

## Counts
- **10 verified event sources.** All are server-rendered and allowed by robots. None of their terms forbids automated access.
  - 8 have a dated upcoming event after 14 Dec 2026.
  - 2 (Mashariki, Mountain Gorilla Rally) qualify only as reliable yearly events. Their pages still show the 2026 edition.
- **3 shop sources:** Kivu Noir Coffee, Gorilla's Coffee and Rwanda Mountain Tea. Each **needs the maker's OK before switching on**.
- **25 rejected candidates**, each with its reason.

## Top 5 to switch on first
1. **kigali-peace-marathon** (kigalimarathon.org): 12–13 June 2027 in Kigali. A big public event, with a clean WordPress page and no terms page.
2. **ahaic-2027** (ahaic.org): 28 Feb – 3 Mar 2027 at the Kigali Convention Centre. Robots allows everything, and the terms say nothing against automated access.
3. **inclusive-fintech-forum** (gftn.co): 16–18 Mar 2027 in Kigali. The page lists forums worldwide, so keep only the Rwanda items.
4. **eapce-2027** (eapce.eac.int): 9–11 Mar 2027 in Kigali. Run by a public body (the EAC).
5. **ultra-x-rwanda** (ultra-x.co): 4–5 Dec 2027 in Musanze/Burera. It covers a region outside Kigali. Switch it on with **imagesAllowed:false**, because its terms reserve its photos.

Next in line:
- uok-icgsd-2027: 8–11 Mar 2027 at the Kigali Serena.
- kgm-ubumuntu-2027: 12–18 Jul 2027. Use the news-post URL, not kgm.rw/events, which is stale.
- rwanda-impact-marathon: 14–20 Jun 2027 in southern Rwanda. Priced in USD.
- mashariki-film-festival and mountain-gorilla-rally: they will show the 2027 dates once posted.

## Flags
- **Gorilla's Coffee's pages contain hidden spam links.** The site may be compromised. Partnerships could mention it when they reach out.
- **Good events that need adding by hand rather than scraping:**
  - ICCA Congress, 24–27 Oct 2027 in Kigali. Its terms bar commercial reproduction.
  - FIBA AfroCan, 2–11 Jul 2027 at BK Arena. FIBA's terms bar reproduction without permission.
  - BAL Nile Conference, 23 Apr – 2 May 2027 at BK Arena. Same FIBA terms issue, and bal.nba.com loads with JavaScript.
- **Rwanda Mountain Tea shows prices in USD only.** Ask the maker for RWF prices rather than converting them ourselves.
- **Still not covered:**
  - No verified source found for Rubavu, Huye or Nyungwe events. Rwanda Impact Marathon is the closest (southern Rwanda).
  - No source found for Kigali music or comedy venues. Those venues post on Instagram, not on their own websites.
