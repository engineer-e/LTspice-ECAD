/**
 * SPICE engineering unit parser and formatter.
 * Follows standard SPICE conventions:
 *   f = 1e-15, p = 1e-12, n = 1e-9, u = 1e-6, m = 1e-3,
 *   k = 1e3, meg = 1e6, g = 1e9, t = 1e12
 * Note: 'M' and 'm' are BOTH 1e-3 (milli) in SPICE; 'MEG'/'meg' is 1e6!
 */

const SPICE_MULTIPLIERS: Record<string, number> = {
  t: 1e12,
  g: 1e9,
  meg: 1e6,
  k: 1e3,
  m: 1e-3,
  u: 1e-6,
  'µ': 1e-6,
  n: 1e-9,
  p: 1e-12,
  f: 1e-15,
};

export function parseEngineeringValue(raw: string | number | undefined, fallback = NaN): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : fallback;
  }
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  // Match optional sign, number (int, float, scientific), and optional unit suffix
  const match = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-ZµΩ]*)$/);
  if (!match) return fallback;

  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return fallback;

  const suffix = match[2].toLowerCase();
  if (!suffix) return num;

  // Check 'meg' first before 'm'
  if (suffix.startsWith('meg')) return num * 1e6;
  if (suffix.startsWith('mil')) return num * 25.4e-6;

  const firstChar = suffix[0];
  if (firstChar in SPICE_MULTIPLIERS) {
    return num * SPICE_MULTIPLIERS[firstChar];
  }

  // Unit names without multiplier prefix (e.g. "V", "Hz", "Ohm", "F", "H", "s", "A")
  return num;
}

export function formatEngineeringValue(val: number, unit = '', sigFigs = 4): string {
  if (!Number.isFinite(val)) return 'NaN';
  if (val === 0) return `0${unit ? ' ' + unit : ''}`;

  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';

  const prefixes: Array<[number, string]> = [
    [1e12, 'T'],
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'µ'],
    [1e-9, 'n'],
    [1e-12, 'p'],
    [1e-15, 'f'],
  ];

  for (const [scale, prefix] of prefixes) {
    if (abs >= scale * 0.9995) {
      const scaled = abs / scale;
      const formatted =
        scaled >= 100
          ? scaled.toFixed(Math.max(0, sigFigs - 3))
          : scaled >= 10
          ? scaled.toFixed(Math.max(0, sigFigs - 2))
          : scaled.toFixed(Math.max(0, sigFigs - 1));
      const clean = formatted.replace(/\.?0+$/, '');
      return `${sign}${clean}${prefix}${unit}`;
    }
  }

  return `${val.toExponential(2)}${unit}`;
}

export function formatSpiceValue(val: number): string {
  if (!Number.isFinite(val)) return '0';
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e12) return `${+(val / 1e12).toPrecision(5)}T`;
  if (abs >= 1e9) return `${+(val / 1e9).toPrecision(5)}G`;
  if (abs >= 1e6) return `${+(val / 1e6).toPrecision(5)}Meg`;
  if (abs >= 1e3) return `${+(val / 1e3).toPrecision(5)}k`;
  if (abs >= 1) return `${+val.toPrecision(5)}`;
  if (abs >= 1e-3) return `${+(val / 1e-3).toPrecision(5)}m`;
  if (abs >= 1e-6) return `${+(val / 1e-6).toPrecision(5)}u`;
  if (abs >= 1e-9) return `${+(val / 1e-9).toPrecision(5)}n`;
  if (abs >= 1e-12) return `${+(val / 1e-12).toPrecision(5)}p`;
  if (abs >= 1e-15) return `${+(val / 1e-15).toPrecision(5)}f`;
  return val.toExponential(4);
}
