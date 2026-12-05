# CR-014 step 6: Matches, Dashboards, Review

Status: **APPROVED 2026-12-05** (owner replied `APPROVED: CR-014 step 6`; S6-1 to S6-10 as recommended). **Built 2026-12-05** (S6-01 to S6-09; owner tests in STATUS). Work stays local; nothing is committed.
Parent: [CR-014](CR-014.md) (approved 2026-12-03). Brief step 6 (§21.2): sections 10, 12, 15.4. Owner tests: T44, T45, T46.

When approved, this one approval re-approves Stages 2, 3 and 4 for these changes only, as for steps 1 to 5.

## A. What the build does today (read from the code, 2026-12-05)

| Area | Today | Gap |
|---|---|---|
| Matches screen (§10.3) | The sidebar item opens the Inbox sorted by the number of open matches. There is no table of matches. A record's own Matches tab (crm-engine card) lists its matches with Confirm and Reject. | No table with one row per match (Score, Demand, Supply, Why it fits, Reconfirm tag, Actions). No cross-record list endpoint: crm-engine lists matches only per demand or per offer. |
| Matching (§10.1, §10.2) | Hard filters (side, deal type, segment, locality hierarchy, BHK ±1, area tolerance, timing) and the nightly rescore at 03:00 IST exist; Find matches in the Inbox bulk bar runs them on demand; `readyToMatch` follows §14.4. | The default weights are micromarket 25, price 25, area 20, BHK 10, timing 10, furnishing 10. The brief says locality 40, price 40, area 10, timing 10 (decision Q8), editable in Settings (the Weights tab already edits them). |
| Not a match (§10.4) | `POST /v1/matches/{id}/reject` takes ten reason codes; the pair is excluded and never returns. | The brief's short list is price, area, locality, timing, other. |
| Top five (§10.5) | The Matches tab on a record lists up to 25 matches. | Top five by score. |
| Closing (§10.7) | Matches of a Closed or Inactive offer close with "leased to another client" or "sold to another client", and the demands return to matching. | Done (step 5 added the owner notice). |
| Dashboards (§12) | Four insight dashboards (demand queues, supply queues, scopes, quality) with a period preset (today, this week, this month) and drill-down plans. | Not the four blocks of the brief (Stock, Listings, Pipeline, Data health); no change against the previous period; no "Updated X min ago" or Stale tag; no funnel strip; no Source quality table. |
| Rejected rows (§12.4) | The Rejected rows list and its download exist (step 2). | A tile in Data health that opens it. |
| Other opportunities (T46) | Built in step 2 (sub tabs of §13.5, no List buttons). | Only re-tested here. |
| Review (§15.4) | Review shows cards grouped by reason (intake review items and records' duplicate candidates), with Select all shown and Resolve. | The brief wants the Inbox table with a checkbox on each row, the five groups in a fixed priority order, and four bulk buttons (Apply suggestion, Mark as Supply, Mark as Demand, Not a real record) that work on 100 rows at once. |

## B. Decisions the owner must make first

| # | Question | My recommendation |
|---|---|---|
| S6-1 | **Match weights.** Brief: locality 40, price 40, area 10, timing 10. Built: six factors. | Adopt the brief. BHK stays a hard filter (±1, CR-011) and furnishing becomes a note on the match, both with weight 0. The Settings Weights tab keeps editing them. Every existing match is rescored once, so scores change. |
| S6-2 | **Where the Matches table comes from.** It needs phones and names (records owns them) and both records' facts. | records serves `GET /v1/matches`, built from its own copy of the match events (score, status, flags come in the events) and both records' facts. It writes the "Why it fits" sentence. Confirm, Not a match and the Find matches button still call crm-engine. |
| S6-3 | **Not a match reasons.** The brief has five, the contract ten. | Show the brief's five. Price sends `too_expensive`, locality `wrong_location`, timing `timing`, other `other`; Area asks one more click (Too small or Too large). No contract change. |
| S6-4 | **Who sees Matches.** | As approved: all staff roles read; only Demand agents, Managers and Admins confirm or reject (today's crm-engine roles). Nothing is ever sent to a client from this screen. |
| S6-5 | **Dashboards: where the numbers come from, and how fresh.** The brief wants no number older than an hour. | insight keeps the event-fed projections and adds the new tiles; each block shows when its newest event was applied. Over 60 minutes old shows a grey Stale tag. "Change against the previous period" is computed from the same projections for the preceding period. |
| S6-6 | **Source quality needs the newspaper on every record.** Facts carry only the source type (Channel, Digi, Direct). | Add `sourceName` (the newspaper or channel name) to the offer and demand facts (additive, no PII). The table then counts rows uploaded, ready to list, with an enquiry and reaching a call, per paper. |
| S6-7 | **Commission and the funnel's later stages.** Commission tiles are §31.8 (step 11). Proposal, Site visit and Deal screens are step 11. | Step 6 shows Calls, Matches, Proposals shared, Site visits, In process and Deals closed (count and value) from what journeys already records. The commission tiles and any figure that needs the step 11 screens show "Step 11" until then. |
| S6-8 | **The two links at the top right (§12.5).** Activity log is step 9, Market data step 10. | Show both links now, greyed with "Built in step 9" and "Built in step 10". |
| S6-9 | **Review is the Inbox table.** | Review becomes the Inbox table preset to records that need a decision, in the five-group order of §15.4, with a checkbox on every row and the four bulk buttons. Rows are records; intake review items and records' duplicate candidates show as the row's reason. Records with no next call date and no signal, and records given the fallback category, join in step 10 (§30.3, §30.6). |
| S6-10 | **Apply suggestion on duplicates.** It would merge 100 record pairs at once. | Apply suggestion merges only pairs the system rates high; the rest are listed for one-by-one decision. Every bulk apply shows a count first ("Merge 37 pairs?") and the merge can be undone from the History tab for 24 hours. If merges cannot be undone today, I will say so in the build report before enabling it. |

## C. What changes for the user (PRD delta)

**Matches (§10).**
- Table, one row per match: Score (0 to 100 with a bar), Demand (name, locality wanted, config, budget, phone with Dial and WhatsApp), Supply (locality, config, area, price, advertiser, phone with Dial and WhatsApp), Why it fits ("Same locality, 3BHK, price 6.85 Cr is within the 7 Cr budget"), a Reconfirm tag when the supply is Stale, and Confirm match, Not a match, Call demand, Call supply.
- Sorted by score; filters Suggested, Confirmed, Bundles. A one-demand-many-supplies bundle shows as one row with its supplies.
- Not a match asks the reason (five buttons) and the pair never returns (T44).
- A record's Matches tab shows its top five by score.
- Weights per S6-1.

**Dashboards (§12).** One page, four blocks, top to bottom.
- Period switch Today, This week, This month (default This week); every number respects it except Stock (current total). Each tile shows its number, "+312 vs last week" and opens its filtered list (Inbox, Calls, Listings or Matches).
- Each block shows "Updated X min ago"; older than an hour shows a grey Stale tag (T45).
- **Stock:** supply and demand records split Residential, Commercial, Industrial, Land; segment by deal type grids; life curve Fresh, Ageing, Stale, Expired for each side (no "Not set"); Other opportunities count.
- **Listings:** live on the website (Anonymous, With details); enquiries received in the period; enquiries not yet called with the oldest wait; Verified share; listings taken down with reasons.
- **Pipeline:** calls made and the confirmed rate; matches found and confirmed; proposals shared; site visits done and planned this week; deals in process with how many have an overdue follow-up; deals closed (count and value); the funnel strip Records, Called, Matched, Proposal, Site visit, In process, Closed.
- **Data health:** files uploaded and days since the last upload per source; rows accepted, rejected and needing review with reasons; the Rejected rows tile (opens the list with its download, rule 12.4); duplicates linked; completeness (share of supply and of demand with 8 or more filled, average score of records called this week); the Source quality table per newspaper (S6-6).
- Top right: links to Activity log and Market data, greyed until steps 9 and 10.

**Review (§15.4).**
- The Inbox table with a checkbox on each row; the five groups in order: possible duplicates involving a listed record; Unsure side with a phone and a price; other possible duplicates; other Unsure side; contact detail found in text.
- Bulk bar: Apply suggestion, Mark as Supply, Mark as Demand, Not a real record, each working on 100 selected rows at once, with a count shown before it runs (S6-10).
- Review never blocks calls or listing.

## D. Contract and design changes

| Service | Change | Kind |
|---|---|---|
| crm-engine | Default weights per S6-1 and a one-time full rescore on the next run; the weights document gains furnishing and BHK at 0. No new endpoint. | behaviour |
| records | New `GET /v1/matches` (cursor paged; filters status, bundle, demandId, offerId; sort score) from the match events it already consumes, extended with `score`, `status`, `flags`, `reconfirm`, and a generated `whyItFits`. Offer and demand facts gain `sourceName`. New `GET /v1/inbox` filter `review=true` and sort `review` for the Review screen; `POST /v1/inbox/bulk` gains `markNotReal` and `applySuggestion` (up to 100 ids). | additive |
| intake | `POST /v1/review-items/bulk-resolve` accepts up to 100 ids with the action `apply_suggestion` (limit confirmed in the build; raised if lower). | additive |
| insight | New dashboard `GET /v1/dashboards/overview?period=` returning the four blocks with `changeVsPrevious`, `computedAt` and `stale`; tiles for Listings, Pipeline funnel and Data health come from events already consumed plus `sourceName`; Source quality table. The four old dashboards stay for the chat answers. | additive |
| web | Matches screen (table, Not a match reasons, top five on the record); Dashboards page (period switch, four blocks, Stale tags, links); Review as the Inbox preset with the bulk bar; gateway routes `/v1/matches` and `/v1/dashboards/overview`. | UI |
| events | `offer.created/updated` and `demand.created/updated` facts add `sourceName` (additive). | additive |

## D2. Deviations decided while writing the contracts (2026-12-05)
- **The Matches table is `GET /v1/match-list`, not `GET /v1/matches`.** `/v1/matches` is crm-engine's prefix at the gateway (confirm, reject, explanation); a second owner under the same prefix would be ambiguous. The records route is added before it.
- **intake needs no contract change.** `POST /v1/review-items/bulk-resolve` already takes up to 100 items. Apply suggestion in Review works on records (the Inbox table), so it is `POST /v1/inbox/bulk` with `applySuggestion` and `markNotReal`. S6-05 shrinks to confirming the limit.
- **New event `offer.privacy_blocked.v1` (listings to records).** Step 4 promised that a record blocked by the privacy scan lands in Review as "Contact detail found in text"; today only the skip message exists. The event lets records flag the offer (review group 5). records also consumes `match.flagged.v1` now, so the Reconfirm tag and flags on the table stay current.
- **The default weights keep BHK at 0.05, not 0.** At 0 the exact BHK no longer ranks ahead of a ±1 BHK (CR-011, approved). The four brief weights stay 40, 40, 10, 10 in proportion; scores move by about a point. Tell me if you want exactly 0 and a different way to keep exact BHK first.
- **The funnel counts demand records.** Records, Called, Matched, Proposal, Site visit, In process and Closed are all counted on demand records so the strip reads as one funnel; Called is any logged call.
- **Review's "Contact detail found in text" needed a new event** (`offer.privacy_blocked.v1`), because step 4 only returned it as a skip message.
- Overview tiles carry `previousValue`, `changeVsPrevious`, `note` and `link` (additive on the existing Tile).

## E. Build order (tasks S6-01 … S6-09, added to docs/05-tasks.md)
1. S6-01 Contracts, events, PRD delta.
2. S6-02 crm-engine: weights and rescore.
3. S6-03 records: `GET /v1/matches`, `whyItFits`, `sourceName`, Review filter and bulk.
4. S6-04 insight: overview dashboard (Stock, Listings, Pipeline, Data health, Source quality).
5. S6-05 intake: bulk-resolve limit and action.
6. S6-06 web: Matches screen and top five.
7. S6-07 web: Dashboards page.
8. S6-08 web: Review screen.
9. S6-09 Owner tests T44 to T46 on the master file; docs and tester guide.

Estimated build time: about 3 days (Dashboards and Matches are the larger parts).

## F. Assumptions
- The 1,722 rejected rows of the earlier file are an example; the Rejected rows tile shows whatever the loaded file rejected.
- "Called" in the funnel means at least one logged call with any outcome; "Matched" means at least one Confirmed match; the Proposal, Site visit and In process stages count records that reached them through journeys' existing screens.
- Enquiries not yet called counts listed records with an enquiry and no call since (the Inbox tile's rule).
- Anonymous demand posts (§11.5) are step 7; Contacts and Lists are step 8, so the Call demand and Call supply buttons open the record screens, not a contact card.
- Matching still never contacts anyone by itself.

## Approval
Reply with exactly `APPROVED: CR-014 step 6`, and answer S6-1 to S6-10 (or say "as recommended").
