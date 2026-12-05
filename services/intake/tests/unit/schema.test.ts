// Domain: standard schema, strict/mapping detection (D-15, LLD §4.2), fingerprints, suggestions, mapping rules.
import { describe, expect, it } from 'vitest';
import { EXTRACTOR_COLUMNS } from '@11e/testing';
import {
  STANDARD_COLUMNS,
  OPTIONAL_STANDARD_COLUMNS,
  chooseLoadSheet,
  headerFingerprint,
  isStrictHeader,
  normaliseHeader,
  suggestMapping,
  validateMapping,
} from '../../src/domain/schema.js';

describe('standard schema', () => {
  it('has the 91 Appendix C columns (as the synthetic generator) plus the 8 of the 97-column master file (CR-014 step 2)', () => {
    expect(STANDARD_COLUMNS).toHaveLength(99);
    expect([...STANDARD_COLUMNS].slice(0, 91)).toEqual([...EXTRACTOR_COLUMNS]);
  });

  it('normalises headers: trim, lower-case, spaces and hyphens to _', () => {
    expect(normaliseHeader('  Record ID ')).toBe('record_id');
    expect(normaliseHeader('Follow-Up  Date')).toBe('follow_up_date');
  });
});

describe('strict vs mapping mode', () => {
  it('is strict only when the normalised header set equals the 91 names, in any order and case', () => {
    const shuffled = [...STANDARD_COLUMNS].reverse().map((c) => c.toUpperCase().replace(/_/g, ' '));
    expect(isStrictHeader(shuffled)).toBe(true);
  });

  it('accepts the 89, 91 and 97-column headers and any mix of the optional columns; no repeats or strangers (CR-014 step 2)', () => {
    const legacy = STANDARD_COLUMNS.filter((c) => !OPTIONAL_STANDARD_COLUMNS.includes(c));
    expect(legacy).toHaveLength(89);
    expect(isStrictHeader(legacy)).toBe(true);
    expect(isStrictHeader([...legacy, 'building_name'])).toBe(true);
    expect(isStrictHeader([...legacy, 'groups_seen', 'senders_seen', 'source_time', 'floor_number', 'floor_band', 'parking_count', 'mandate', 'is_forwarded'])).toBe(true);
    expect(isStrictHeader([...legacy, 'floor', 'floor'])).toBe(false);
    expect(isStrictHeader([...legacy, 'something_else'])).toBe(false);
    expect(isStrictHeader(legacy.slice(1))).toBe(false);
  });

  it('offers building_name and floor as mapping targets', () => {
    expect(suggestMapping(['Building Name', 'Floor'])).toEqual({ 'Building Name': 'building_name', Floor: 'floor' });
  });

  it('is mapping mode with a missing, an extra or a repeated column (Q-I1)', () => {
    expect(isStrictHeader(STANDARD_COLUMNS.slice(1))).toBe(false);
    expect(isStrictHeader([...STANDARD_COLUMNS, 'extra'])).toBe(false);
    expect(isStrictHeader([...STANDARD_COLUMNS.slice(1), 'record_id'])).toBe(false);
  });

  it('fingerprints ignore order, case and spacing', () => {
    expect(headerFingerprint(['Mobile', 'Name', 'Lead ID'])).toBe(
      headerFingerprint(['lead_id', 'name ', 'MOBILE']),
    );
    expect(headerFingerprint(['a'])).not.toBe(headerFingerprint(['b']));
  });

  it('loads the Leads sheet, else the first data sheet', () => {
    expect(chooseLoadSheet(['run_log', 'leads', 'migration_map'])).toBe('leads');
    expect(chooseLoadSheet(['migration_map', 'Sheet1'])).toBe('Sheet1');
    expect(chooseLoadSheet([])).toBeNull();
  });
});

describe('suggested mapping', () => {
  it('uses exact names, then synonyms, and never maps a single-use target twice', () => {
    expect(
      suggestMapping([
        'Lead ID',
        'Mobile',
        'Alternate Number',
        'Rent',
        'Campaign',
        'record_scope',
        'rent',
        'Colour',
      ]),
    ).toEqual({
      'Lead ID': 'external_id',
      Mobile: 'phones',
      'Alternate Number': 'phones',
      Rent: 'rent_monthly_inr_min',
      Campaign: 'campaign_ref',
      record_scope: 'record_scope',
      rent: null,
      Colour: null,
    });
  });

  it('prefers the matching template', () => {
    expect(suggestMapping(['Col A', 'Col B'], { 'Col A': 'raw_text', 'Col B': null })).toEqual({
      'Col A': 'raw_text',
      'Col B': null,
    });
  });
});

describe('mapping validation (LLD §4.2 step 5)', () => {
  const headers = ['Name', 'Mobile', 'Mobile 2', 'Text', 'Type', 'Campaign'];
  it('accepts multi-mapped phones and a classifier input', () => {
    expect(
      validateMapping(
        { Name: 'contact_name', Mobile: 'phones', 'Mobile 2': 'phones', Text: 'raw_text' },
        {},
        'Direct',
        headers,
      ),
    ).toEqual([]);
  });

  it('rejects a single-use target used twice, unknown columns and a missing classifier input', () => {
    const codes = validateMapping(
      { Name: 'contact_name', Mobile: 'contact_name', Nope: 'phones' },
      {},
      'Direct',
      headers,
    ).map((i) => i.code);
    expect(codes).toEqual(['duplicate-target', 'unknown-column', 'classifier-input-missing']);
  });

  it('accepts record_scope as a constant, but only a vocabulary value', () => {
    expect(validateMapping({ Name: 'contact_name' }, { recordScope: 'property' }, 'Direct', headers)).toEqual(
      [],
    );
    expect(
      validateMapping({ Name: 'contact_name' }, { recordScope: 'House' }, 'Direct', headers)[0]?.code,
    ).toBe('value-not-in-list');
  });

  it('requires a Digi reference when the header has a candidate column', () => {
    const map = { Text: 'raw_text' };
    expect(validateMapping(map, {}, 'Digi', headers).map((i) => i.code)).toEqual(['digi-reference-missing']);
    expect(validateMapping({ ...map, Campaign: 'campaign_ref' }, {}, 'Digi', headers)).toEqual([]);
    expect(validateMapping(map, {}, 'Digi', ['Text'])).toEqual([]);
  });
});

describe('built-in 38-column daily layout (CR-014 S2-6)', () => {
  it('maps the daily CSV header and ignores other layouts', async () => {
    const { DAILY_38_MAP, builtInMapFor, suggestMapping } = await import('../../src/domain/schema.js');
    const header = Object.keys(DAILY_38_MAP);
    expect(header).toHaveLength(38);
    const map = builtInMapFor(header)!;
    expect(map['raw_ad_text']).toBe('raw_text');
    expect(map['phone_numbers']).toBe('phones');
    expect(suggestMapping(header, map)['location']).toBe('locality');
    expect(builtInMapFor(header.slice(1))).toBeUndefined();
    expect(builtInMapFor(['phone', 'locality', 'price', 'text'])).toBeUndefined();
  });
});

describe('suggested mapping stays inside the Mapping contract (CR-014 step 2)', () => {
  it('never suggests lead_status or follow_up_date', async () => {
    const { suggestMapping } = await import('../../src/domain/schema.js');
    const m = suggestMapping(['lead_status', 'follow_up_date', 'mandate', 'raw_text']);
    expect(m['lead_status']).toBeNull();
    expect(m['follow_up_date']).toBeNull();
    expect(m['mandate']).toBe('mandate');
  });
});
