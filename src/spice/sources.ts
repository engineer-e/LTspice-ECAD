import { parseEngineeringValue } from '../core/units';

export interface ParsedSourceSpec {
  dcValue: number;
  acMag: number;
  acPhaseDeg: number;
  waveform:
    | { type: 'DC' }
    | { type: 'SINE'; vo: number; va: number; freq: number; td: number; theta: number; phiDeg: number }
    | { type: 'PULSE'; v1: number; v2: number; td: number; tr: number; tf: number; ton: number; per: number }
    | { type: 'EXP'; v1: number; v2: number; td1: number; tau1: number; td2: number; tau2: number }
    | { type: 'PWL'; points: Array<{ t: number; v: number }> };
}

export function parseSourceSpec(raw: string): ParsedSourceSpec {
  const text = raw.trim();
  let dcValue = 0;
  let acMag = 0;
  let acPhaseDeg = 0;

  // Extract AC specification if present: e.g. "AC 1" or "AC 1 90"
  const acMatch = text.match(/\bAC\s+([^\s(]+)(?:\s+([^\s(]+))?/i);
  if (acMatch) {
    const m = parseEngineeringValue(acMatch[1], 1);
    acMag = Number.isFinite(m) ? m : 1;
    if (acMatch[2]) {
      const p = parseEngineeringValue(acMatch[2], 0);
      if (Number.isFinite(p)) acPhaseDeg = p;
    }
  }

  const withoutAc = text.replace(/\bAC\s+[^\s(]+(?:\s+[^\s(]+)?/gi, '').trim();

  // Check DC keyword or leading numeric value
  const dcMatch = withoutAc.match(/^(?:DC\s+)?([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[a-zA-Zµ]*)/i);
  if (dcMatch && !/^(SINE|SIN|PULSE|EXP|PWL)\b/i.test(withoutAc)) {
    const v = parseEngineeringValue(dcMatch[1], 0);
    if (Number.isFinite(v)) dcValue = v;
  }

  // SINE(vo va freq td theta phi)
  const sineMatch = withoutAc.match(/\b(?:SINE|SIN)\s*\(([^)]+)\)/i);
  if (sineMatch) {
    const args = sineMatch[1].trim().split(/[\s,]+/).map((s) => parseEngineeringValue(s, 0));
    const vo = args[0] ?? 0;
    const va = args[1] ?? 1;
    const freq = args[2] ?? 1000;
    const td = args[3] ?? 0;
    const theta = args[4] ?? 0;
    const phiDeg = args[5] ?? 0;
    return {
      dcValue: dcMatch ? dcValue : vo,
      acMag,
      acPhaseDeg,
      waveform: { type: 'SINE', vo, va, freq, td, theta, phiDeg },
    };
  }

  // PULSE(v1 v2 td tr tf ton per)
  const pulseMatch = withoutAc.match(/\bPULSE\s*\(([^)]+)\)/i);
  if (pulseMatch) {
    const args = pulseMatch[1].trim().split(/[\s,]+/).map((s) => parseEngineeringValue(s, 0));
    const v1 = args[0] ?? 0;
    const v2 = args[1] ?? 5;
    const td = args[2] ?? 0;
    const tr = Math.max(1e-12, args[3] ?? 1e-6);
    const tf = Math.max(1e-12, args[4] ?? 1e-6);
    const ton = args[5] ?? 5e-4;
    const per = args[6] ?? Math.max(ton + tr + tf, 1e-3);
    return {
      dcValue: dcMatch ? dcValue : v1,
      acMag,
      acPhaseDeg,
      waveform: { type: 'PULSE', v1, v2, td, tr, tf, ton, per },
    };
  }

  // EXP(v1 v2 td1 tau1 td2 tau2)
  const expMatch = withoutAc.match(/\bEXP\s*\(([^)]+)\)/i);
  if (expMatch) {
    const args = expMatch[1].trim().split(/[\s,]+/).map((s) => parseEngineeringValue(s, 0));
    const v1 = args[0] ?? 0;
    const v2 = args[1] ?? 5;
    const td1 = args[2] ?? 0;
    const tau1 = Math.max(1e-12, args[3] ?? 1e-3);
    const td2 = args[4] ?? 5e-3;
    const tau2 = Math.max(1e-12, args[5] ?? 1e-3);
    return {
      dcValue: dcMatch ? dcValue : v1,
      acMag,
      acPhaseDeg,
      waveform: { type: 'EXP', v1, v2, td1, tau1, td2, tau2 },
    };
  }

  // PWL(t1 v1 t2 v2 ...)
  const pwlMatch = withoutAc.match(/\bPWL\s*\(([^)]+)\)/i);
  if (pwlMatch) {
    const args = pwlMatch[1].trim().split(/[\s,]+/).map((s) => parseEngineeringValue(s, 0));
    const points: Array<{ t: number; v: number }> = [];
    for (let i = 0; i + 1 < args.length; i += 2) {
      points.push({ t: args[i], v: args[i + 1] });
    }
    points.sort((a, b) => a.t - b.t);
    return {
      dcValue: points[0]?.v ?? 0,
      acMag,
      acPhaseDeg,
      waveform: { type: 'PWL', points },
    };
  }

  return {
    dcValue,
    acMag,
    acPhaseDeg,
    waveform: { type: 'DC' },
  };
}

export function evaluateSourceAtTime(spec: ParsedSourceSpec, t: number): number {
  const wf = spec.waveform;
  switch (wf.type) {
    case 'DC':
      return spec.dcValue;
    case 'SINE': {
      const phiRad = (wf.phiDeg * Math.PI) / 180;
      if (t <= wf.td) {
        return wf.vo + wf.va * Math.sin(phiRad);
      }
      const dt = t - wf.td;
      const damp = wf.theta !== 0 ? Math.exp(-wf.theta * dt) : 1;
      return wf.vo + wf.va * damp * Math.sin(2 * Math.PI * wf.freq * dt + phiRad);
    }
    case 'PULSE': {
      if (t < wf.td) return wf.v1;
      const dt = t - wf.td;
      const per = wf.per > 0 ? wf.per : 1e9;
      const phase = dt % per;
      if (phase < wf.tr) {
        return wf.v1 + ((wf.v2 - wf.v1) * phase) / wf.tr;
      }
      if (phase < wf.tr + wf.ton) {
        return wf.v2;
      }
      if (phase < wf.tr + wf.ton + wf.tf) {
        const fall = phase - (wf.tr + wf.ton);
        return wf.v2 + ((wf.v1 - wf.v2) * fall) / wf.tf;
      }
      return wf.v1;
    }
    case 'EXP': {
      if (t <= wf.td1) return wf.v1;
      const rise = (wf.v2 - wf.v1) * (1 - Math.exp(-(t - wf.td1) / wf.tau1));
      if (t <= wf.td2) return wf.v1 + rise;
      const fall = (wf.v1 - wf.v2) * (1 - Math.exp(-(t - wf.td2) / wf.tau2));
      return wf.v1 + rise + fall;
    }
    case 'PWL': {
      const pts = wf.points;
      if (pts.length === 0) return 0;
      if (t <= pts[0].t) return pts[0].v;
      if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
      for (let i = 0; i < pts.length - 1; i++) {
        if (t >= pts[i].t && t <= pts[i + 1].t) {
          const dt = pts[i + 1].t - pts[i].t;
          if (dt <= 0) return pts[i + 1].v;
          const frac = (t - pts[i].t) / dt;
          return pts[i].v + frac * (pts[i + 1].v - pts[i].v);
        }
      }
      return pts[pts.length - 1].v;
    }
  }
}

export function getSourceBreakpoints(spec: ParsedSourceSpec, tStop: number): number[] {
  const pts: number[] = [];
  const wf = spec.waveform;
  if (wf.type === 'PULSE') {
    const per = wf.per > 0 ? wf.per : tStop * 2;
    let k = 0;
    while (k < 2000) {
      const base = wf.td + k * per;
      if (base > tStop) break;
      const candidates = [base, base + wf.tr, base + wf.tr + wf.ton, base + wf.tr + wf.ton + wf.tf];
      for (const c of candidates) {
        if (c > 0 && c <= tStop) pts.push(c);
      }
      k++;
    }
  } else if (wf.type === 'PWL') {
    for (const p of wf.points) {
      if (p.t > 0 && p.t <= tStop) pts.push(p.t);
    }
  }
  return pts;
}

/**
 * Evaluates a behavioral expression string (for B-sources or .param) safely without eval().
 */
export function evaluateMathExpression(
  expr: string,
  nodeVoltages: Record<string, number>,
  params: Record<string, number>,
  time = 0
): number {
  let s = expr.trim();
  if (/^V\s*=/i.test(s)) {
    s = s.replace(/^V\s*=/i, '').trim();
  }

  // Replace V(n1, n2) and V(n1)
  s = s.replace(/V\s*\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)/gi, (_, a, b) => {
    const va = nodeVoltages[a.trim()] ?? 0;
    const vb = nodeVoltages[b.trim()] ?? 0;
    return `(${va - vb})`;
  });
  s = s.replace(/V\s*\(\s*([^)]+)\s*\)/gi, (_, a) => {
    const key = a.trim();
    const va = key === '0' ? 0 : nodeVoltages[key] ?? 0;
    return `(${va})`;
  });

  // Replace time, pi, e, and params
  const env: Record<string, number> = {
    ...params,
    time,
    t: time,
    pi: Math.PI,
  };

  return evalArithmetic(s, env);
}

