// Share on Deal Desk (CR-021): the card's KPI line and who sees the button.
import { describe, expect, it } from 'vitest';
import { DEAL_DESK_ROLES, kpiText } from '../../src/ui/dealdesk/DealDeskShare';

const base = {
  ref: 'L-AB12CD34EF',
  segment: 'Residential',
  dealType: 'Sale',
  propertyTypes: [],
  title: 't',
  location: { locality: null, city: null, line: 'Mumbai & MMR' },
  summary: 's',
  price: null,
  yieldPct: null,
  preLeased: false,
  area: null,
  floor: null,
  parking: null,
  status: null,
  institutional: false,
  sharedAt: '2026-12-18T00:00:00Z',
  updatedAt: '2026-12-18T00:00:00Z',
} as never;

describe('kpiText', () => {
  it('prefers the ticket, then yield, then area, then the post-NDA note', () => {
    expect(kpiText({ ...(base as object), price: { label: 'INDICATIVE TICKET', amountInr: 1, display: '₹7.4 Cr' } } as never)).toBe('Indicative ticket ₹7.4 Cr');
    expect(kpiText({ ...(base as object), price: { label: 'ASKING LEASE', amountInr: 1, display: '₹85 L/mo' } } as never)).toBe('Asking lease ₹85 L/mo');
    expect(kpiText({ ...(base as object), yieldPct: 6.8 } as never)).toBe('~6.8% net yield');
    expect(kpiText({ ...(base as object), area: { label: 'PLOT ACREAGE', display: '2.5 Acres' } } as never)).toBe('plot acreage 2.5 Acres');
    expect(kpiText(base)).toBe('Full dossier post-NDA');
  });
});

describe('who may share', () => {
  it('is Admin, Manager and Supply agent only', () => {
    expect(DEAL_DESK_ROLES).toEqual(['Admin', 'Manager', 'Supply agent']);
  });
});
