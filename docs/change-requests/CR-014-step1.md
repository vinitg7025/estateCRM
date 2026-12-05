# CR-014 step 1: Inbox home, new sidebar, record screen, visible phones, bugs

Status: **APPROVED 2026-12-03** (owner replied `APPROVED: CR-014 step 1`; S1-1 to S1-5 as recommended). This approval re-approves Stages 2, 3 and 4 for these changes only.
Parent: [CR-014](CR-014.md), approved 2026-12-03 (B-3 Claude on hold, B-2 declined, roles unchanged).
Brief step 1 (§21.2): sections 6, 7, 8.1 to 8.8, 17.1, 18. Owner tests T1, T2, T27, T28, T29.

When this is approved I update PRD (v0.8), HLD (ADR-0009) and the contracts listed in part C. Then I build in the
order of part D. Under CLAUDE.md §0 rule 6 that one approval counts as re-approval of Stage 2, Stage 3 and Stage 4 for
these changes only.

## A. Decisions the owner must make first

| # | Question | Why it matters | My recommendation |
|---|---|---|---|
| S1-1 | **Real phone numbers on the free pilot.** The brief sets Pilot mode OFF by default, which shows every phone and name in full. CR-005 (approved) allows only sample or anonymised data on the free plans, until the paid-plan gate (Supabase Pro with PITR, Vercel Pro). | With masking off, real owner and client contacts would sit on a free plan with no point-in-time backup and on Vercel Hobby, which is for non-commercial use only. | Build the Pilot mode switch exactly as the brief says. Keep it **ON in the pilot environment** until the paid-plan gate is passed; default OFF everywhere else. You turn it off yourself in Settings once you accept the risk or the gate is passed. |
| S1-2 | **Who sees phones.** The brief assumes one Admin role. Roles stay as approved. | Today every staff role reveals contacts one at a time. | Admin, Manager, Demand agent, Supply agent and Data operator see phones in full. **Correction 2026-12-03:** the approved roles have no Viewer role (PRD §2.1), so no staff role is masked; only the Website client never sees contacts. |
| S1-3 | **Screens that belong to later steps.** Matches (step 6), Contacts and Lists (step 8) and Listings (step 4) are sidebar items from step 1 on. | Rule 6.3 needs all 12 items now; their screens come later. | Until its step lands, an item opens the nearest existing screen: Matches shows today's match list, Listings shows today's publications list, Contacts shows a phone search over People. **Lists** shows one line: *Built in step 8.* |
| S1-4 | **Record screen and the call screen overlap.** Step 1 lists §8.1 to §8.8, and step 5 lists §8.1 to §8.5 again. | Outcome effects (§8.5) and the notes box need step 2 to 5 rules (parsing, completeness). | **Step 1:** the layout of §8.2, §8.6, §8.7 and §8.8, the Calls list rows of §8.1, and the six outcome buttons wired to today's call outcomes. **Step 5:** the full outcome effects, the notes box that fills fields, Save and next ranking and Unreachable after 3 attempts. |
| S1-5 | **Tiles that depend on later rules.** *Ready to list* needs the completeness score and rules L1 to L9 (steps 3 and 4). *Complete* needs the score (step 3). | | Step 1 shows both from today's data: Ready to list uses today's publication eligibility check; the Complete column is blank. Both switch over in their own steps. |

## B. What changes for the user (PRD v0.8 delta)

### B.1 Shell (rules 6.1 to 6.8; replaces PRD §5.2, §5.3; new ADR-0009 replaces the main-area part of ADR-0007)
- After sign-in the main area shows the **Inbox**, not a chat thread (T1).
- **Sidebar, 12 items in this order:** Inbox, Calls, Matches, Contacts, Lists, Listings, Dashboards, Quick add, Upload,
  Review, Other opportunities, Settings. Badges: Inbox (rows needing action today), Calls (planned today), Matches (new
  matches), Listings (enquiries not yet called), Review (count). Recent chats move under the command bar's history.
- Every item opens a **screen in the main area** and replaces what was there. No side panel covers the main area (B2, T2).
- **Command bar:** the chat input stays at the bottom. `/upload`, `/add supply`, `/add demand`, `/find matches`, `/list`,
  `/calls` and `/dash` open their screens. A plain question shows its answer in a **drawer above the input bar**, with
  a table and *Download as Excel*; the main area stays as it was.
- **Top bar:** the pilot notice (only while Pilot mode is ON), the user's name, and a bell with new enquiries plus new
  matches.
- **Widths:** designed for 1,366 px; the Calls list and the record screen also work at 390 px. Table headers and the
  bulk bar stay fixed while the table scrolls.
