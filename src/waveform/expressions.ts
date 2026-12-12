import { ComplexNumber, SimulationResult, SimulationStepData } from '../core/types';

export interface EvaluatedTraceSeries {
  x: number[];
  y: number[];
  phaseDeg?: number[]; // populated in AC mode
  isAc: boolean;
  unit: string;
}

export interface TraceMeasurements {
  min: number;
  max: number;
  pp: number;
  avg: number;
  rms: number;
  freqHz: number | null;
  periodS: number | null;
  riseTimeS: number | null;
  fallTimeS: number | null;
  bw3dbHz: number | null;
}

function complexMag(c: ComplexNumber): number {
  return Math.hypot(c.re, c.im);
}

function complexDb(c: ComplexNumber): number {
  const m = Math.max(1e-15, complexMag(c));
  return 20 * Math.log10(m);
}

function complexPhaseDeg(c: ComplexNumber): number {
  return (Math.atan2(c.im, c.re) * 180) / Math.PI;
}

function unwrapPhases(phasesDeg: number[]): number[] {
  if (phasesDeg.length === 0) return [];
  const out = [phasesDeg[0]];
  for (let i = 1; i < phasesDeg.length; i++) {
    let diff = phasesDeg[i] - phasesDeg[i - 1];
    while (diff > 180) diff -= 360;
    while (diff < -180) diff += 360;
    out.push(out[i - 1] + diff);
  }
  return out;
}

