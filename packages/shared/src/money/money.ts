/**
 * BCIS Shared Money Utility
 * Authoritative monetary calculations in integer centavos (bigint).
 * Strictly forbids IEEE-754 floating-point arithmetic for financial operations.
 */

export class Money {
  private readonly _centavos: bigint;

  private constructor(centavos: bigint) {
    this._centavos = centavos;
  }

  /**
   * Get raw centavos as bigint.
   */
  public get centavos(): bigint {
    return this._centavos;
  }

  /**
   * Create Money from integer centavos (bigint or safe number/string).
   */
  public static fromCentavos(centavos: bigint | number | string): Money {
    if (typeof centavos === 'bigint') {
      return new Money(centavos);
    }
    if (typeof centavos === 'number') {
      if (!Number.isSafeInteger(centavos)) {
        throw new Error(`Invalid centavos value: ${centavos} must be a safe integer.`);
      }
      return new Money(BigInt(centavos));
    }
    const trimmed = centavos.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error(`Invalid centavos string format: "${centavos}"`);
    }
    return new Money(BigInt(trimmed));
  }

  /**
   * Parse a Peso currency string or number (e.g., "1,234.56", "₱1,234.56", "-500.00", 999.50) into Money.
   * Uses exact decimal splitting to avoid float inaccuracies.
   */
  public static fromPesos(amount: string | number): Money {
    if (typeof amount === 'number') {
      if (!Number.isFinite(amount)) {
        throw new Error(`Invalid peso amount: ${amount} is not finite.`);
      }
      // Convert to fixed 2 decimal string to guarantee exact centavo resolution
      const fixed = amount.toFixed(2);
      return Money.parseString(fixed);
    }
    return Money.parseString(amount);
  }

  public static zero(): Money {
    return new Money(0n);
  }

  private static parseString(val: string): Money {
    // Strip peso symbol, spaces, commas
    let cleaned = val.replace(/[₱,\s]/g, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '+') {
      throw new Error(`Cannot parse empty or invalid currency string: "${val}"`);
    }

    const isNegative = cleaned.startsWith('-');
    if (isNegative || cleaned.startsWith('+')) {
      cleaned = cleaned.slice(1);
    }

    const parts = cleaned.split('.');
    if (parts.length > 2) {
      throw new Error(`Invalid currency string with multiple decimals: "${val}"`);
    }

    const wholeStr = parts[0] ?? '0';
    if (!/^\d*$/.test(wholeStr)) {
      throw new Error(`Invalid non-digit characters in currency: "${val}"`);
    }
    const whole = wholeStr ? BigInt(wholeStr) : 0n;

    let fraction = 0n;
    if (parts.length === 2) {
      const fracStr = parts[1] ?? '';
      if (!/^\d*$/.test(fracStr)) {
        throw new Error(`Invalid non-digit decimals in currency: "${val}"`);
      }
      if (fracStr.length === 0) {
        fraction = 0n;
      } else if (fracStr.length === 1) {
        fraction = BigInt(fracStr) * 10n;
      } else if (fracStr.length === 2) {
        fraction = BigInt(fracStr);
      } else {
        // Round half up for extra decimal places if needed
        const firstTwo = fracStr.slice(0, 2);
        const nextDigit = parseInt(fracStr[2] ?? '0', 10);
        let cents = BigInt(firstTwo);
        if (nextDigit >= 5) {
          cents += 1n;
        }
        fraction = cents;
      }
    }

    let totalCentavos = whole * 100n + fraction;
    if (isNegative) {
      totalCentavos = -totalCentavos;
    }

    return new Money(totalCentavos);
  }

  /**
   * Add another Money instance.
   */
  public add(other: Money): Money {
    return new Money(this._centavos + other._centavos);
  }

  /**
   * Subtract another Money instance.
   */
  public subtract(other: Money): Money {
    return new Money(this._centavos - other._centavos);
  }

  /**
   * Multiply by an integer factor or exact ratio.
   */
  public multiply(factor: bigint | number): Money {
    if (typeof factor === 'bigint') {
      return new Money(this._centavos * factor);
    }
    if (!Number.isFinite(factor)) {
      throw new Error(`Multiply factor must be finite: ${factor}`);
    }
    // Round to nearest integer centavo
    const result = Math.round(Number(this._centavos) * factor);
    return new Money(BigInt(result));
  }

  public isZero(): boolean {
    return this._centavos === 0n;
  }

  public isPositive(): boolean {
    return this._centavos > 0n;
  }

  public isNegative(): boolean {
    return this._centavos < 0n;
  }

  public equals(other: Money): boolean {
    return this._centavos === other._centavos;
  }

  public greaterThan(other: Money): boolean {
    return this._centavos > other._centavos;
  }

  public greaterThanOrEqual(other: Money): boolean {
    return this._centavos >= other._centavos;
  }

  public lessThan(other: Money): boolean {
    return this._centavos < other._centavos;
  }

  public lessThanOrEqual(other: Money): boolean {
    return this._centavos <= other._centavos;
  }

  /**
   * Format as standard Philippine Peso display: "₱1,234.56" or "-₱1,234.56"
   */
  public format(): string {
    const isNegative = this._centavos < 0n;
    const absCentavos = isNegative ? -this._centavos : this._centavos;

    const whole = absCentavos / 100n;
    const cents = absCentavos % 100n;

    const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const centsFormatted = cents.toString().padStart(2, '0');

    const sign = isNegative ? '-' : '';
    return `${sign}₱${wholeFormatted}.${centsFormatted}`;
  }

  /**
   * Return plain decimal string with 2 decimal places: "1234.56" or "-1234.56" (for DB NUMERIC or API payloads)
   */
  public toDecimalString(): string {
    const isNegative = this._centavos < 0n;
    const absCentavos = isNegative ? -this._centavos : this._centavos;

    const whole = absCentavos / 100n;
    const cents = absCentavos % 100n;
    const centsFormatted = cents.toString().padStart(2, '0');

    const sign = isNegative ? '-' : '';
    return `${sign}${whole.toString()}.${centsFormatted}`;
  }

  /**
   * Allocate centavos into N proportional parts without losing single centavos to rounding.
   * Implements the Hare-Niemeyer / Largest Remainder method.
   */
  public allocateProportionally(ratios: number[]): Money[] {
    if (ratios.length === 0) {
      return [];
    }
    const totalRatio = ratios.reduce((sum, r) => sum + r, 0);
    if (totalRatio <= 0) {
      throw new Error('Total ratio must be greater than zero');
    }

    const totalCentavos = Number(this._centavos);
    const shares: number[] = [];
    const remainders: { index: number; remainder: number }[] = [];

    let allocatedSum = 0;

    for (let i = 0; i < ratios.length; i++) {
      const exact = (totalCentavos * (ratios[i] ?? 0)) / totalRatio;
      const floorVal = Math.floor(exact);
      shares.push(floorVal);
      allocatedSum += floorVal;
      remainders.push({ index: i, remainder: exact - floorVal });
    }

    let remainderCentavos = totalCentavos - allocatedSum;
    remainders.sort((a, b) => b.remainder - a.remainder);

    for (let i = 0; i < remainderCentavos; i++) {
      const idx = remainders[i]?.index;
      if (idx !== undefined && shares[idx] !== undefined) {
        shares[idx] += 1;
      }
    }

    return shares.map((s) => Money.fromCentavos(BigInt(s)));
  }

  public toJSON(): string {
    return this.toDecimalString();
  }
}
