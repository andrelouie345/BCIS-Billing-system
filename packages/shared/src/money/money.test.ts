import { describe, it, expect } from 'vitest';
import { Money } from './money.js';

describe('Money Utility', () => {
  it('correctly creates from integer centavos and bigint', () => {
    const m1 = Money.fromCentavos(123456n);
    expect(m1.centavos).toBe(123456n);
    expect(m1.format()).toBe('₱1,234.56');
    expect(m1.toDecimalString()).toBe('1234.56');

    const m2 = Money.fromCentavos(500);
    expect(m2.centavos).toBe(500n);
    expect(m2.format()).toBe('₱5.00');
  });

  it('correctly parses peso strings and handles formatting symbols', () => {
    expect(Money.fromPesos('1,234.56').centavos).toBe(123456n);
    expect(Money.fromPesos('₱1,234.56').centavos).toBe(123456n);
    expect(Money.fromPesos('999').centavos).toBe(99900n);
    expect(Money.fromPesos('999.5').centavos).toBe(99950n);
    expect(Money.fromPesos('0.05').centavos).toBe(5n);
    expect(Money.fromPesos('-1,500.25').centavos).toBe(-150025n);
    expect(Money.fromPesos('-₱1,500.25').format()).toBe('-₱1,500.25');
  });

  it('performs exact addition and subtraction without floating-point errors', () => {
    // 0.1 + 0.2 in floats is 0.30000000000000004, in Money it must be exact 0.30
    const m1 = Money.fromPesos('0.10');
    const m2 = Money.fromPesos('0.20');
    const sum = m1.add(m2);
    expect(sum.centavos).toBe(30n);
    expect(sum.format()).toBe('₱0.30');

    const sub = sum.subtract(Money.fromPesos('0.05'));
    expect(sub.centavos).toBe(25n);
    expect(sub.format()).toBe('₱0.25');
  });

  it('compares amounts properly', () => {
    const a = Money.fromPesos('100.00');
    const b = Money.fromPesos('100.00');
    const c = Money.fromPesos('50.00');

    expect(a.equals(b)).toBe(true);
    expect(a.greaterThan(c)).toBe(true);
    expect(c.lessThan(a)).toBe(true);
    expect(a.greaterThanOrEqual(b)).toBe(true);
  });

  it('allocates amounts proportionally without losing single centavos', () => {
    const total = Money.fromPesos('100.00'); // 10,000 centavos
    // Divide into 3 equal parts (100 / 3 = 33.333...)
    const parts = total.allocateProportionally([1, 1, 1]);
    expect(parts.length).toBe(3);
    const sumAllocated = parts.reduce((acc, p) => acc.add(p), Money.zero());
    expect(sumAllocated.centavos).toBe(10000n);
    // Largest remainder gets the extra cent: 33.34, 33.33, 33.33
    expect(parts.map((p) => p.format())).toEqual(['₱33.34', '₱33.33', '₱33.33']);
  });
});
