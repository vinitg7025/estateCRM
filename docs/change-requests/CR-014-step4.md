# CR-014 step 4: Listing (List buttons, rules L1 to L9, privacy scan, Listings screen, photos)

Status: **APPROVED 2026-12-04** (owner replied `APPROVED: CR-014 step 4`; S4-1 to S4-9 as recommended, including sharp). Work stays local; nothing is committed.
Parent: [CR-014](CR-014.md) (approved 2026-12-03). Brief step 4 (§21.2): sections 11 (except 11.5, step 7), 17, and the
photo upload of 32.6. Owner tests: T30 to T34, T47 to T53, T129 to T133.

When approved, this one approval re-approves Stages 2, 3 and 4 for these changes only, as for steps 1 to 3.

## A. What the build already does

| Area | Today | Gap |
|---|---|---|
| Levels | listings has Private, Anonymous and Public, a ceiling with reasons, auto downgrade (Stale → Anonymous at most), auto unlist (Expired, Closed, Inactive), take down history and a public API. | The screens say "Public", where the brief says "With details". |
| Rules L1 to L9 | Covered: L3 (classification), L7 (closed, inactive, voided), L8 (life stage). | Missing or different: L1 (side Supply, confirmed), L2 (in scope), L4 (area), L5 (price, or Show price off), L6 (a contact), L9 (confidence 0.85 or confirmed). RERA numbers are still required, which the brief drops (§11.4). |
| Ready to list | records counts supply with a locality and a price. | Not the L1 to L9 test; no reason text per row (T30, T33). |
| Public text | A generated headline, plus a free description staff can edit. | §17.4 forbids free text: the text must be the template, with the honest wording rule. |
| Privacy scan | Phones (also split digits), emails, links, social handles, wing, flat and floor numbers, street addresses, and building names known to the CRM. | Fine for T47 to T49. |
| Switches | None. | Show price and Show photos per listing (§17.4, §32.6). |
| Inbox and Listings screens | No List button in the Inbox; the Listings screen is a placeholder. | Bulk "List anonymously" with Confirm and skip reasons (T32); greyed List button with reason (T33); Listings screen of §11.3. |
| Photos | Upload, attach, real/stock flag, a text detector, metadata stripped. Limit 30 per property. | Checked tick with user and time, Mark all checked, cover and reordering, delete with 10 s Undo, several files with progress, HEIC to JPG, resize to 1,600 px plus a 400 px thumbnail, limit 20 (§32.6). |

## B. Decisions the owner must make first

| # | Question | My recommendation |
|---|---|---|
| S4-1 | **Name of the top level.** The code calls it Public. | Show "With details" on every screen and keep the stored value. |
| S4-2 | **RERA numbers.** The approved design blocks listing without the 11 Estates agent number and blocks new-project sales without the project RERA number. §11.4 says none is required. | Drop both requirements, as the brief says. |
| S4-3 | **Public text.** Staff can type a public description today. | Generated text only (§17.4 template), with the honest wording rule: "Exclusive", "Mandate", "Verified" or "Direct from owner" only for a Verified record from an Owner or with the Mandate tag. Any edited text already stored is ignored. |
| S4-4 | **L9 "a person has confirmed the row".** | Confirmed = called at least once with outcome Confirmed, or the side was set by a person. Otherwise the ad's extraction confidence must be 0.85 or more. |
| S4-5 | **One test for Ready to list.** The rules use facts from three services (life stage, contact, scope). | listings evaluates L1 to L9 and sends records the result and the first failing reason (a new event). The Inbox tile, filter and greyed List button then all use the same answer. |
| S4-6 | **What the scan reads (T49: "put 99 200 11 888 in a notes field").** Every newspaper ad holds a phone number, so scanning the raw ad would block every listing. | Scan the generated public text plus every staff-typed text that could become public (the offer description and amenities). Never the raw ad. A hit blocks the listing and puts the record in Review with "Contact detail found in text". |
| S4-7 | **Photo resizing and HEIC.** It needs an image library with a native build, which this workspace blocks today. | Allow the library `sharp` (the usual Node image library; it runs on Vercel) with its build step approved. Photos are then resized, thumbnailed and converted on the server. The alternative is converting in the browser, but Chrome cannot read HEIC without an extra component. |
| S4-8 | **Photo limit.** The approved design says 30 per property; §32.6 says 20. | 20, as the brief says. |
| S4-9 | **Views column (§11.3).** The website is connected only in step 12. | Count each time the listing API returns the listing's detail page; website analytics replace it in step 12. |

## C. What changes for the user (PRD delta)

