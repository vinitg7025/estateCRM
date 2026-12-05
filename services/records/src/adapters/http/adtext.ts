// CR-015 C15-1: the original ad text for staff. Shown in full like contacts; with Pilot mode on (or for a
// non-staff caller) phone numbers, emails, links and unit numbers inside it are masked by the redactor.
import type { Actor, App } from '../../application/context.js';
import { pilotModeOf } from '../../application/inbox.js';
import { isStaff } from './inbox.js';
import type { Tx } from '../../application/ports.js';
import type { AdText } from './presenters.js';

export async function adTexts(
  app: App,
  tx: Tx,
  actor: Actor,
  ads: readonly { id: string; raw_text: string | null; text_variants: string | null }[],
): Promise<Map<string, AdText>> {
  const masked = !isStaff(actor) || (await pilotModeOf(app, tx));
  const show = (t: string | null) => (t === null ? null : masked ? app.redactor.redact(t) : t);
  return new Map(ads.map((a) => [a.id, { rawText: show(a.raw_text), textVariants: show(a.text_variants) }]));
}
