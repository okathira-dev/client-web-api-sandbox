/** 安全な整数はそのまま、それ以外は分母が正の既約分数。 */
export type Exact =
  | number
  | { n: bigint; d: bigint }
  | { n: number; d: number };

const small = (n: number, d: number): Exact => {
  if (!d) throw new RangeError("分母が0です");
  if (d < 0) {
    n = -n;
    d = -d;
  }
  let a = Math.abs(n),
    b = d;
  // 分子が大きくても、1回余りを取れば以後は分母以下。
  if (b <= 0x7fffffff) {
    let x = b | 0,
      y = (a % b) | 0;
    while (y) {
      const r = (x % y) | 0;
      x = y;
      y = r;
    }
    return x === d ? n / d : { n: n / x, d: d / x };
  }
  while (b) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a === d ? n / d : { n: n / a, d: d / a };
};
const numerator = (x: Exact) => (typeof x === "number" ? x : x.n);
const denominator = (x: Exact) => (typeof x === "number" ? 1 : x.d);
const gcd = (a: bigint, b: bigint) => {
  while (b) [a, b] = [b, a % b];
  return a;
};
const ratio = (n: bigint, d: bigint): Exact => {
  if (d === 0n) throw new RangeError("分母が0です");
  if (d < 0n) return ratio(-n, -d);
  const g = gcd(n < 0n ? -n : n, d);
  n /= g;
  d /= g;
  return Number.isSafeInteger(Number(n)) && Number.isSafeInteger(Number(d))
    ? d === 1n
      ? Number(n)
      : { n: Number(n), d: Number(d) }
    : { n, d };
};
const num = (x: Exact) => (typeof x === "number" ? BigInt(x) : BigInt(x.n));
const den = (x: Exact) => (typeof x === "number" ? 1n : BigInt(x.d));

const decimal = (x: number): Exact => {
  if (Number.isSafeInteger(x)) return x;
  const [mantissa = "", exp = "0"] = String(x).split("e");
  const [whole, part = ""] = mantissa.split(".");
  const power = Number(exp) - part.length;
  const n = BigInt(whole + part);
  return power >= 0
    ? ratio(n * 10n ** BigInt(power), 1n)
    : ratio(n, 10n ** BigInt(-power));
};
export const add = (a: Exact, b: Exact): Exact => {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    Number.isSafeInteger(a + b)
  )
    return a + b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * v + y * u,
      d = u * v;
    if (
      Number.isSafeInteger(n) &&
      Number.isSafeInteger(d) &&
      Number.isSafeInteger(x * v) &&
      Number.isSafeInteger(y * u)
    )
      return u === 1 || v === 1 ? { n, d } : small(n, d);
  }
  // 正の既約分数に非負整数を加えても既約で、分子・分母の桁数も減らない。
  if (
    typeof a !== "number" &&
    typeof a.n === "bigint" &&
    a.n > 0n &&
    typeof b === "number" &&
    b >= 0
  ) {
    const d = BigInt(a.d);
    return { n: a.n + BigInt(b) * d, d };
  }
  return ratio(num(a) * den(b) + num(b) * den(a), den(a) * den(b));
};
export const sub = (a: Exact, b: Exact): Exact => {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    Number.isSafeInteger(a - b)
  )
    return a - b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * v - y * u,
      d = u * v;
    if (
      Number.isSafeInteger(n) &&
      Number.isSafeInteger(d) &&
      Number.isSafeInteger(x * v) &&
      Number.isSafeInteger(y * u)
    )
      return u === 1 || v === 1 ? { n, d } : small(n, d);
  }
  return ratio(num(a) * den(b) - num(b) * den(a), den(a) * den(b));
};
export const mul = (a: Exact, b: Exact): Exact => {
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    Number.isSafeInteger(a * b)
  )
    return a * b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * y,
      d = u * v;
    if (Number.isSafeInteger(n) && Number.isSafeInteger(d)) return small(n, d);
  }
  return ratio(num(a) * num(b), den(a) * den(b));
};
export const div = (a: Exact, b: Exact): Exact => {
  if (typeof a === "number" && typeof b === "number" && a % b === 0)
    return a / b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * v,
      d = u * y;
    if (Number.isSafeInteger(n) && Number.isSafeInteger(d)) return small(n, d);
  }
  return ratio(num(a) * den(b), den(a) * num(b));
};
export const compare = (a: Exact, b: Exact) => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * v,
      d = u * y;
    if (Number.isSafeInteger(n) && Number.isSafeInteger(d)) return n - d;
  }
  const delta = num(a) * den(b) - num(b) * den(a);
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
};
export const keyOf = (a: Exact) =>
  typeof a === "number" ? a : `${a.n}/${a.d}`;
export const valueOfExact = (a: Exact): number => {
  if (typeof a === "number") return a;
  if (Number.isFinite(Number(a.d)) && Number.isFinite(Number(a.n)))
    return Number(a.n) / Number(a.d);
  const shift = Math.max(0, a.d.toString(2).length - 1000);
  return (
    Number(BigInt(a.n) >> BigInt(shift)) / Number(BigInt(a.d) >> BigInt(shift))
  );
};
/** 非負の量を何回分使い切るか。整数除算の余りを除いてから割る。 */
export const quotient = (a: Exact, b: Exact) => {
  if (typeof a === "number" && typeof b === "number") return (a - (a % b)) / b;
  const x = numerator(a),
    u = denominator(a),
    y = numerator(b),
    v = denominator(b);
  if (
    typeof x === "number" &&
    typeof u === "number" &&
    typeof y === "number" &&
    typeof v === "number"
  ) {
    const n = x * v,
      d = u * y;
    if (Number.isSafeInteger(n) && Number.isSafeInteger(d))
      return (n - (n % d)) / d;
  }
  return Number((num(a) * den(b)) / (den(a) * num(b)));
};

/** 1 GB を scale 単位とする。0.01 GB 刻み以外も十進表記から復元する。 */
export const units = (gb: number, scale: number): Exact => {
  const cents = Math.round(gb * 100);
  if (Number.isSafeInteger(cents) && cents / 100 === gb)
    return mul(cents, scale / 100);
  return mul(decimal(gb), scale);
};
export const scaleOf = (days: number[]) => {
  let factor = 30;
  for (const day of days) {
    let a = factor,
      b = day;
    while (b) [a, b] = [b, a % b];
    const next = (factor / a) * day;
    if (Number.isSafeInteger(next * 100)) factor = next;
  }
  return factor * 100;
};
