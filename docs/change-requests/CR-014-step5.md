# CR-014 step 5: Call screen, outcomes, Calls list, notes box

Status: **APPROVED 2026-12-04** (owner replied `APPROVED: CR-014 step 5`; S5-1 to S5-9 as recommended). **Built 2026-12-05** (S5-01 to S5-08; owner tests in STATUS). Work stays local; nothing is committed.
Parent: [CR-014](CR-014.md) (approved 2026-12-03). Brief step 5 (§21.2): sections 8.1 to 8.5. Owner tests: T35 to T40.
Split agreed in step 1 (S1-4): step 1 built the layout, the Calls list rows and the six buttons wired to today's
outcomes. Step 5 adds the full outcome effects, the notes box that fills fields, Save and next ranking, and
Unreachable after 3 attempts.

When approved, this one approval re-approves Stages 2, 3 and 4 for these changes only, as for steps 1 to 4.

## A. What the build already does

| Area | Today | Gap |
|---|---|---|
| Calls list (§8.1) | Eight ranks, Must call (1–3) and Should call (4–8), a reason per row, Calls done and Calls left, Queue of. Rows with no contact are left out. Ranks 4 and 5 use the score (step 3). | Reason texts are generic for ranks 4, 5 and 7 ("Not yet called", "Details to confirm", "Due for a call"). The brief wants the actual reason, e.g. "Price missing", "Owner, not yet called". Demands that reached Unreachable stay in the list as "Tried before, not reached". |
| Call screen (§8.2) | Header with phone, dial and WhatsApp; Complete bar; Missing now as inputs; Known details collapsed with pencils; "Unknown" mark; Add another; Same phone link. | The Complete bar updates only after saving (T37 wants it at once). Price input does not accept "55cr" everywhere; rent deals do not ask for rent and deposit separately. |
| Fields (§8.3, §8.4) | records holds locality, deal type, config, area with basis, price, owner/broker, name, available from, furnishing, photos, floor and total floors, parking, negotiable, building name, RERA number; demand budget, localities, move in, buyer type, financing, decision maker. | Missing: Facing, Age of building, "Ready now" button, area units sq m, sq yd, acre, gunta in the input, "RERA carpet" area type. Demand value lists differ from the brief (buyer type: End user, Investor, Company; financing: Own funds, Home loan, Not known yet). |
| Notes box (§8.2 block 4) | The CR-015 Notes box: typed notes with a 24 h edit window. It fills no fields. | The brief's box reads the sentence and fills fields with Keep or Undo (T38). |
| Outcomes (§8.5) | journeys knows four outcomes: confirmed, no_answer, already_gone, unwilling. The screen maps "Price changed" to confirmed and "Wrong number" to no_answer. | Wrong number counts as an unanswered attempt (wrong: 3 wrong numbers make a record Unreachable). Price changed keeps no old price. A confirmed offer's Next call date is stored on the call but schedules nothing. Not interested retires the offer (Inactive), which takes it out of matching. The History line holds the outcome name, not the user's notes. |
| Already sold | journeys retires the offer, listings unlists on `offer.retired.v1`, crm-engine closes its matches, the known price is kept. | No notice to the owners of matched demands. |
| Save and next | Opens the next code from the order the Calls list had when it was opened. | Uses a stale order: a record that moved, or was called by a colleague, still opens. |

## B. Decisions the owner must make first

