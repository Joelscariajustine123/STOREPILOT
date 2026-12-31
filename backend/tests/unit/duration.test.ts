import { describe, expect, it } from 'vitest';
import { durationToSeconds } from '../../src/config/duration.js';

describe('durationToSeconds', () => {
  it.each([
    ['30s', 30],
    ['15m', 900],
    ['12h', 43200],
    ['30d', 2592000],
  ])('converts %s to %i seconds', (input, expected) => {
    expect(durationToSeconds(input)).toBe(expected);
  });

  it('rejects malformed durations', () => {
    expect(() => durationToSeconds('15 minutes')).toThrow(/Invalid duration/);
    expect(() => durationToSeconds('10w')).toThrow(/Invalid duration/);
  });
});