- **Settings** gains *Pilot mode* and *Keep crm_notes as notes on import* (Admin only). The other Settings items of
  rule 6.8 come with their own steps; the Claude API key and model are left out (B-3 on hold).

### B.2 Inbox (§7)
- **Six tiles:** New today (with "X supply, Y demand"), Ready to list, Needs a side, Enquiries to call, New matches,
  Calls today. Clicking a tile filters the table and outlines the tile; a second click clears it (T29). New matches and
  Calls today open their screens. Each tile shows *Updated N min ago*; counts refresh within 5 minutes and at once after
  a bulk action.
- **Upload file** button at the top right of the tiles opens the upload form in the main area.
- **Table, 15 columns, in the brief's order** (T27): checkbox, Side, Type, Locality, Config, Area, Price, Advertiser,
  Phone, Seen in, Complete, Matches, State, Flag, Open. Formats as in §7.3 (Indian prices such as *6.85 Cr*, *2.75 L per
  month*; amber *Add price* chip when blank; red *No contact* tag). The fields §7.3 lists as hidden appear only in the row
  detail. Every column sorts except Phone.
- **Phone column:** the number, a dial icon (`tel:` link) and a WhatsApp icon (`wa.me` link), one click each (T28).
- **Side badge:** green Supply, blue Demand, amber Unsure. Click it to choose Supply, Demand or Not relevant; it saves at
  once (2 clicks). Today's `side_defaulted` rows show as **Unsure** (B5). The full side rule is step 2.
- **State** is derived in the order §7.3 gives (Not relevant, Listed with details / anonymous, Verified, Called, New).
- **Default sort** as §7.4, with a *Reset sort* link. **Filter chips** as §7.5. Scope defaults to Mumbai region, and
  records outside it appear only in Other opportunities (B12).
- **Bulk bar** (fixed, with the count ticked): Mark as Supply, Mark as Demand, Mark not relevant (with Undo for 10
  seconds), Find matches, Add to calls, Download Excel. The two List buttons come in step 4. Each action must handle
  1,000 rows.
- **Empty states** as §7.7.

### B.3 Calls (§8.1) and the record screen (§8.2, §8.6, §8.7, §8.8)
- **Calls list:** no capacity, no Planned today and no overdue count. It shows *Calls done today* and *Calls left*, and a
  *Queue of* selector (Everyone or one user; default Everyone). Must call is ranks 1 to 3, Should call is ranks 4 to 8.
  One line per row: Side, Type, Locality, Config, Area, Price, Advertiser with tag, Phone with dial and WhatsApp, a
  **Reason** sentence, Complete, Call. Rows with no phone, WhatsApp or email never enter the list (B7, B8).
- **Record screen** (from Call, Open or a match row), opening within 2 seconds:
  - **Header:** side, type, locality, config, area and price on one line; the advertiser with an Owner or Broker tag;
    the phone large with dial and WhatsApp; the age tag; the code small and grey; *Also N other ads from this number*.
  - **Status line:** one line of text, for example *State: Called. Listed: No.* The 16 status chips go; the three axes
    move to History.
  - **Missing now:** the empty required fields as inputs. **Known details:** collapsed, with a count and a pencil per
    field.
  - **Outcome row:** Confirmed, Price changed, Already sold or rented, No answer, Not interested, Wrong number, then
    **Save and next**. *Add another* sits in the header.
  - **Tabs (exactly 5):** Details, History, Matches, Source rows, Same phone.
  - **Removed:** the Purpose dropdown, *Show contact*, *Log call*, *Publication*, *Retire*, the `deal_type=…` line and
    empty rows. The control budget of rule 8.8 is tested.

### B.4 Phones and Pilot mode (§17.1; B10, B13)
- Every staff screen shows phones, emails and names in full, with no Show button and no purpose, subject to S1-1 (all
  five staff roles; there is no Viewer role).
- **Pilot mode** (Admin, in Settings) replaces *Anonymise contacts on import*. When ON: phones and emails are masked,
  dial and WhatsApp are disabled, and the pilot notice shows. When OFF: everything shows and there is no notice.
- The upload form loses *Anonymise* and *Keep crm_notes*; both live in Settings (B13).
- **Export log:** every *Download Excel* records user, time, row count and filter. Admin can read it.
- **Access log:** opening a record screen writes one audit line (who, which record, when; never values). This replaces
  the per-reveal audit.

### B.5 Bugs of §18 in this step
- **B1, B2, B6, B7, B8, B10, B13:** fixed by B.1 to B.4.
- **B3, B4:** already fixed in part A (the life curve announcement and back fill).
- **B5:** Unsure label now; full rule in step 2.
- **B9:** the dashboard read model refreshes at least hourly, and the footer shows the real age.
- **B11:** the Data quality tab lists rejected rows (for example `migration-entry-invalid`) with a download.
- **B12:** out-of-scope records only in Other opportunities.