export function inferTraceUnit(expr: string, isAc: boolean): string {
  const trimmed = expr.trim();
  if (/^ph\s*\(/i.test(trimmed)) return '°';
  if (/^db\s*\(/i.test(trimmed)) return 'dB';
  if (isAc && /^V\s*\(/i.test(trimmed) && !/[*/+\-]/.test(trimmed)) return 'dB';
  if (/\*/.test(trimmed) && /V\(/i.test(trimmed) && /I\(/i.test(trimmed)) return 'W';
  if (/^I\(/i.test(trimmed) && !/[*/+\-]/.test(trimmed)) return 'A';
  if (/^d\(/i.test(trimmed)) return 'V/s';
  return 'V';
}

/**
 * Evaluates a waveform expression (e.g. V(out), V(in)-V(out), V(out)*I(R1), d(V(out)), db(V(out)))
 * across a simulation step's arrays.
 */
export function evaluateTraceExpression(
  expr: string,
  step: SimulationStepData,
  simResult: SimulationResult
): EvaluatedTraceSeries {
  const x = step.xValues;
  const n = x.length;
  const isAc = simResult.analysis === 'ac';
  const trimmed = expr.trim();

  // Fast path for pure AC voltage or current Bode plot: V(node) or I(ref)
  if (isAc && step.acNodeVoltages && step.acBranchCurrents) {
    const vMatch = trimmed.match(/^V\(\s*([^,)]+)\s*\)$/i);
    if (vMatch) {
      const node = vMatch[1].trim();
      const arr = step.acNodeVoltages[node];
      if (arr) {
        return {
          x,
          y: arr.map(complexDb),
          phaseDeg: unwrapPhases(arr.map(complexPhaseDeg)),
          isAc: true,
          unit: 'dB',
        };
      }
    }
    const vDiffMatch = trimmed.match(/^V\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)$/i);
    if (vDiffMatch) {
      const a = step.acNodeVoltages[vDiffMatch[1].trim()];
      const b = step.acNodeVoltages[vDiffMatch[2].trim()];
      if (a || b) {
        const diff = x.map((_, i) => ({
          re: (a?.[i]?.re ?? 0) - (b?.[i]?.re ?? 0),
          im: (a?.[i]?.im ?? 0) - (b?.[i]?.im ?? 0),
        }));
        return {
          x,
          y: diff.map(complexDb),
          phaseDeg: unwrapPhases(diff.map(complexPhaseDeg)),
          isAc: true,
          unit: 'dB',
        };
      }
    }
    const iMatch = trimmed.match(/^I\(\s*([^)]+)\s*\)$/i);
    if (iMatch) {
      const ref = iMatch[1].trim();
      const arr = step.acBranchCurrents[ref];
      if (arr) {
        return {
          x,
          y: arr.map(complexDb),
          phaseDeg: unwrapPhases(arr.map(complexPhaseDeg)),
          isAc: true,
          unit: 'dB',
        };
      }
    }
  }

  // Vector expression evaluator
  const getVector = (tokenExpr: string): number[] => {
    const vm2 = tokenExpr.match(/^V\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)$/i);
    if (vm2) {
      const a = vm2[1].trim() === '0' ? null : step.nodeVoltages[vm2[1].trim()];
      const b = vm2[2].trim() === '0' ? null : step.nodeVoltages[vm2[2].trim()];
      return x.map((_, i) => (a ? a[i] ?? 0 : 0) - (b ? b[i] ?? 0 : 0));
    }
    const vm1 = tokenExpr.match(/^V\(\s*([^)]+)\s*\)$/i);
    if (vm1) {
      const name = vm1[1].trim();
      if (name === '0') return new Array(n).fill(0);
      return step.nodeVoltages[name] ?? new Array(n).fill(0);
    }
    const im = tokenExpr.match(/^I\(\s*([^)]+)\s*\)$/i);
    if (im) {
      return step.branchCurrents[im[1].trim()] ?? new Array(n).fill(0);
    }
    return new Array(n).fill(0);
  };

  // Tokenize expression into arithmetic AST over vectors
  const y = evaluateVectorFormula(trimmed, x, step, getVector, isAc);

  return {
    x,
    y,
    isAc,
    unit: inferTraceUnit(trimmed, isAc),
  };
}

function evaluateVectorFormula(
  input: string,
  x: number[],
  step: SimulationStepData,
  getVec: (tok: string) => number[],
  isAc: boolean
): number[] {
  const n = x.length;
  let pos = 0;
  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  };

  const parseExpr = (): number[] => parseAddSub();

  const parseAddSub = (): number[] => {
    let left = parseMulDiv();
    while (true) {
      skipWs();
      const ch = input[pos];
      if (ch === '+') {
        pos++;
        const right = parseMulDiv();
        left = left.map((v, i) => v + right[i]);
      } else if (ch === '-') {
        pos++;
        const right = parseMulDiv();
        left = left.map((v, i) => v - right[i]);
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number[] => {
    let left = parsePow();
    while (true) {
      skipWs();
      const ch = input[pos];
      if (ch === '*') {
        pos++;
        const right = parsePow();
        left = left.map((v, i) => v * right[i]);
      } else if (ch === '/') {
        pos++;
        const right = parsePow();
        left = left.map((v, i) => (Math.abs(right[i]) < 1e-18 ? 0 : v / right[i]));
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): number[] => {
    const base = parseUnary();
    skipWs();
    if (input[pos] === '^') {
      pos++;
      const exp = parsePow();
      return base.map((v, i) => Math.pow(v, exp[i]));
    }
    return base;
  };

  const parseUnary = (): number[] => {
    skipWs();
    if (input[pos] === '-') {
      pos++;
      return parseUnary().map((v) => -v);
    }
    if (input[pos] === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number[] => {
    skipWs();
    if (input[pos] === '(') {
      pos++;
      const v = parseExpr();
      skipWs();
      if (input[pos] === ')') pos++;
      return v;
    }

    // Match V(...) or I(...)
    const probeMatch = input.slice(pos).match(/^([VI])\s*\(([^)]+)\)/i);
    if (probeMatch) {
      pos += probeMatch[0].length;
      return getVec(probeMatch[0]);
    }

    // Match function call like db(...), ph(...), abs(...), d(...), sqrt(...), log10(...)
    const fnMatch = input.slice(pos).match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
    if (fnMatch) {
      const fnName = fnMatch[1].toLowerCase();
      pos += fnMatch[0].length;
      const argStart = pos;
      // Find matching closing paren
      let depth = 1;
      let scan = pos;
      while (scan < input.length && depth > 0) {
        if (input[scan] === '(') depth++;
        else if (input[scan] === ')') depth--;
        scan++;
      }
      const innerRaw = input.slice(argStart, scan - 1).trim();

      if (isAc && (fnName === 'ph' || fnName === 'phase' || fnName === 'db' || fnName === 'mag') && step.acNodeVoltages) {
        const vm = innerRaw.match(/^V\(\s*([^)]+)\s*\)$/i);
        const im = innerRaw.match(/^I\(\s*([^)]+)\s*\)$/i);
        const cArr = vm
          ? step.acNodeVoltages[vm[1].trim()]
          : im && step.acBranchCurrents
          ? step.acBranchCurrents[im[1].trim()]
          : undefined;
        if (cArr) {
          pos = scan;
          if (fnName === 'ph' || fnName === 'phase') return unwrapPhases(cArr.map(complexPhaseDeg));
          if (fnName === 'db') return cArr.map(complexDb);
          return cArr.map(complexMag);
        }
      }

      const arg = parseExpr();
      skipWs();
      if (input[pos] === ')') pos++;

      switch (fnName) {
        case 'abs':
          return arg.map((v) => Math.abs(v));
        case 'sqrt':
          return arg.map((v) => Math.sqrt(Math.max(0, v)));
        case 'db':
          return arg.map((v) => 20 * Math.log10(Math.max(1e-15, Math.abs(v))));
        case 'mag':
          return arg.map((v) => Math.abs(v));
        case 'log10':
          return arg.map((v) => Math.log10(Math.max(1e-15, v)));
        case 'ln':
        case 'log':
          return arg.map((v) => Math.log(Math.max(1e-15, v)));
        case 'd':
        case 'ddt': {
          const out = new Array(n).fill(0);
          for (let i = 1; i < n; i++) {
            const dx = x[i] - x[i - 1];
            out[i] = dx > 0 ? (arg[i] - arg[i - 1]) / dx : 0;
          }
          if (n > 1) out[0] = out[1];
          return out;
        }
        default:
          return arg;
      }
    }

    // Number
    const numMatch = input.slice(pos).match(/^(\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      const val = parseFloat(numMatch[0]);
      return new Array(n).fill(val);
    }

    // time / freq variable
    const idMatch = input.slice(pos).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
    if (idMatch) {
      pos += idMatch[0].length;
      const name = idMatch[0].toLowerCase();
      if (name === 'time' || name === 'freq' || name === 'frequency' || name === 'x') {
        return [...x];
      }
      if (name === 'pi') return new Array(n).fill(Math.PI);
    }

    pos++;
    return new Array(n).fill(0);
  };

  try {
    return parseExpr();
  } catch {
    return new Array(n).fill(0);
  }
}

export function computeMeasurements(series: EvaluatedTraceSeries): TraceMeasurements {
  const { x, y, isAc } = series;
  const n = y.length;
  if (n === 0) {
    return {
      min: 0,
      max: 0,
      pp: 0,
      avg: 0,
      rms: 0,
      freqHz: null,
      periodS: null,
      riseTimeS: null,
      fallTimeS: null,
      bw3dbHz: null,
    };
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    if (y[i] < min) min = y[i];
    if (y[i] > max) max = y[i];
  }
  const pp = max - min;

  // Trapezoidal time-weighted average and RMS
  let area = 0;
  let sqArea = 0;
  const totalSpan = x[n - 1] - x[0];
  if (n > 1 && totalSpan > 0) {
    for (let i = 1; i < n; i++) {
      const dx = x[i] - x[i - 1];
      area += 0.5 * (y[i] + y[i - 1]) * dx;
      sqArea += 0.5 * (y[i] * y[i] + y[i - 1] * y[i - 1]) * dx;
    }
  }
  const avg = totalSpan > 0 ? area / totalSpan : y.reduce((a, b) => a + b, 0) / n;
  const rms = Math.sqrt(Math.max(0, totalSpan > 0 ? sqArea / totalSpan : y.reduce((a, b) => a + b * b, 0) / n));

  // Frequency & Period from rising midpoint crossings (time domain)
  let freqHz: number | null = null;
  let periodS: number | null = null;
  let riseTimeS: number | null = null;
  let fallTimeS: number | null = null;
  let bw3dbHz: number | null = null;

  if (!isAc && n > 4 && pp > 1e-9) {
    const mid = min + 0.5 * pp;
    const risingTimes: number[] = [];
    for (let i = 1; i < n; i++) {
      if (y[i - 1] < mid && y[i] >= mid) {
        const frac = (mid - y[i - 1]) / (y[i] - y[i - 1]);
        risingTimes.push(x[i - 1] + frac * (x[i] - x[i - 1]));
      }
    }
    if (risingTimes.length >= 2) {
      let sumP = 0;
      for (let i = 1; i < risingTimes.length; i++) {
        sumP += risingTimes[i] - risingTimes[i - 1];
      }
      periodS = sumP / (risingTimes.length - 1);
      if (periodS > 0) freqHz = 1 / periodS;
    }

    // First 10%-90% rise time & 90%-10% fall time
    const v10 = min + 0.1 * pp;
    const v90 = min + 0.9 * pp;
    let t10: number | null = null;
    for (let i = 1; i < n; i++) {
      if (y[i - 1] < v10 && y[i] >= v10 && t10 === null) {
        t10 = x[i - 1] + ((v10 - y[i - 1]) / (y[i] - y[i - 1])) * (x[i] - x[i - 1]);
      }
      if (t10 !== null && y[i - 1] < v90 && y[i] >= v90) {
        const t90 = x[i - 1] + ((v90 - y[i - 1]) / (y[i] - y[i - 1])) * (x[i] - x[i - 1]);
        riseTimeS = t90 - t10;
        break;
      }
    }

    let tf90: number | null = null;
    for (let i = 1; i < n; i++) {
      if (y[i - 1] > v90 && y[i] <= v90 && tf90 === null) {
        tf90 = x[i - 1] + ((v90 - y[i - 1]) / (y[i] - y[i - 1])) * (x[i] - x[i - 1]);
      }
      if (tf90 !== null && y[i - 1] > v10 && y[i] <= v10) {
        const tf10 = x[i - 1] + ((v10 - y[i - 1]) / (y[i] - y[i - 1])) * (x[i] - x[i - 1]);
        fallTimeS = tf10 - tf90;
        break;
      }
    }
  }

  // -3dB Bandwidth in AC mode
  if (isAc && n > 2) {
    const target = max - 3.0103;
    for (let i = 1; i < n; i++) {
      if (y[i - 1] >= target && y[i] < target) {
        const frac = (target - y[i - 1]) / (y[i] - y[i - 1]);
        bw3dbHz = x[i - 1] + frac * (x[i] - x[i - 1]);
        break;
      }
    }
  }

  return { min, max, pp, avg, rms, freqHz, periodS, riseTimeS, fallTimeS, bw3dbHz };
}

export function interpolateYAtX(xArr: number[], yArr: number[], xQuery: number): number {
  const n = xArr.length;
  if (n === 0) return 0;
  if (xQuery <= xArr[0]) return yArr[0];
  if (xQuery >= xArr[n - 1]) return yArr[n - 1];
  // Binary search
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xArr[mid] <= xQuery) lo = mid;
    else hi = mid;
  }
  const dx = xArr[hi] - xArr[lo];
  if (dx <= 0) return yArr[lo];
  const frac = (xQuery - xArr[lo]) / dx;
  return yArr[lo] + frac * (yArr[hi] - yArr[lo]);
}
