// Deal Desk domain (CR-021): eligibility, classification, the masked card and its key allow-list.
import { describe, expect, it } from 'vitest';
import {
  MANDATE_KEYS,
  dealDeskDealType,
  dealDeskLocation,
  dealDeskMandate,
  dealDeskReasons,
  dealDeskSegment,
  dealDeskTitle,
} from '../../src/domain/dealDesk.js';
import { offer } from './fixtures.js';

const card = (over: Parameters<typeof offer>[0] = {}) =>
  dealDeskMandate({
    offer: offer(over),
    publicId: 'L-AB12CD34EF',
    sharedAt: new Date('2026-12-18T10:00:00Z'),
    updatedAt: new Date('2026-12-18T10:00:00Z'),
  });

describe('eligibility (D4)', () => {
  it('passes with segment, deal type, locality and a price', () => {
    expect(dealDeskReasons(offer())).toEqual([]);
  });
  it('never blocks on missing information (CR-024): no price, yield, area, locality or property type', () => {
    const bare = offer({ rentMonthlyInrMin: null, rentMonthlyInrMax: null, areaSqftMin: null, areaSqftMax: null, locality: null, micromarket: null, city: null, segment: null, propertyTypes: [], bhkMin: null, bhkMax: null, furnishing: null });
    expect(dealDeskReasons(bare)).toEqual([]);
    const card = dealDeskMandate({ offer: bare, publicId: 'L-AB12CD34EF', sharedAt: new Date(), updatedAt: new Date() });
    expect(card).toMatchObject({ segment: 'Residential', title: 'Off-Market Mandate', price: null, area: null, yieldPct: null });
    expect(card.location.line).toBe('Mumbai & MMR');
    expect(card.summary.length).toBeGreaterThan(0);
  });
  it('still needs a confirmed in-scope side', () => {
    expect(dealDeskReasons(offer({ sideConfirmed: false }))).toContain('side_unconfirmed');
    expect(dealDeskReasons(offer({ inScope: false }))).toContain('out_of_scope');
  });
  it('refuses closed, unwilling, voided and merged offers, but not expired ones (CR-022)', () => {
    expect(dealDeskReasons(offer({ commercialStatus: 'Closed' }))).toContain('closed');
    expect(dealDeskReasons(offer({ lifeStage: 'Expired' }))).toEqual([]);
    expect(dealDeskReasons(offer({ sourceUnwilling: true }))).toContain('source_unwilling');
    expect(dealDeskReasons(offer({ voidedReason: 'duplicate' }))).toContain('voided');
    expect(dealDeskReasons(offer({ mergedIntoId: 'x' }))).toContain('merged');
  });
  it('does not ask for a contact or a photo: the card shows neither', () => {
    expect(dealDeskReasons(offer({ hasContact: false, hasRealPhotos: false, recordStage: 'Captured' }))).toEqual([]);
  });
});

describe('classification', () => {
  it('maps the CRM vocabulary to the four asset classes', () => {
    expect(dealDeskSegment(offer({ segment: 'Land', propertyTypes: [] }))).toBe('Land & Plots');
    expect(dealDeskSegment(offer({ segment: 'Industrial', propertyTypes: ['Warehouse'] }))).toBe('Industrial');
    expect(dealDeskSegment(offer({ segment: 'Commercial', propertyTypes: ['Office'] }))).toBe('Commercial');
    expect(dealDeskSegment(offer({ segment: 'Commercial', propertyTypes: ['Warehouse'] }))).toBe('Industrial');
    expect(dealDeskSegment(offer())).toBe('Residential');
  });
  it('gives Sale, Lease or Sale|Lease', () => {
    expect(dealDeskDealType(offer({ dealType: 'Sale', salePriceInrMin: 1, rentMonthlyInrMin: null, rentMonthlyInrMax: null }))).toBe('Sale');
    expect(dealDeskDealType(offer({ dealType: 'Lease' }))).toBe('Lease');
    expect(dealDeskDealType(offer({ dealType: 'Sale', salePriceInrMin: 5_00_00_000, rentMonthlyInrMin: 90000 }))).toBe('Sale|Lease');
  });
});

