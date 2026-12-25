import { describe, expect, it } from 'vitest';
import { DIGITS, fmtCount, fmtNum, fmtQuantity, fmtScale, fmtShare, MISSING, quantityUnit, type Quantity } from '../src/core/format';

describe('number formatting', () => {
  it('writes fixed decimals without thousands separators', () => {
    expect(fmtNum(1.23456, 3)).toBe('1.235');
    expect(fmtNum(40, 3)).toBe('40.000');
    expect(fmtNum(1234567.891, 2)).toBe('1234567.89');
    expect(fmtNum(-2.5, 1)).toBe('-2.5');
    expect(fmtNum(12.4, 0)).toBe('12');
  });

  it('drops the sign of a negative zero', () => {
    expect(fmtNum(-0.0001, 3)).toBe('0.000');
    expect(fmtNum(-0, 2)).toBe('0.00');
    expect(fmtNum(-0.4, 0)).toBe('0');
  });

  it('shows missing values as an em dash', () => {
    expect(MISSING).toBe('—');
    for (const v of [null, undefined, NaN, Infinity, -Infinity]) {
      expect(fmtNum(v, 3)).toBe('—');
      expect(fmtCount(v)).toBe('—');
      expect(fmtQuantity('length', v, 'mm')).toBe('—');
    }
  });

  it('gives each kind of quantity its own decimals', () => {
    expect(DIGITS).toEqual({ length: 3, coord: 3, area: 2, volume: 2, percent: 2, angle: 1, ratio: 3 });
    expect(fmtQuantity('length', 20, 'mm')).toBe('20.000');
    expect(fmtQuantity('coord', -1.23456, 'mm')).toBe('-1.235');
    expect(fmtQuantity('area', 2800, 'mm')).toBe('2800.00');
    expect(fmtQuantity('volume', 8000, 'mm')).toBe('8000.00');
    expect(fmtQuantity('angle', 37.24)).toBe('37.2');
    expect(fmtQuantity('ratio', 0.92857)).toBe('0.929');
    expect(fmtQuantity('percent', 0.92714)).toBe('0.93');
  });

  it('a length, an area or a volume has more decimals in a larger unit, so that it is as fine; an angle has not', () => {
    // EXP18: 4891.8 mm³
    expect(fmtQuantity('volume', 4891.8, 'mm')).toBe('4891.80');
    expect(fmtQuantity('volume', 4891.8e-9, 'm')).toBe('0.00000489180');
    expect(['length', 'coord', 'area', 'volume'].map((k) => fmtQuantity(k as Quantity, 0.0123456789, 'm'))).toEqual(['0.012346', '0.012346', '0.01234568', '0.01234567890']);
    expect(['length', 'coord', 'area', 'volume'].map((k) => fmtQuantity(k as Quantity, 1.23456789, 'cm'))).toEqual(['1.2346', '1.2346', '1.2346', '1.23457']);
    expect(['length', 'coord', 'area', 'volume'].map((k) => fmtQuantity(k as Quantity, 1.23456789, 'in'))).toEqual(['1.2346', '1.2346', '1.23457', '1.234568']);
    expect(['length', 'area', 'volume'].map((k) => fmtQuantity(k as Quantity, 1.23456789, ''))).toEqual(['1.235', '1.23', '1.23']);
    expect(['angle', 'ratio', 'percent'].map((k) => fmtQuantity(k as Quantity, 1.23456789, 'm'))).toEqual(['1.2', '1.235', '1.23']);
  });

  it('a scale bar has the decimals its length needs', () => {
    expect([20, 5, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005].map(fmtScale)).toEqual(['20', '5', '1', '0.50', '0.20', '0.10', '0.05', '0.02', '0.01', '0.005', '0.002', '0.001', '0.0005']);
  });

  it('writes a share of a whole in whole percent', () => {
    expect([fmtShare(88.9), fmtShare(0), fmtShare(100), fmtShare(null)]).toEqual(['89%', '0%', '100%', '—']);
  });

  it('writes counts with thousands separators', () => {
    expect(fmtCount(0)).toBe('0');
    expect(fmtCount(999)).toBe('999');
    expect(fmtCount(1000)).toBe('1,000');
    expect(fmtCount(1234567)).toBe('1,234,567');
    expect(fmtCount(-1234)).toBe('-1,234');
    expect(fmtCount(2_000_000.4)).toBe('2,000,000');
    // the same as the status bar has always written them
    expect(fmtCount(1234567)).toBe((1234567).toLocaleString('en-US'));
  });

  it('names the unit of each quantity', () => {
    expect(quantityUnit('length', 'mm')).toBe('mm');
    expect(quantityUnit('coord', 'in')).toBe('in');
    expect(quantityUnit('area', 'mm')).toBe('mm²');
    expect(quantityUnit('volume', 'cm')).toBe('cm³');
    expect(quantityUnit('angle', 'mm')).toBe('°');
    expect(quantityUnit('angle', '')).toBe('°');
    expect(quantityUnit('ratio', 'mm')).toBe('');
    expect(quantityUnit('percent', '')).toBe('%');
    // no stated unit, none shown
    expect(quantityUnit('length', '')).toBe('');
    expect(quantityUnit('area', '')).toBe('');
  });
});
