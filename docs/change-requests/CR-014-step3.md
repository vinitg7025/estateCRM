# CR-014 step 3: Splitting, people and duplicates, completeness score, Quick add

Status: **APPROVED 2026-12-04** (owner replied `APPROVED: CR-014 step 3`; S3-1 to S3-6 as recommended). Work stays local; nothing is committed.
Parent: [CR-014](CR-014.md) (approved 2026-12-03). Brief step 3 (§21.2): sections 15.2, 15.3, 14, 9.
Owner tests: T9 to T15, T41 to T43.

When approved, this one approval re-approves Stages 2, 3 and 4 for these changes only, as for steps 1 and 2.

## A. What your master file and the current build already do (checked on the local copy, 3,429 rows)

| Test | Today | Gap |
|---|---|---|
| T9, T10, T11 | Pass. Your extractor already splits these ads (parent ID plus "1 of 3"), and the CRM keeps the split. | None for the master file. A file without parent IDs (the 38-column CSV, a thin file) is never split. |
| T12 | 3BHK 5 to 10 Cr and 4BHK 26 to 30 Cr are right; c7ffa4fd7b4b has no price. | Its text "12to15" has no unit; it must take Cr from its sibling rows. |
| T13 | One property, 1 to 5 BHK, no price. | Tag Broker advert missing. |
| T14 | Pass: one person, 5 records. | None. |
| T15 | One person, all 18 records. | Only the contact name is kept; the company name Highrise Estates is lost. |
| T41, T42 | Quick add is three steps (phone, existing client, form). Add another opens Quick add with the phone filled. | Not one page; no side choice on the page; no Save and add another or Save and open; no duplicate check on the property. |
| T43 | The Inbox Complete column is blank; the record screen counts the fields it shows, not the 10 core fields. | No stored score, no bands. |
| P4 to P9 | Duplicates are scored (building, area, price, phone) and doubtful pairs go to Review; merges can be undone. | The exact repost rule (phone + locality + config, area within 3%, price within 5%) is missing; so are the 90% text rule and the "suppressed duplicate" flag. |

## B. Decisions the owner must make first

| # | Question | My recommendation |
|---|---|---|
| S3-1 | **Who splits ads.** Your extractor splits the master file already. | Keep the file's split whenever it has parent IDs. For rows without them, the CRM splits only the clear cases of §15.2 (a list of configs, localities or units, each with its own price or area). When it is not sure, it keeps one record and adds the flag "May hold several units" for Review. It never invents sizes. |
| S3-2 | **Repost rule versus today's scoring.** | Run the brief's exact rule first: same phone, locality and config, area within 3%, price within 5% → the same offer, Last seen updated, Last confirmed unchanged. With area or price missing, link only when the project name also matches and the ad text is at least 90% similar. Everything else keeps today's scoring and goes to Review as Possible duplicate, never merged silently. Thresholds editable in Settings. |
| S3-3 | **One phone, several names (P3).** | Keep the first name as the Person's name. Every other name or company seen with that phone is stored as "also known as" and shown beside it. Nothing is renamed. |
| S3-4 | **Two demand fields that do not exist yet** (Buyer type and Financing, core fields 7 and 9 of §8.4). | Add both as optional demand fields: Buyer type (End user, Investor, Company) and Financing (Own funds, Home loan, Not known yet). They count in the score and the call screen asks for them. |
| S3-5 | **Quick add's notes box (§9.5).** The brief points to the reading engine of §25.4, which is step 9. | Build the box now on the text rules the CRM already has (prices, areas, BHK, localities, phone). Each filled field shows Keep or Undo. The full engine replaces the rules in step 9. |
| S3-6 | **Records already loaded.** | The new rules apply to every upload from now on. To apply them to your master file, I reload it once, as before. |

## C. What changes for the user (PRD delta)