| # | Question | My recommendation |
|---|---|---|
| S5-1 | **How the notes box reads text.** §25.4 uses the Claude API for everything except phones, prices, areas and BHK. The Claude API is on hold (B-3). | Fixed rules only, run by intake (which already parses prices, areas and dates for uploads): price and rent, deposit, area, BHK, available from (month names and "ready", "immediate"), parking count, floor, furnishing, negotiable, owner or broker. Anything else is left in the note. T38 passes with rules alone. The Claude part can be added when B-3 is decided. |
| S5-2 | **One notes box or two.** CR-015 already added a Notes box; the brief's call screen has one text area. | One box. In call mode it reads the text and offers fields; on Save the text is stored as a note (CR-015 list, 24 h edit) and its first 500 characters go into the History line of the call. |
| S5-3 | **Next call date** (§8.5, §30.3). Today it is stored and ignored for offers. | Every outcome except Already sold and Not interested schedules the record for that date: it leaves today's list and comes back on the date with the reason "Call back as agreed". Defaults: Confirmed and Price changed in 14 days, No answer tomorrow (Sunday skipped), Wrong number tomorrow. |
| S5-4 | **Not interested** (§8.5): "kept for matching information and never listed". Today it retires the offer to Inactive, which also stops matching. | Do not retire. Keep the commercial status, mark the source `unwilling`, block listing (a new L-reason "Owner not willing to work with us"), leave matching on, and take it out of Calls. Matches against it show "Owner not willing" so the demand agent knows. |
| S5-5 | **Wrong number** (§8.5). | Its own outcome, not an attempt. It flags the number invalid on the Person and asks for the correct number. If one is typed, it is added to the Person and the record stays in Calls for the next day; if not, the record gets the No contact tag and leaves Calls. |
| S5-6 | **Price changed.** Where the old price is kept. | records keeps a price history per offer (old, new, who, when, source "call"); History shows it. Then the outcome acts as Confirmed. crm-engine already flags matches above budget (`price_above_budget`); that flag becomes a Review item for the demand's owner. |
| S5-7 | **Unreachable** (§8.5: "after 3 attempts … leaves the call list"). Today the offer leaves; a demand stays as "Tried before, not reached". When does it come back? | Both offers and demands leave Calls and show the tag Unreachable in the Inbox and the header. They come back when something new happens: an enquiry, a new match, a new ad from the number, or a person adds them by hand. The 3 count stays per record and per number, as today. |
| S5-8 | **Notify matched demands** when a supply is sold. | A bell notice to each matched demand's owner: "INV-… you matched is sold or rented." No message to the client. |
| S5-9 | **Demand value lists** (§8.4). | Use the brief's values: buyer type End user, Investor, Tenant (company), Tenant (family); financing Self funded, Bank loan, Not sure; move in Immediately, Within 1 month, 1 to 3 months, 3 to 6 months, Later, or a date. Stored values are translated once (Company → Tenant (company), Own funds → Self funded, Home loan → Bank loan, Not known yet → Not sure). |

## C. What changes for the user (PRD delta)

**Calls list (§8.1).**
- The reason names the real cause: "Enquiry from website, 6 hours ago", "Matched to 2 demands", "Owner, not yet called", "Price missing" (the first missing core field), "Last confirmed 31 days ago", "Call back as agreed", "Added to calls by hand".
- Unreachable and Not interested records are not in the list. Scheduled records appear on their date.
- An enquiry on a listed record puts it first with "Enquiry from website" and the time (T35).

**Call screen (§8.2 to §8.4).**
- The Complete bar moves the moment a core field gets a value or "Unknown" (T37), before saving.
- Price accepts 4.65cr, 4.65 crore, 85L, 85 lakh, 99 lacs, 2.75L/mo, 95K; it shows "55 Cr" and saves rupees. Lease or rent deals ask for Rent per month and Deposit.
- Area takes sq ft, sq m, sq yd, acre, gunta, hectare, and the types Carpet, Built up, RERA carpet. Available from has a Ready now button. Facing and Age of building are added as optional fields.
- **Notes box "Type what they told you".** Typing "owner wants 3.2 cr, vacant, available from Jan, one parking" highlights Price 3.2 Cr, Available from January 2027 and Parking 1, each with Keep and Undo. Nothing is saved until Save and next (T38).

**Outcomes (§8.5).** Exactly one is needed for Save and next. Each writes a History line: date, user, outcome, notes, next call date.

| Outcome | Effect |
|---|---|
| Confirmed | Life curve back to day 0, State Called, leaves today's list, back on the next call date. |
| Price changed | Requires the new price; old price kept in the price history; then as Confirmed. Matches above budget go to Review. |
| Already sold or rented | Inactive; unlisted (within 15 minutes, normally under 2); price kept as market data; owners of matched demands get a notice. No next call date. |
| No answer | Attempt logged; back tomorrow (or the chosen date). The third in a row shows Unreachable and leaves Calls. |
| Not interested | Source marked unwilling; never listed; still matched; leaves Calls. No next call date. |
| Wrong number | Number flagged; asks for the correct number (S5-5). |

**Save and next** saves fields, logs the outcome, and opens the top row of a fresh Calls list (Queue of as chosen), skipping the record just saved (T39).

