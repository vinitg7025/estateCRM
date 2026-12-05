// Indian price entry (brief §8.3 field 5): "4.65cr", "4.65 crore", "85L", "85 lakh", "99 lacs", "2.75L/mo", "95K",
// "6,85,00,000". Saved in rupees. Pure.

export interface ParsedPrice {
  inr: number;
  monthly: boolean;
}

const UNITS: [RegExp, number][] = [
  [/^(cr|crs|crore|crores)$/, 1e7],
  [/^(l|lac|lacs|lakh|lakhs)$/, 1e5],
  [/^(k|thousand)$/, 1e3],
];

export function parsePrice(text: string): ParsedPrice | null {
  const raw = text.trim().toLowerCase().replace(/₹|rs\.?|inr/g, '').trim();
  if (!raw) return null;
  const monthly = /(\/\s*(mo|month|pm)|per\s*month|p\.?m\.?)$/.test(raw);
  const body = raw.replace(/(\/\s*(mo|month|pm)|per\s*month|p\.?m\.?)$/, '').trim();
  const m = /^([\d,]*\.?\d+)\s*([a-z]*)$/.exec(body);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2] ?? '';
  if (!unit) return { inr: Math.round(n), monthly };
  const hit = UNITS.find(([re]) => re.test(unit));
  return hit ? { inr: Math.round(n * hit[1]), monthly } : null;
}