**Completeness score (§14).**
- Ten core fields per side, one point each: the first ten of §8.3 for supply and of §8.4 for demand. Photos count with at least one.
- A field marked "Unknown, owner will not say" counts as filled. Rent counts as the price.
- Stored on the record and recomputed on every save and upload.
- The Inbox Complete column shows it ("6 of 10"), coloured by band: 0 to 4 Needs a call (red), 5 to 7 Getting there (amber), 8 to 10 Complete (green).
- The record screen shows "Record improved: 4 to 8" when a save adds 3 or more.
- Matching skips a supply without locality, deal type, config or area, and price. It skips a demand without segment and deal type, localities, and budget. The record shows the reason, for example "Add price to match".

**Splitting (§15.2).**
- One offer per unit, all under one parent, shown as "1 of 3". Each keeps the full ad text.
- A unit written once in a price list applies to every price in it, across sibling rows too (T12).
- A generic broker ad stays one record with the tag Broker advert, and Config "1 to 5 BHK" when the file gives a range (T13).
- An ad for sale and rent stays one property with two offers (as today).

**People and reposts (§15.3).**
- P2 normalising is unchanged; it already passes T16 and T17.
- P3 "also known as" names, as in S3-3.
- P4 and P5 repost rules, as in S3-2.
- P6: never merge two units from one broker.
- P7: a second source flags a price gap over 3%.
- P8: undo stays as today.
- P9: a "suppressed duplicate" note from the extractor becomes a flag. No record is created for the suppressed copy.

**Quick add (§9).**
- One page for both sides: Phone, Supply or Demand, Segment and deal type, Locality, Config or size, Price or budget.
- Typing 10 digits shows the person, how many records they have, and any open record with an Open button.
- More details folds out below. The notes box is as in S3-5.
- Three buttons: Save, Save and add another for the same person, Save and open record.
- A close match (same phone, locality and config, price within 10%) offers Merge or Create anyway. A phone alone never blocks a save.
- Add another opens it with the person and side already filled (T42).

## D. Contract and design changes

| Service | Change | Kind |
|---|---|---|
| intake | Splitter for unsplit rows (clear §15.2 cases only) emitting child rows with `parentExternalRef` and `splitIndex`; price unit carried across siblings; tags Broker advert; flags "May hold several units" and "Suppressed duplicate". | additive |
| records | Migration (expand only): `completeness smallint` and `unknown_fields text[]` on offers and demands; `buyer_type` and `financing` on demands; `aliases jsonb` on persons. Score computed on every write. Repost rule P4/P5 ahead of the scoring; second-source price gap flag. API: `complete` in the Inbox; `completeness`, `unknownFields` on Offer and Demand; `aliases` on Person; `POST /v1/quick-add/check` returns the person, open records and close matches for a phone plus fields. | additive |
| events | offer/demand facts gain `completeness` and `readyToMatch` (with the missing field). | additive |
| crm-engine | Skip records with `readyToMatch: false`; expose the reason. | behaviour |
| journeys | Calls list ranks 4 and 5 use the stored score (under 5 with a phone ranks higher). | behaviour |
| web | Quick add as one page (§9.2, §9.3); notes box with Keep or Undo; Complete column with bands; Record improved message; "Unknown, owner will not say" choice per core field; Buyer type and Financing on demands; "also known as" on the person. | UI |

## E. Build order (tasks S3-01 … S3-08, added to docs/05-tasks.md)
1. S3-01 Contracts, PRD delta, events.
2. S3-02 records: score and fields.
3. S3-03 records: repost rule, aliases, second-source price gap.
4. S3-04 intake: splitter, sibling units, tags and flags.
5. S3-05 crm-engine and journeys: ready to match, ranks.
6. S3-06 web: Quick add.
7. S3-07 web: Complete column, bands, record screen.
8. S3-08 Reload the master file, run T9 to T15 and T41 to T43, and update the docs and the tester guide.

Estimated build time: about 1 to 1.5 days.

## F. Assumptions
- "Ready to list" (§14.3) depends on rules L1 to L9, which are step 4. The Ready to list tile keeps today's test until then.
- Thresholds (3%, 5%, 10%, 90%) are initial values the owner can change in Settings → Duplicates.
- Splitting from text never runs on rows the file already split.

## Approval
Reply with exactly `APPROVED: CR-014 step 3`, and answer S3-1 to S3-6 (or say "as recommended").
