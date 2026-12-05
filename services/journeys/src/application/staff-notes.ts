// CR-015 C15-4: notes on a supply or demand record. Added, never overwritten; signed with author and time; newest
// first together with the notes imported from uploads (CR-012). The author may edit or delete a note for 24 hours.
// Note text is personal data: never logged, never put in an event.
import type { StaffPrincipal } from '@11e/auth';
import { JourneyError, notFoundErr } from './errors.js';
import type { Tx } from './ports.js';
import type { Position } from './queries.js';
import type { SubjectNoteRow } from './model.js';

export const NOTE_MAX_CHARS = 4000;
export const EDIT_WINDOW_MS = 24 * 3600_000;
type SubjectType = 'offer' | 'demand';

export interface NoteDto {
  id: string;
  subjectType: string;
  subjectId: string;
  source: 'staff' | 'upload';
  label: string;
  text: string | null;
  authorUserId: string | null;
  authorName: string | null;
  createdAt: string;
  editedAt: string | null;
  editable: boolean;
}

const editable = (n: SubjectNoteRow, userId: string, now: Date) =>
  n.source === 'staff' && n.author_user_id === userId && now.getTime() - n.imported_at.getTime() < EDIT_WINDOW_MS;

async function present(tx: Tx, rows: SubjectNoteRow[], userId: string): Promise<NoteDto[]> {
  const authors = [...new Set(rows.map((r) => r.author_user_id).filter((x): x is string => !!x))];
  const names = new Map((await tx.rows.getMany('staff_users', authors)).map((u) => [u.id, u.display_name]));
  return rows.map((n) => ({
    id: n.id,
    subjectType: n.subject_type,
    subjectId: n.subject_id,
    source: n.source,
    label: n.label,
    text: n.note,
    authorUserId: n.author_user_id,
    authorName: n.author_user_id ? (names.get(n.author_user_id) ?? null) : null,
    createdAt: n.imported_at.toISOString(),
    editedAt: n.edited_at ? n.edited_at.toISOString() : null,
    editable: editable(n, userId, tx.now),
  }));
}

async function mustExist(tx: Tx, type: SubjectType, id: string) {
  const row = type === 'offer' ? await tx.rows.get('offer_view', id) : await tx.rows.get('demand_view', id);
  if (!row) throw notFoundErr(type);
}

function cleanText(text: string): string {
  const t = text.trim();
  if (!t || t.length > NOTE_MAX_CHARS)
    throw new JourneyError(400, 'validation-failed', `a note is 1 to ${NOTE_MAX_CHARS} characters`);
  return t;
}

export async function listNotes(
  tx: Tx,
  p: StaffPrincipal,
  subjectType: SubjectType,
  subjectId: string,
  after: Position | undefined,
  limit: number,
): Promise<{ items: NoteDto[]; next: Position | null }> {
  await mustExist(tx, subjectType, subjectId);
  const rows = await tx.q.listSubjectNotes(subjectId, after, limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: await present(tx, page, p.userId),
    next: rows.length > limit && last ? { k: last.imported_at.toISOString(), id: last.id } : null,
  };
}

export async function addNote(tx: Tx, p: StaffPrincipal, body: { subjectType: SubjectType; subjectId: string; text: string }): Promise<NoteDto> {
  const text = cleanText(body.text);
  await mustExist(tx, body.subjectType, body.subjectId);
  const row = await tx.q.insertStaffNote({
    id: tx.newId(),
    subjectType: body.subjectType,
    subjectId: body.subjectId,
    authorUserId: p.userId,
    label: 'note',
    note: text,
    at: tx.now,
  });
  await tx.events.emit(
    'note.added.v1',
    { type: 'note', id: row.id },
    { noteId: row.id, subjectType: body.subjectType, subjectId: body.subjectId, authorUserId: p.userId },
  );
  return (await present(tx, [row], p.userId))[0]!;
}

async function ownEditable(tx: Tx, p: StaffPrincipal, id: string): Promise<SubjectNoteRow> {
  const n = await tx.q.getSubjectNote(id);
  if (!n) throw notFoundErr('note');
  if (n.source !== 'staff' || n.author_user_id !== p.userId) throw new JourneyError(403, 'not-own-note', 'only the author changes a note');
  if (!editable(n, p.userId, tx.now)) throw new JourneyError(409, 'note-locked', 'a note can be changed for 24 hours after it is written');
  return n;
}

export async function editNote(tx: Tx, p: StaffPrincipal, id: string, text: string): Promise<NoteDto> {
  const clean = cleanText(text);
  await ownEditable(tx, p, id);
  const row = await tx.q.editStaffNote(id, clean, tx.now);
  if (!row) throw notFoundErr('note');
  return (await present(tx, [row], p.userId))[0]!;
}

export async function deleteNote(tx: Tx, p: StaffPrincipal, id: string): Promise<void> {
  await ownEditable(tx, p, id);
  await tx.q.deleteStaffNote(id);
}