describe('the card', () => {
  it('composes the title without the locality, with a fallback', () => {
    expect(dealDeskTitle(offer({ bhkMin: 2, bhkMax: 3, furnishing: 'Semi Furnished' }))).toBe('2–3 BHK Semi Furnished Apartment');
    expect(dealDeskTitle(offer({ bhkMin: null, bhkMax: null, furnishing: null, propertyTypes: [] }))).toBe('Off-Market Mandate');
    expect(dealDeskTitle(offer())).not.toContain('Andheri');
  });
  it('writes the location line without repeating the city', () => {
    expect(dealDeskLocation(offer({ locality: 'Andheri West', city: 'Mumbai' })).line).toBe('Andheri West, Mumbai');
    expect(dealDeskLocation(offer({ locality: 'Navi Mumbai', city: 'Mumbai' })).line).toBe('Navi Mumbai');
    expect(dealDeskLocation(offer({ locality: null, micromarket: null, city: null })).line).toBe('Mumbai & MMR');
  });
  it('shows the ticket for a sale and the asking lease for a rent, never for neither', () => {
    const sale = card({ dealType: 'Sale', salePriceInrMin: 7_40_00_000, salePriceInrMax: 7_40_00_000, rentMonthlyInrMin: null, rentMonthlyInrMax: null });
    expect(sale?.price).toEqual({ label: 'INDICATIVE TICKET', amountInr: 7_40_00_000, display: '₹7.4 Cr' });
    expect(card()?.price).toMatchObject({ label: 'ASKING LEASE', display: '₹45,000/mo' });
    const none = card({ rentMonthlyInrMin: null, rentMonthlyInrMax: null, yieldPct: 6.8 });
    expect(none?.price).toBeNull();
    expect(none?.yieldPct).toBe(6.8);
  });
  it('formats area in Indian grouping and land as acreage', () => {
    expect(card({ areaSqftMin: 3150, areaSqftMax: 3150 })?.area).toMatchObject({ label: 'CARPET AREA', display: '3,150 sq.ft' });
    expect(card({ areaSqftMin: 1100, areaSqftMax: 1550 })?.area?.display).toBe('1,100 – 1,550 sq.ft');
    const land = card({ segment: 'Land', propertyTypes: [], landAreaSqft: 108_900, areaSqftMin: null, areaSqftMax: null });
    expect(land?.area).toMatchObject({ label: 'PLOT ACREAGE', display: '2.5 Acres' });
  });
  it('marks institutional-tier deals: yield, ≥ ₹10 Cr, ≥ ₹10 L a month, or pre-leased', () => {
    expect(card()?.institutional).toBe(false);
    expect(card({ yieldPct: 6.5 })?.institutional).toBe(true);
    expect(card({ dealType: 'Sale', salePriceInrMin: 12_00_00_000, rentMonthlyInrMin: null, rentMonthlyInrMax: null })?.institutional).toBe(true);
    expect(card({ rentMonthlyInrMin: 12_00_000 })?.institutional).toBe(true);
    expect(card({ dealType: 'Sale', salePriceInrMin: 2_00_00_000, tenancyStatus: 'Tenanted', rentMonthlyInrMin: null, rentMonthlyInrMax: null })).toMatchObject({ preLeased: true, institutional: true });
  });
  it('drops placeholder specs instead of showing filler', () => {
    const c = card({ possessionStatus: 'N/A' as never, floorBand: null, parking: 0 });
    expect(c).toMatchObject({ status: null, floor: null, parking: null });
  });
  it('carries no contact, owner, building, unit or address, and the summary no digits that read as a phone', () => {
    const c = card({ advertiserType: 'Owner', amenities: ['Sea View'] }) as unknown as Record<string, unknown>;
    const forbidden = /contact|phone|mobile|whatsapp|email|owner|seller|landlord|client|broker|agent|internal|building|project|society|tower|wing|flat|unit_no|door|address/i;
    const keys = (v: unknown): string[] =>
      Array.isArray(v)
        ? v.flatMap(keys)
        : v && typeof v === 'object'
          ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)])
          : [];
    for (const k of keys(c)) {
      expect(forbidden.test(k), `key ${k}`).toBe(false);
      expect(MANDATE_KEYS as readonly string[]).toContain(k);
    }
    expect(JSON.stringify(c)).not.toMatch(/\d{10}/);
  });
});
