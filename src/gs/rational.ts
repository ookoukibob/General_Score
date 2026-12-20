/** Duration unit is the whole note. Values stay exact; files never choose the tick rate. */
export type Rational = { readonly num: number; readonly den: number };

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1n;
}

function safeInteger(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error("Rational arithmetic exceeded JavaScript's safe integer range");
  }
  return number;
}

function fromBigInt(num: bigint, den: bigint): Rational {
  if (den === 0n) throw new Error("Rational requires a non-zero integer denominator");
  const sign = den < 0n ? -1n : 1n;
  const divisor = gcdBigInt(num, den);
  return {
    num: safeInteger((sign * num) / divisor),
    den: safeInteger((sign * den) / divisor),
  };
}

export function rat(num: number, den = 1): Rational {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) {
    throw new Error("Rational requires safe integers and a non-zero denominator");
  }
  return fromBigInt(BigInt(num), BigInt(den));
}

export function ratAdd(a: Rational, b: Rational): Rational {
  return fromBigInt(
    BigInt(a.num) * BigInt(b.den) + BigInt(b.num) * BigInt(a.den),
    BigInt(a.den) * BigInt(b.den),
  );
}

export function ratSub(a: Rational, b: Rational): Rational {
  return fromBigInt(
    BigInt(a.num) * BigInt(b.den) - BigInt(b.num) * BigInt(a.den),
    BigInt(a.den) * BigInt(b.den),
  );
}

export function ratDiv(a: Rational, b: Rational): Rational {
  if (b.num === 0) throw new Error("Cannot divide a rational by zero");
  return fromBigInt(
    BigInt(a.num) * BigInt(b.den),
    BigInt(a.den) * BigInt(b.num),
  );
}

export function ratEq(a: Rational, b: Rational): boolean {
  return ratCmp(a, b) === 0;
}

export function ratCmp(a: Rational, b: Rational): number {
  const left = BigInt(a.num) * BigInt(b.den);
  const right = BigInt(b.num) * BigInt(a.den);
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Whole-note length of a time signature. 4/4 is 1, 6/8 is 3/4. */
export function measureLength(beats: number, beatUnit: number): Rational {
  return rat(beats, beatUnit);
}