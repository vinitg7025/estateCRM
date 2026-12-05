# ADR-0009: Screens in the main area; chat as a command bar

- Status: Accepted (CR-014 step 1, approved 2026-12-03)
- Date: 2026-12-03
- Supersedes: the main-area part of ADR-0007 (the conversation as home, larger views in a side panel). The BFF part of
  ADR-0007 stands.

## Context
The pilot review of 29 Nov 2026 (owner's Developer Brief, findings F1–F3, bug B2) showed that daily work is list work:
a side panel that overlays the conversation hid answers, the sidebar seemed not to respond, and the queue lacked the
columns needed to call. The owner keeps the chat input but wants tables and forms in the main area (brief §6).

## Options
1. Keep chat as home; widen the side panel. Rejected: it still overlays below 1,100 px and keeps lists secondary.
2. **Screens in the main area, routed by URL** (`/inbox`, `/calls`, `/records/{code}`, …); the chat input stays as a
   command bar; chat answers open in a drawer above it; the side panel is retired for these screens.
3. A separate app for lists. Rejected: two navigation models.

## Decision
Option 2. The web app stays the gateway and BFF (ADR-0007). Each screen reads the owning service's API; the Inbox reads
one projection inside records (no cross-service join, sync depth 1). Cards remain for chat answers and actions inside the
drawer.

## Consequences
- New list endpoints: records `GET /v1/inbox` (+ tiles, bulk, export), journeys queue fields (reason, ranks, done/left).
- records consumes `match.*.v1` events to keep match counts in the Inbox projection.
- Recent chats move to the command bar's history.
- E2E tests move from panel-based to screen-based navigation.
