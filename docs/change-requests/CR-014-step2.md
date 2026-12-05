# CR-014 step 2: Data rules (side, localities, prices and areas, labels, life curve, Other opportunities, file layouts)

Status: **APPROVED 2026-12-04** (owner replied `APPROVED: CR-014 step 2`; S2-1 to S2-6 as recommended). Work stays local; nothing is committed.
Parent: [CR-014](CR-014.md) (approved 2026-12-03). Brief step 2 (§21.2): sections 13, 15.1, 15.5 to 15.8, 16.
Owner tests: T3 to T8, T16 to T26.

When approved, this one approval re-approves Stages 2, 3 and 4 for these changes only, as for step 1.

## A. What I found in your current master file (header and counts only; no names or numbers were read)
- `crm_master.xlsx` (Real Estate Sales Ops folder): sheet Leads, **3,429 rows, 97 columns**. The brief quotes 3,317
  rows; the file has grown since. The 97 columns are the 89 intake already reads plus 8 new ones: `groups_seen`,
  `senders_seen`, `source_time`, `floor_number`, `floor_band`, `parking_count`, `mandate`, `is_forwarded`.
- `side`: Supply 3,184 · Demand 102 · None 119 · blank 24. `review_reason` says "side defaulted to Supply" on 887 rows.
- `record_scope`: Property 3,208 · Market Signal 60 · Market Participant 59 · Business 55 · Equipment 24 · Capital 23.

## B. Decisions the owner must make first

| # | Question | My recommendation |
|---|---|---|
| S2-1 | **The tests' numbers.** T3 expects 3,317 rows and T8 expects 1,041 Unsure. Your file now has 3,429 rows. | Test with the current file and report the numbers seen next to each test, as brief §21.3 rule 5 asks. |
| S2-2 | **Side when the file has a side column (T8).** | Use the file's side (Source = File), except rows the extractor defaulted to Supply and rows with side None or blank: those are **Unsure**. The text rules (§15.1 steps 3 to 5) run only for files without a side column (T7). |
| S2-3 | **Where an Unsure property row lives.** Today a row with no side waits in Review and is not a record, so it can't be called or seen in the Inbox. | Every Unsure property row becomes a record in the Inbox with side Unsure. Until someone sets the side it is **not matched, not listed** and stays out of Calls, unless added by hand. |
| S2-4 | **Life curve thresholds.** The brief's tables (§15.6) differ from the approved ones, and Demand gets its own clock. | Adopt the brief's tables as the new defaults, editable in Settings → Life curve (that tab already exists per category). Existing records restart on the new thresholds the next night. |
| S2-5 | **Locality list.** §15.5 needs variants (Andheri W, Andheri (W), Parla East → Vile Parle East). | Keep the hierarchy records already has and add a variant table seeded with the common Mumbai spellings. Variants no one has seen go to Review with the raw text kept, and the locality shows **Unclear**. Never guess. |
| S2-6 | **The 38-column daily CSV (§16.1).** No test uses it and I don't have a sample. | Ship it as a built-in mapping template, applied when the header matches. The full "any file" smart import stays in step 9. |

## C. What changes for the user (PRD delta)

**Side (§15.1).** Each record stores side and side source (File, Rule, User). A user's choice is never overwritten by a
re-upload. "side_defaulted" disappears everywhere. The text rules: demand words (WANTED, REQUIRED, LOOKING FOR, WANT TO
BUY/RENT, NEEDED, REQUIREMENT) → Demand; supply words (FOR SALE, FOR RENT, ON RENT, FOR/ON LEASE, AVAILABLE, AVL,
OUTRIGHT, LEAVE & LICENSE, SOLE/EXCLUSIVE MANDATE) or a Sale/Lease deal with no demand word → Supply; else Unsure.
`transaction_type` or `investment_type` Acquisition → Demand.

**Localities (§15.5).** One clean name per variant; several localities separated by "/" keep all, the first shown and
the rest as "+N"; "Mumbai" alone → Unclear with a Flag; the original text is kept; outside MMR (Mumbai, Thane, Navi
Mumbai, Kalyan, Bhiwandi, Mira Road, Vasai Virar, Panvel) → Other opportunities.

**Prices and areas (§15.8).** The parser reads: 6.85 Cr / crore, 99 lacs / lakh / L, Nego → Negotiable, "starting @1.2
cr onwards" → minimum + tag Starting price, "5to10cr" → min/max, a unit given once applies to the whole list, "@22,000
per sq.ft" → rate per sq ft, "95K OBO" → rent + Negotiable, "Rs 5" cut off → blank + Flag Price truncated, "~1.40 cr" →
number + Flag when the notes say uncertain; area units ca/Cpt/C → Carpet, sft/sq.ft → sq ft, sq yd / acre / gunta → sq ft
with the original kept. Used when the file gives text but no number, and on the record screen.

