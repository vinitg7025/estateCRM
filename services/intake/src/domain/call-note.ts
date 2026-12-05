// Call note reader (CR-014 step 5, brief §8.2 block 4, S5-1): "owner wants 3.2 cr, vacant, available from Jan,
// one parking" → proposed field values. Fixed rules only (no model); pure: text in, proposals out. Words the rules
// cannot place are left in the note. Nothing here stores or logs the text.
import { parseAreaText, parsePriceText } from './price.js';

export type NoteFieldKey =
  | 'salePriceInr'
  | 'rentMonthlyInr'
  | 'depositInr'
  | 'budgetInrMin'
  | 'budgetInrMax'
  | 'areaSqft'
  | 'bhk'
  | 'availableFrom'
  | 'readyNow'
  | 'moveInBy'
  | 'parking'
  | 'floor'
  | 'totalFloors'
  | 'furnishing'
  | 'negotiable'
  | 'ownerBroker';

export interface NoteField {
  key: NoteFieldKey;
  value: string | number | boolean;
  display: string;
  matched: string;
}

export interface NoteContext {
  subjectType: 'offer' | 'demand';
  dealType?: string | null;
  /** YYYY-MM-DD, IST. */
  today: string;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_LABEL = MONTHS.map((m) => m[0]!.toUpperCase() + m.slice(1));
const WORDS: Record<string, number> = { no: 0, zero: 0, one: 1, a: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5 };
const SQM_TO_SQFT = 10.7639;

/** 32,000,000 → "3.2 Cr"; 850,000 → "8.5 L"; smaller amounts in Indian digit grouping. */
export function formatInr(n: number): string {
  const trim = (x: number) => String(Number(x.toFixed(2)));
  if (n >= 1e7) return `${trim(n / 1e7)} Cr`;
  if (n >= 1e5) return `${trim(n / 1e5)} L`;
  return n.toLocaleString('en-IN');
}

const monthIndex = (word: string): number => {
  const w = word.toLowerCase();
  return MONTHS.findIndex((m) => m === w || (w.length >= 3 && m.startsWith(w) && w.length <= m.length));
};

/** Month name (with an optional year) → first day of its next occurrence: "Jan" on 2026-12-04 = 2027-01-01. */
export function nextMonthStart(month: number, year: number | null, today: string): string {
  const ty = Number(today.slice(0, 4));
  const tm = Number(today.slice(5, 7)) - 1;
  const y = year ?? (month < tm ? ty + 1 : ty);
  return `${y}-${String(month + 1).padStart(2, '0')}-01`;
}

const AMOUNT = /(?:rs\.?\s*|₹\s*)?\d[\d,]*(?:\.\d+)?\s*(?:cr(?:s|ore|ores)?|l(?:ac|acs|akh|akhs|k)?|k|thousand)\b(?:\s*\/?\s*(?:per\s*month|mo(?:nth)?|pm))?/i;

function clauses(text: string): string[] {
  return text
    .split(/[,;\n]+|\.(?!\d)\s+|\s+and\s+|\s+&\s+|\s+\+\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

export function parseCallNote(text: string, ctx: NoteContext): NoteField[] {
  const out: NoteField[] = [];
  const add = (f: NoteField) => {
    if (!out.some((x) => x.key === f.key)) out.push(f);
  };
  const rentDeal = /lease|rent/i.test(ctx.dealType ?? '');

  for (const clause of clauses(text)) {
    const lc = clause.toLowerCase();

    // deposit: "deposit 20 lakh"
    if (/\bdeposit\b/.test(lc)) {
      const p = parsePriceText(clause);
      if (p.min) add({ key: 'depositInr', value: p.min, display: formatInr(p.min), matched: clause });
      continue;
    }

    // parking: "one parking", "2 car parking", "parking for 2", "no parking"
    const park = /\b(no|zero|one|a|single|two|double|three|four|five|\d+)\s*(?:covered\s*)?(?:car\s*)?parking\b/.exec(lc) ?? /\bparking\s*(?:for|of|:)?\s*(\d+)\b/.exec(lc);
    if (park) {
      const raw = park[1]!;
      const n = /^\d+$/.test(raw) ? Number(raw) : (WORDS[raw] ?? null);
      if (n !== null && n <= 20) add({ key: 'parking', value: n, display: String(n), matched: park[0] });
    }

    // floor: "12th floor", "floor 12 of 20", "12 of 20 floors"
    const of = /\b(\d{1,3})(?:st|nd|rd|th)?\s*(?:floor)?\s*of\s*(\d{1,3})\s*(?:floors?|storeys?|stories)?/.exec(lc);
    if (of && /floor|storey|stories/.test(lc)) {
      add({ key: 'floor', value: Number(of[1]), display: of[1]!, matched: of[0] });
      add({ key: 'totalFloors', value: Number(of[2]), display: of[2]!, matched: of[0] });
    } else {
      const fl = /\b(\d{1,3})(?:st|nd|rd|th)\s*floor\b/.exec(lc) ?? /\bfloor\s*(?:no\.?|number)?\s*(\d{1,3})\b/.exec(lc);
      if (fl) add({ key: 'floor', value: Number(fl[1]), display: fl[1]!, matched: fl[0] });
    }

    // furnishing
    const furn = /\b(fully[- ]?furnished|semi[- ]?furnished|un[- ]?furnished|bare ?shell)\b/.exec(lc);
    if (furn) {
      const f = furn[1]!.replace(/[- ]/g, '');
      const value = f.startsWith('fully') ? 'Fully furnished' : f.startsWith('semi') ? 'Semi furnished' : 'Unfurnished';
      add({ key: 'furnishing', value, display: value, matched: furn[0] });
    }

    // negotiable
    if (/\b(not negotiable|non[- ]?negotiable|fixed price|no bargain)\b/.test(lc)) add({ key: 'negotiable', value: false, display: 'No', matched: clause });
    else if (/\b(negotiable|nego|negotiation)\b/.test(lc)) add({ key: 'negotiable', value: true, display: 'Yes', matched: clause });

    // owner or broker: only when said about the person, never "owner wants …"
    if (/\b(direct owner|owner himself|owner herself|is the owner|i am the owner|no broker|without (?:a )?broker)\b/.test(lc))
      add({ key: 'ownerBroker', value: 'Owner', display: 'Owner', matched: clause });
    else if (/\b(broker|agent)\b/.test(lc) && !/owner wants|owner is asking/.test(lc))
      add({ key: 'ownerBroker', value: 'Broker', display: 'Broker', matched: clause });

    // area: "1200 sq ft", "110 sqm carpet", "2 acres"
    const areaWord = /\d[\d,]*(?:\.\d+)?\s*(?:sq\.?\s*ft|sqft|sft|sq\.?\s*feet|sq\.?\s*m(?:eters?|etres?)?|sqm|sq\.?\s*y(?:ar)?d|acres?|guntas?|hectares?)\b/.exec(lc);
    if (areaWord) {
      const a = parseAreaText(areaWord[0]);
      if (a.min) {
        const sqm = /sq\.?\s*m(?:eters?|etres?)?\b|sqm/.test(areaWord[0]);
        const v = sqm ? Math.round(a.min * SQM_TO_SQFT) : a.min;
        add({ key: 'areaSqft', value: v, display: `${v.toLocaleString('en-IN')} sq ft`, matched: areaWord[0] });
      }
    }

    // BHK: "3bhk", "2.5 bhk"
    const bhk = /\b(\d(?:\.\d)?)\s*bhk\b/.exec(lc);
    if (bhk) add({ key: 'bhk', value: Number(bhk[1]), display: `${bhk[1]} BHK`, matched: bhk[0] });

    // price, rent or budget: any "<amount> <unit>" that is not an area or the deposit
    if (AMOUNT.test(clause) && !areaWord) {
      const monthly = rentDeal || /\b(rent|per\s*month|\/\s*mo|pm|monthly)\b/.test(lc);
      const p = parsePriceText(clause, { rent: monthly && ctx.subjectType === 'offer' });
      if (p.min !== null) {
        if (ctx.subjectType === 'demand') {
          if (p.max !== null) {
            add({ key: 'budgetInrMin', value: p.min, display: formatInr(p.min), matched: clause });
            add({ key: 'budgetInrMax', value: p.max, display: formatInr(p.max), matched: clause });
          } else add({ key: 'budgetInrMax', value: p.min, display: formatInr(p.min), matched: clause });
        } else add({ key: monthly ? 'rentMonthlyInr' : 'salePriceInr', value: p.min, display: monthly ? `${formatInr(p.min)}/month` : formatInr(p.min), matched: clause });
      }
    }

    // timing: "available from Jan", "ready to move", "move in by March 2027", "immediately"
    const ready = /\b(ready now|ready to move|ready possession|immediate(?:ly)?|available now|available immediately|rtm)\b/.exec(lc);
    if (ready) add({ key: 'readyNow', value: true, display: 'Ready now', matched: ready[0] });
    else {
      const when = /\b(?:available|possession|move[- ]?in|shift(?:ing)?|from|by|in|after)\s+(?:from\s+|in\s+|by\s+|the\s+)?(?:early\s+|mid\s+|end of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s*,?\s*(20\d\d))?/.exec(lc);
      if (when && /avail|possess|move|shift|ready|from|need|want|by/.test(lc)) {
        const m = monthIndex(when[1]!);
        if (m >= 0) {
          const date = nextMonthStart(m, when[2] ? Number(when[2]) : null, ctx.today);
          const display = `${MONTH_LABEL[m]} ${date.slice(0, 4)}`;
          add({ key: ctx.subjectType === 'demand' ? 'moveInBy' : 'availableFrom', value: date, display, matched: when[0] });
        }
      }
    }
  }
  return out;
}
