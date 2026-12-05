// POST /v1/notes/parse (CR-014 step 5, brief §8.2 block 4): proposes field values from a call note. Rules only; the
// text is neither stored nor logged.
import { parseCallNote } from '../domain/call-note.js';
import type { NoteField } from '../domain/call-note.js';

export interface CallNoteInput {
  text: string;
  subjectType: 'offer' | 'demand';
  dealType?: string | null | undefined;
  today?: string | null | undefined;
}

/** Today in IST as YYYY-MM-DD. */
const istToday = (now: Date): string => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export function readCallNote(input: CallNoteInput, now: Date = new Date()): { fields: NoteField[] } {
  return { fields: parseCallNote(input.text, { subjectType: input.subjectType, dealType: input.dealType ?? null, today: input.today ?? istToday(now) }) };
}