**Listing rules (§11.2, §11.4).**
- A supply record can be listed Anonymously when L1 to L9 hold. It can be listed With details when it is also Verified by a call and has at least one Checked photo.
- A record that fails shows a greyed List button with the rule in words, for example "Add price to list".
- A listed record that turns Stale drops to Anonymous. Expired, Closed or Inactive unpublishes within 15 minutes.
- Take down removes the listing at once and logs who did it and when.
- No RERA number is required.

**Inbox.**
- The Ready to list tile and filter use L1 to L9 (T30).
- The bulk bar gains List anonymously: Confirm lists every eligible row and names each skipped row with its reason (T32).
- Each row has a List button, greyed with the reason when the record cannot be listed (T33).

**Listings screen (§11.3).**
- Tiles: Live on website (Anonymous and With details), Enquiries this week, Enquiries not yet called, Verified share.
- Table: Level, Type, Locality, Config, Area, Price, Listed on (who and when), Views, Enquiries, Complete, Life curve, Photos ("3 of 5" checked), Phone.
- Bulk buttons: Take down, Upgrade to With details (Verified rows only), Download Excel.
- Show price and Show photos switches per listing.

**Public text and data (§17).**
- Template: "{Config} {Deal type} in {Locality}. {Area} {area type}. {Price}. Details subject to confirmation." With details adds furnishing, floor, amenities and possession.
- The price is left out when Show price is off. A newspaper-only record is described only as "Available, subject to confirmation".
- No field marked Never in §17.2 is ever returned.
- The privacy scan runs before every publish (S4-6).

**Photos (§32.6).**
- Add photos on the record screen (also inside Missing now) and on Listings rows. Several files at once with progress. JPG, PNG, WebP and HEIC, up to 15 MB each, 20 per property. A warning under 800 px.
- Stored at 1,600 px with a 400 px thumbnail and no EXIF or GPS data.
- Drag to reorder; the first photo is the cover, with a Make cover button.
- Delete hides the photo with Undo for 10 seconds.
- A Checked tick per photo with user and time, plus Mark all checked.
- The public sees only Checked photos of a live listing with Show photos on. Show photos is off by default at Anonymous and on at With details.
- Any photo, checked or not, fills the Photos field of the score (T133).

## D. Contract and design changes

| Service | Change | Kind |
|---|---|---|
| listings | Ceiling: drop RERA caps; add L1, L2, L4, L5, L6, L9 reasons with plain texts ("Add price to list"…). `showPrice` and `showPhotos` per publication. Public text generated from the template with the honest wording rule; `publicDescription` no longer accepted (field ignored, then removed in a later contract version). Scan scope per S4-6. New event `offer.listability_changed.v1` (listings → records) carrying `listable`, `withDetailsAllowed` and `reason`. Bulk `POST /v1/publications/bulk` (List anonymously, Take down, Upgrade) with per-row skip reasons. `views` counter per listing. Public photos only when checked and Show photos on. | additive + behaviour |
| records | Store `listable`, `list_block_reason` from the event; Ready to list tile and filter use it. Photos: `checked_by`, `checked_at`, `hidden_at` (delete with undo), `sort` and cover per property; limit 20; `POST /v1/photos/check` (one or all). Offer facts carry `confirmedByPerson` and `extractionConfidence` (for L9). | additive |
| journeys | Offer facts already carry what L8 needs; adds `calledConfirmed` to the life-curve event for L9. | additive |
| web | Inbox List button and bulk List anonymously; Listings screen; photo manager (upload with progress, reorder, cover, check, undo); "With details" wording; Show price and Show photos switches. | UI |
| platform | `sharp` added with its build step approved (S4-7). | dependency |

## E. Build order (tasks S4-01 … S4-09, added to docs/05-tasks.md)
1. S4-01 Contracts, PRD delta, events.
2. S4-02 listings: rules, reasons, switches, text, scan scope, bulk, views.
3. S4-03 records: listability, Ready to list, L9 facts.
4. S4-04 records and listings: photos (check, order, cover, undo, limit, sharp renditions, HEIC).
5. S4-05 web: Inbox List button and bulk.
6. S4-06 web: Listings screen.
7. S4-07 web: photo manager.
8. S4-08 Owner tests T30 to T34, T47 to T53, T129 to T133 on the master file.
9. S4-09 Docs and tester guide.

Estimated build time: about 1.5 to 2 days.

## F. Assumptions
- Anonymous demand posts (§11.5) are step 7; the website connection and its endpoints (§32.1 to 32.5) are step 12. The current public API stays as it is apart from the fields above.
- Enquiries already raise the record to the top of Calls (step 1). Step 4 only counts them on the Listings screen.
- Listing everything is a person's choice: nothing is listed automatically.

## Approval
Reply with exactly `APPROVED: CR-014 step 4`, and answer S4-1 to S4-9 (or say "as recommended").
