// CR-014 step 6 (brief §12.2): the change text on a Dashboards tile.
import { describe, expect, it } from 'vitest';
import { changeText } from '../../src/ui/dashboards/OverviewView';

describe('changeText', () => {
  it('"+312 vs last week", a fall, and no change', () => {
    expect(changeText({ changeVsPrevious: 312, unit: 'count' }, 'last week')).toBe('+312 vs last week');
    expect(changeText({ changeVsPrevious: -4, unit: 'count' }, 'yesterday')).toBe('−4 vs yesterday');
    expect(changeText({ changeVsPrevious: 0, unit: 'count' }, 'last month')).toBe('±0 vs last month');
  });
  it('percent points, and nothing when there is no previous value', () => {
    expect(changeText({ changeVsPrevious: 12.5, unit: 'pct' }, 'last week')).toBe('+12.5 pts vs last week');
    expect(changeText({ changeVsPrevious: null, unit: 'count' }, 'last week')).toBeNull();
    expect(changeText({ unit: 'count' }, 'last week')).toBeNull();
  });
});