**Labels (§15.7).** On screen: Resale (Sale + Secondary), New project (Sale + Primary), Lease or Rent; segments
Residential, Commercial, Industrial, Land; tags Auction and Tenanted instead of deal types; Sale/JV, Partnership and
Investment rows move to Other opportunities. Stored values stay as the vocabulary defines them.

**Flags.** Extraction confidence under 0.8, phone garbled or short (Phone incomplete, not used to link people), price
truncated, location unclear, same phone on a record with a different locality, transaction_type and investment_type
disagreeing. The extractor notes show as the Flag's hover text.

**Life curve (§15.6).** New default thresholds per side and category (tables in the brief); a record never called counts
from its first sighting; reposts update Last seen only.

**Other opportunities (§13).** Rows go there when `listing_category`/`record_scope` is JointVenture, BusinessSale or an
e-auction, `investment_type` is Investor Required or Equity, a business type or sector is set, or the location is
outside MMR. The screen is the Inbox table without Config, with Business or sector and Region columns, sub tabs
Business desk, Capital desk, Equipment, Network, Watchlist, Other regions, and a bulk bar of Mark as Supply, Mark as
Demand, **Move to Mumbai scope**, Download Excel. No List buttons, no matching, never in Calls or the Inbox tiles.

**Upload (§16).** The 97-column master file and the 38-column daily layout are recognised by their headers. A row needs
at least one of phone, WhatsApp, email or raw text. "Unknown" is never stored as a value. Every original cell is kept.

## D. Contract and design changes

| Service | Change | Kind |
|---|---|---|
| intake | Accept the 97-column header (8 new optional columns, stored and passed on). Built-in 38-column template. Side rules when no side column; `sideSource` on each classified row; no `side_defaulted` for new uploads (the code stays readable for old rows). Price/area text parser behind `POST /v1/parse` and the row pipeline. New row flags. | additive |
| records | `side_source` (File, Rule, User) and side Unsure on offers/demands (migration, expand only); Unsure rows become records instead of waiting unrouted; Unsure excluded from matching and listing through the facts events (`sideConfirmed: false`). Locality variant table + `Unclear`; multi-locality kept. `POST /v1/inbox/bulk` gains `moveToScope`; `GET /v1/inbox?scope=other` gains Region and Business columns and a `desk` filter. Fields: negotiable, starting price tag, rate per sq ft, tags Auction/Tenanted, flags. | additive |
| events | `offer.created/updated.v1` and `demand.created/updated.v1` gain `sideConfirmed` and `tags`; `rows.classified.v1` gains `sideSource`. | additive |
| crm-engine, listings | Skip records with `sideConfirmed: false` (no matches, no listing) until confirmed. | behaviour |
| journeys | New default life-curve thresholds per side and category (settings migration); Unsure records not ranked except by hand. | data + behaviour |
| web | Other opportunities screen (§13.3, §13.5), labels of §15.7, Flag texts, Move to Mumbai scope. | UI |

## E. Build order (tasks S2-01 … S2-08, added to docs/05-tasks.md)
1. S2-01 Contracts, PRD delta, events. 2. S2-02 intake: 97 columns, 38-column template, side rules, parser, flags.
3. S2-03 records: side source, Unsure records, locality variants, fields, Move to scope. 4. S2-04 crm-engine and listings
skip unconfirmed sides. 5. S2-05 journeys thresholds and Unsure ranking. 6. S2-06 web Other opportunities, labels,
flags. 7. S2-07 load the master file locally and run T3 to T8, T16 to T26, reporting each number seen. 8. S2-08 docs.

## F. Assumptions
- Rows already in the pilot keep their current side until re-uploaded or changed by a user. Their "side_defaulted"
  flag already shows as Unsure (step 1).
- "Within 3% area / 5% price" repost rules and splitting are step 3, not here.
- The locality variant seed covers the spellings seen in your file. New ones are added in Settings → Micromarkets (alias field).

## Approval
Reply with exactly `APPROVED: CR-014 step 2`, and answer S2-1 to S2-6 (or say "as recommended").

## Additions confirmed by the owner during the build (2026-12-04)
- Offer facts events carry `firstSeenDate` (additive); journeys starts the life curve clock of a record never confirmed from it (brief §15.6).
- records job `republish-offer-facts` (on demand) re-sends current offer facts once, for the back fill.
- Launch area gains Vasai Virar (brief §15.5 MMR list). Area unit Hectare added to the controlled list (107,639 sq ft).