## C. Contract and design changes (Stage 3 and 4 delta)

| Service | Change | Kind |
|---|---|---|
| records | **New `GET /v1/inbox`**: one cursor-paged list of offers and demands with the 15 columns, the filters of §7.5, the sort of §7.4, and phones in full by role and Pilot mode. Match count, publication level and last call come from a local projection fed by `match.suggested/confirmed/rejected/closed.v1` (new consumer), `publication.changed.v1` and `call.logged.v1` (already consumed). Indexes are listed in the LLD per sort and filter. | additive |
| records | **New `GET /v1/inbox/tiles`** (six counts with `computedAt`). **New `POST /v1/inbox/bulk`** (side, not relevant with undo token, add to calls; Idempotency-Key; up to 1,000 ids). **New `POST /v1/inbox/export`** (writes the Export log; the file goes through insight's existing export job). | additive |
| records | `Person`, `Offer` and `Demand` responses gain `contact` (phones, emails, name) when the caller may see it, and `contactMasked: true` otherwise. `POST /v1/reveals` is **deprecated**: kept for one release, then removed. | additive, then contract |
| records | Side value `Unsure` added beside the stored `side_defaulted` reason; a new field `side` with values Supply, Demand, Unsure, NotRelevant. | additive |
| journeys | `GET /v1/queues/me` and `/users/{userId}` gain `queueOf=everyone`, `callsDoneToday`, `callsLeft`, a `reason` per row and the eight ranks. Capacity fields are kept in the response, ignored by the UI, and removed in a later release. | additive |
| journeys | `POST /v1/calls` accepts the six outcome names of §8.5 as aliases of today's outcomes. Full effects are step 5. | additive |
| web | New `GET/PUT /v1/settings/tenant` (Pilot mode, Keep crm_notes). `Me.environment.pilot` comes from Pilot mode. New `GET /v1/export-log` (Admin). The audit log gains the action `record_viewed`. | additive |
| intake | `anonymise` on `POST /v1/uploads` becomes optional and defaults from Pilot mode; the 409 `anonymise-required` is removed. `crmNotes` defaults from Settings. | contract change (behaviour) |
| insight | Dashboard read-model refresh at least hourly; `computedAt` on every tile. | schedule |
| events | New `tenant.settings_changed.v1` (web → records, intake, insight): carries Pilot mode so each service masks without a call. | additive |
| HLD | **ADR-0009 "Screens in the main area, chat as a command bar"** replaces the main-area part of ADR-0007. The BFF pattern stays. | design |

No service boundary moves; no new service; no cross-service join (the Inbox reads a projection inside records).

## D. Build order (tasks added to docs/05-tasks.md as S1-01 … S1-10)
1. **S1-01** Contracts, PRD v0.8, ADR-0009 (this delta written in).
2. **S1-02** web: tenant settings, Pilot mode, `tenant.settings_changed.v1`, Export log, access log.
3. **S1-03** records: `side` field, contact exposure by role and Pilot mode, reveals deprecated.
4. **S1-04** records: Inbox projection and consumers, `GET /v1/inbox`, tiles, bulk, export (critical path).
5. **S1-05** intake: anonymise and crm_notes from Settings; the upload form trimmed.
6. **S1-06** journeys: Calls list ranks, reason, done and left, Queue of; outcome aliases.
7. **S1-07** web: new shell (Inbox home, 12-item sidebar, screens in the main area, command drawer, top bar).
8. **S1-08** web: Inbox screen (tiles, table, chips, bulk bar, empty states, 390 px checks).
9. **S1-09** web: Calls list and record screen (call and open modes, control budget).
10. **S1-10** insight: hourly refresh, rejected-rows list with download (B9, B11); then owner tests T1, T2, T27, T28,
    T29 and the Playwright and accessibility suites.

## E. Assumptions
- Roles, `x-roles` and the permission matrix stay as approved (B-2 declined).
- Recent chats stay reachable from the command bar; the brief does not mention them.
- The Inbox shows offers and demands only; desk items and watchlist items stay in Other opportunities.
- *Rows needing action today* (Inbox badge) means: enquiries to call, plus new matches, plus today's rows that need a
  side.
- Speed targets T55 and T56 are measured in step 7 as the brief orders; step 1 keeps the index plan that reaches them.

## Approval
Reply with exactly `APPROVED: CR-014 step 1`, and answer S1-1 to S1-5 (or say "as recommended").
