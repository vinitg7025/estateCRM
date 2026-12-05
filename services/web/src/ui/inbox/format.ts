// Inbox cell formats (brief §7.3): Indian prices (6.85 Cr, 99 L, 2.75 L per month), area with type, phone display,
// WhatsApp links, "Seen in" and the CSV download. Pure except downloadCsv.
interface PriceRow {
  priceKind: 'sale' | 'rent' | 'budget' | 'budget_rent';
  priceInrMin?: number | null | undefined;
  priceInrMax?: number | null | undefined;
}
interface AreaRow {
  areaSqftMin?: number | null | undefined;
  areaSqftMax?: number | null | undefined;
  areaBasis?: string | null | undefined;
}

/** 68,500,000 → "6.85 Cr"; 9,900,000 → "99 L"; 95,000 → "95,000". */
export function indian(v: number): string {
  const t = (n: number) => String(Number(n.toFixed(2)));
  if (v >= 1e7) return `${t(v / 1e7)} Cr`;
  if (v >= 1e5) return `${t(v / 1e5)} L`;
  return Math.round(v).toLocaleString('en-IN');
}

export function priceText(r: PriceRow): string | null {
  const lo = r.priceInrMin ?? null;
  const hi = r.priceInrMax ?? null;
  if (lo === null && hi === null) return null;
  const range = lo !== null && hi !== null && hi !== lo ? `${indian(lo)} to ${indian(hi)}` : indian((lo ?? hi) as number);
  const upTo = r.priceKind.startsWith('budget') && lo === null ? `up to ${range}` : range;
  return r.priceKind === 'rent' || r.priceKind === 'budget_rent' ? `${upTo} per month` : upTo;
}

const BASIS: Record<string, string> = { Carpet: 'carpet', Builtup: 'built up', Saleable: 'saleable' };

export function areaText(r: AreaRow): string {
  const lo = r.areaSqftMin ?? null;
  const hi = r.areaSqftMax ?? null;
  if (lo === null && hi === null) return '';
  const n = (v: number) => Math.round(v).toLocaleString('en-IN');
  const range = lo !== null && hi !== null && hi !== lo ? `${n(lo)} to ${n(hi)}` : n((lo ?? hi) as number);
  return `${range} sq ft${r.areaBasis ? ` ${BASIS[r.areaBasis] ?? r.areaBasis.toLowerCase()}` : ''}`;
}

export const digitsOnly = (s: string) => s.replace(/\D/g, '');

/** +919870009777 → "98700 09777"; other numbers as stored. */
export function displayPhone(e164: string): string {
  const d = digitsOnly(e164);
  if (d.length === 12 && d.startsWith('91')) return `${d.slice(2, 7)} ${d.slice(7)}`;
  return e164;
}

export const waLink = (e164: string) => `https://wa.me/${digitsOnly(e164)}`;

const SHORT: Record<string, string> = { 'Times of India': 'TOI', 'Hindustan Times': 'HT', 'Mid-Day': 'MD', 'Mid Day': 'MD' };

export function seenText(r: { seenIn: { sourceName: string | null; date: string | null; timesSeen: number } }): string {
  const name = r.seenIn.sourceName ? (SHORT[r.seenIn.sourceName] ?? r.seenIn.sourceName) : '';
  const d = r.seenIn.date ? new Date(`${r.seenIn.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
  const again = r.seenIn.timesSeen > 1 ? `, +${r.seenIn.timesSeen - 1} seen` : '';
  return [name, d].filter(Boolean).join(' ') + again;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The selected rows with every column, as a CSV that Excel opens (step 1; a real .xlsx comes with the export work). */
export function downloadCsv(rows: Record<string, unknown>[], fileName: string): void {
  const flat = rows.map((r) => {
    const { contact, seenIn, ...rest } = r as Record<string, unknown> & {
      contact: { phones: string[]; whatsappPhone: string | null; emails: string[] } | null;
      seenIn: { sourceName: string | null; date: string | null; timesSeen: number };
    };
    return {
      ...rest,
      phones: contact?.phones.join(' ') ?? '',
      whatsapp: contact?.whatsappPhone ?? '',
      emails: contact?.emails.join(' ') ?? '',
      seenSource: seenIn.sourceName ?? '',
      seenDate: seenIn.date ?? '',
      timesSeen: seenIn.timesSeen,
    };
  });
  const headers = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const lines = [headers.join(','), ...flat.map((r) => headers.map((h) => csvCell((r as Record<string, unknown>)[h])).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