## D. Contract and design changes

| Service | Change | Kind |
|---|---|---|
| journeys | `POST /v1/calls` outcome enum gains `price_changed`, `wrong_number`; `unwilling` no longer retires the offer (S5-4). Wrong number does not count as an attempt. A Next call date schedules a queue item (`reason: call_back`). Unreachable demands leave Calls. Calls list rows gain `reasonText` built from the record's facts (first missing core field, match count). `call.logged.v1` gains the two outcomes (additive enum). | additive + behaviour |
| records | Offer price history (`offer_price_history` table; `GET /v1/offers/{id}/price-history`); `sourceUnwilling` flag on the offer; Person `POST /v1/people/{id}/phones` to add the correct number; fields `facing`, `buildingAgeYears`; area units and RERA carpet basis; demand value lists of S5-9 with a one-time translation migration (expand → migrate; old values accepted for one release). | additive, then contract |
| intake | New `POST /v1/notes/parse` (staff auth, no storage, no logging of the text): returns proposed field values with the matched words. Reuses `price.ts`, the area and date parsers. | additive |
| listings | New ceiling reason `source_unwilling` ("Owner not willing to work with us"). | additive |
| crm-engine | Match explanation shows "Owner not willing" for unwilling supply; a sold offer emits a notice per matched demand owner (`notification.requested.v1`, existing). `price_above_budget` after a call opens a Review item. | behaviour |
| web | Live Complete bar; price, area and Ready now inputs; notes box with Keep and Undo; outcome-specific prompts (new price, correct number); Save and next from a fresh list. | UI |

## E. Build order (tasks S5-01 … S5-08, added to docs/05-tasks.md)
1. S5-01 Contracts, events, PRD delta.
2. S5-02 journeys: outcomes, scheduling, Unreachable, reason texts.
3. S5-03 records: price history, unwilling, add phone, new fields, value lists and migration.
4. S5-04 intake: notes parse endpoint with tests (T38 sentence plus 30 varied sentences).
5. S5-05 listings and crm-engine: unwilling reason, sold notices, Review on budget.
6. S5-06 web: call screen inputs, live score, notes box, outcome prompts, Save and next.
7. S5-07 Owner tests T35 to T40 on the master file, record 20ebde83031a for T36.
8. S5-08 Docs and tester guide.

Estimated build time: about 1.5 days.

## F. Assumptions
- Contacts in Calls, the campaign reply outcomes (§31.2), the Today block (§31.7) and demand actions (§31.4) are step 11; the journey strip and §30 rulings are step 10. Demands keep Confirmed, No answer and Wrong number in step 5.
- "Vacant" in a note fills nothing (no matching field); it stays in the note text.
- A month with no year means its next occurrence ("Jan" on 4 Dec 2026 = January 2027).
- The 3-attempt rule keeps the configured `maxAttempts` (3).
- T40's "within 15 minutes" is met by the event relay (normally under 2 minutes, as T52 showed in step 4).

## G. Deviations found while building (2026-12-04)
- **No new `POST /v1/people/{id}/phones`.** The existing `PATCH /v1/people/{id}` already replaces the phone list, so the correct number after a Wrong number is saved with it (section D, records row, is amended accordingly).
- **Area basis "RERA carpet" is not added yet.** `AreaBasis` is shared by all seven services and the events; adding a value is a wider contract change. Step 5 offers Carpet, Built up and Saleable as today. It needs your word to add RERA carpet everywhere.
- **Wrong number also flags the number invalid in records** (it consumes `call.logged.v1`), so web no longer calls the flag endpoint itself.
- **Sold notices are sent by journeys, not crm-engine.** journeys already owns the bell notices; it now reads `match.closed.v1` with reason `offer_retired` and notifies the demand owner with the offer code.
- **Price above budget after a call needs no new code.** A price change already rescored the matches, raised `price_above_budget` and notified the demand owner in the bell; the existing path serves S5-6.
- **crm-engine Explanation gains `notes`** (optional list of sentences) to carry "Owner not willing to work with us"; crm-engine keeps matching unwilling supply.
- Facing and Age of building are stored and shown in records but are not part of the events, as no other service needs them.

## Approval
Reply with exactly `APPROVED: CR-014 step 5`, and answer S5-1 to S5-9 (or say "as recommended").