// Recursive-descent arithmetic & function evaluator (zero eval/Function)
function evalArithmetic(input: string, env: Record<string, number>): number {
  let pos = 0;
  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  };

  const parseExpr = (): number => parseTernary();

  const parseTernary = (): number => {
    const cond = parseCompare();
    skipWs();
    if (input[pos] === '?') {
      pos++;
      const a = parseExpr();
      skipWs();
      if (input[pos] === ':') pos++;
      const b = parseExpr();
      return cond !== 0 ? a : b;
    }
    return cond;
  };

  const parseCompare = (): number => {
    let left = parseAddSub();
    while (true) {
      skipWs();
      if (input.startsWith('>=', pos)) {
        pos += 2;
        left = left >= parseAddSub() ? 1 : 0;
      } else if (input.startsWith('<=', pos)) {
        pos += 2;
        left = left <= parseAddSub() ? 1 : 0;
      } else if (input[pos] === '>') {
        pos++;
        left = left > parseAddSub() ? 1 : 0;
      } else if (input[pos] === '<') {
        pos++;
        left = left < parseAddSub() ? 1 : 0;
      } else {
        break;
      }
    }
    return left;
  };

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (true) {
      skipWs();
      const ch = input[pos];
      if (ch === '+') {
        pos++;
        left += parseMulDiv();
      } else if (ch === '-') {
        pos++;
        left -= parseMulDiv();
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parsePow();
    while (true) {
      skipWs();
      const ch = input[pos];
      if (ch === '*') {
        pos++;
        left *= parsePow();
      } else if (ch === '/') {
        pos++;
        const r = parsePow();
        left = r === 0 ? 0 : left / r;
      } else {
        break;
      }
    }
    return left;
  };

  const parsePow = (): number => {
    const base = parseUnary();
    skipWs();
    if (input[pos] === '^' || input.startsWith('**', pos)) {
      pos += input[pos] === '^' ? 1 : 2;
      return Math.pow(base, parsePow());
    }
    return base;
  };

  const parseUnary = (): number => {
    skipWs();
    if (input[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    if (input[pos] === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    skipWs();
    if (input[pos] === '(') {
      pos++;
      const v = parseExpr();
      skipWs();
      if (input[pos] === ')') pos++;
      return v;
    }

    // Number with optional SPICE unit suffix
    const numMatch = input.slice(pos).match(/^(\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?([a-zA-Zµ]*)/);
    if (numMatch) {
      pos += numMatch[0].length;
      return parseEngineeringValue(numMatch[0], 0);
    }

    // Identifier or function call
    const idMatch = input.slice(pos).match(/^([a-zA-Z_][a-zA-Z0-9_]*)/);
    if (idMatch) {
      const name = idMatch[1];
      pos += name.length;
      skipWs();
      if (input[pos] === '(') {
        pos++;
        const args: number[] = [];
        skipWs();
        if (input[pos] !== ')') {
          args.push(parseExpr());
          while (true) {
            skipWs();
            if (input[pos] === ',') {
              pos++;
              args.push(parseExpr());
            } else {
              break;
            }
          }
        }
        skipWs();
        if (input[pos] === ')') pos++;
        return callMathFn(name.toLowerCase(), args);
      }
      if (name in env) return env[name];
      const lower = name.toLowerCase();
      for (const k of Object.keys(env)) {
        if (k.toLowerCase() === lower) return env[k];
      }
      return 0;
    }

    return 0;
  };

  return parseExpr();
}

function callMathFn(fn: string, args: number[]): number {
  const a = args[0] ?? 0;
  const b = args[1] ?? 0;
  const c = args[2] ?? 0;
  switch (fn) {
    case 'sin':
      return Math.sin(a);
    case 'cos':
      return Math.cos(a);
    case 'tan':
      return Math.tan(a);
    case 'asin':
      return Math.asin(Math.max(-1, Math.min(1, a)));
    case 'acos':
      return Math.acos(Math.max(-1, Math.min(1, a)));
    case 'atan':
      return Math.atan(a);
    case 'atan2':
      return Math.atan2(a, b);
    case 'exp':
      return Math.exp(Math.min(80, Math.max(-80, a)));
    case 'log':
    case 'ln':
      return a > 0 ? Math.log(a) : -50;
    case 'log10':
      return a > 0 ? Math.log10(a) : -50;
    case 'sqrt':
      return Math.sqrt(Math.max(0, a));
    case 'abs':
      return Math.abs(a);
    case 'tanh':
      return Math.tanh(a);
    case 'sinh':
      return Math.sinh(Math.min(40, Math.max(-40, a)));
    case 'cosh':
      return Math.cosh(Math.min(40, Math.max(-40, a)));
    case 'min':
      return Math.min(...args);
    case 'max':
      return Math.max(...args);
    case 'pow':
      return Math.pow(a, b);
    case 'if':
      return a > 0.5 ? b : c;
    case 'u':
    case 'step':
      return a >= 0 ? 1 : 0;
    case 'sgn':
      return a > 0 ? 1 : a < 0 ? -1 : 0;
    default:
      return a;
  }
}
