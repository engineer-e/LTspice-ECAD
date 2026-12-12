import { SpiceModelCard } from '../core/types';

const Q_ELEM = 1.602176634e-19;
const K_BOLTZ = 1.380649e-23;

export function thermalVoltage(tempC: number): number {
  const tempK = tempC + 273.15;
  return (K_BOLTZ * tempK) / Q_ELEM;
}

/**
 * SPICE3 pnjlim: limits junction voltage step between Newton-Raphson iterations
 * to prevent exponential overflow and guarantee smooth convergence.
 */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number, bv = 1e6): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      if (arg > 0) {
        return vold + vt * Math.log(arg);
      }
      return vcrit;
    }
    return vt * Math.log(Math.max(1e-12, vnew / vt));
  }
  // Symmetric Zener reverse breakdown limiting
  if (bv < 1e4 && vnew < -bv && Math.abs(vnew - vold) > 2 * vt) {
    const vrevNew = -(vnew + bv);
    const vrevOld = -(vold + bv);
    if (vrevOld > 0) {
      const arg = 1 + (vrevNew - vrevOld) / vt;
      if (arg > 0) {
        return -(bv + vrevOld + vt * Math.log(arg));
      }
      return -(bv + 2 * vt);
    }
    return -(bv + vt * Math.log(Math.max(1, vrevNew / vt)));
  }
  return vnew;
}

/**
 * MOSFET Vgs step limiter (fetlim-style)
 */
export function fetlim(vnew: number, vold: number, vto: number): number {
  const vtstlo = Math.abs(vold - vto) + 2.0;
  const vtsthi = 2 * Math.abs(vold - vto) + 2.0;
  const dv = vnew - vold;
  if (dv >= 0) {
    if (vold >= vto) {
      return vnew > vold + vtsthi ? vold + vtsthi : vnew;
    }
    return vnew > vto + 0.5 ? vto + 0.5 : vnew;
  } else {
    if (vold >= vto) {
      return vnew < vto - 0.5 ? vto - 0.5 : vnew;
    }
    return vnew < vold - vtstlo ? vold - vtstlo : vnew;
  }
}

function safeExp(x: number): number {
  if (x > 40) {
    const e40 = Math.exp(40);
    return e40 * (1 + (x - 40)); // linear C1 extension above exp(40) to prevent Infinity
  }
  if (x < -80) return 0;
  return Math.exp(x);
}

export interface DiodeEvalResult {
  id: number; // total diode current (A -> K)
  gd: number; // dId/dVd
  cap: number; // total junction + diffusion capacitance
}

/**
 * Evaluates Shockley Diode + Series Resistance Rs + Reverse Breakdown (BV, IBV) + Depletion/Diffusion Cap.
 * Uses safeguarded Newton-Bisection on the strictly monotonic function f(vj) = vj + rs * ij(vj) - vd = 0.
 */
export function evaluateDiode(
  vd: number,
  model: SpiceModelCard | undefined,
  tempC: number,
  gmin: number
): DiodeEvalResult {
  const p = model?.params ?? {};
  const tNorm = (tempC + 273.15) / 300.15;
  const vt = thermalVoltage(tempC);
  const n = p.N ?? 1.5;
  const isBase = p.IS ?? 1e-14;
  const eg = p.EG ?? 1.11;
  const is = isBase * Math.pow(tNorm, 3) * Math.exp((eg / vt) * (1 - 1 / tNorm));
  const rs = p.RS ?? 0;
  const bv = p.BV ?? 1e6;
  const ibv = p.IBV ?? 1e-3;
  const nVt = n * vt;

  const evalJunction = (vj: number): { ij: number; gj: number } => {
    const expArg = vj / nVt;
    const eFwd = safeExp(expArg);
    let ij = is * (eFwd - 1) + gmin * vj;
    let gj = (is / nVt) * eFwd + gmin;

    if (bv < 1e4 && vj < -bv + 10 * vt) {
      const bvArg = -(vj + bv) / vt;
      const eBv = safeExp(bvArg);
      ij -= ibv * eBv;
      gj += (ibv / vt) * eBv;
    }
    return { ij, gj };
  };

  let vj = vd;
  let ij = 0;
  let gj = gmin;

  if (rs > 1e-9) {
    // f(vj) = vj + rs * ij(vj) - vd is strictly increasing everywhere.
    // Bracket [lo, hi] safely around solution:
    let lo = Math.min(vd, -bv - 5, -5);
    let hi = Math.max(vd, 5);
    vj = Math.max(lo, Math.min(hi, vd));

    for (let iter = 0; iter < 30; iter++) {
      const res = evalJunction(vj);
      ij = res.ij;
      gj = res.gj;
      const f = vj + rs * ij - vd;
      if (Math.abs(f) < 1e-10) break;
      if (f < 0) lo = vj;
      else hi = vj;

      const df = 1 + rs * gj;
      let nextVj = vj - f / df;
      // Keep inside bracket; if Newton overshoots, bisect
      if (!(nextVj > lo && nextVj < hi)) {
        nextVj = 0.5 * (lo + hi);
      }
      if (Math.abs(nextVj - vj) < 1e-10) {
        vj = nextVj;
        break;
      }
      vj = nextVj;
    }
    const finalJ = evalJunction(vj);
    ij = finalJ.ij;
    gj = finalJ.gj;
  } else {
    const res = evalJunction(vj);
    ij = res.ij;
    gj = res.gj;
  }

  const gd = rs > 1e-9 ? gj / (1 + rs * gj) : gj;

  // Capacitance: depletion + transit time diffusion
  const cjo = p.CJO ?? 2e-12;
  const vj0 = p.VJ ?? 0.7;
  const m = p.M ?? 0.33;
  const tt = p.TT ?? 0;
  const fc = 0.5;
  let cDepl: number;
  if (vj < fc * vj0) {
    cDepl = cjo / Math.pow(1 - vj / vj0, m);
  } else {
    const f2 = Math.pow(1 - fc, 1 + m);
    const f3 = 1 - fc * (1 + m);
    cDepl = (cjo / f2) * (f3 + (m * vj) / vj0);
  }
  const cDiff = tt * gd;

  return {
    id: ij,
    gd,
    cap: cDepl + cDiff,
  };
}

export interface BjtEvalResult {
  ic: number;
  ib: number;
  ie: number;
  gpi: number; // dIb/dVbe
  gmu: number; // dIb/dVbc
  gm: number;  // dIc/dVbe
  go: number;  // dIc/dVbc
  cbe: number;
  cbc: number;
}

/**
 * Evaluates NPN or PNP BJT using Gummel-Poon / Ebers-Moll equations.
 * vbe, vbc are passed in NPN polarity (for PNP, caller negates Vbe/Vbc and negates returned currents).
 */
export function evaluateBjt(
  vbe: number,
  vbc: number,
  model: SpiceModelCard | undefined,
  tempC: number,
  gmin: number
): BjtEvalResult {
  const p = model?.params ?? {};
  const vt = thermalVoltage(tempC);
  const tNorm = (tempC + 273.15) / 300.15;
  const is0 = p.IS ?? 1e-14;
  const is = is0 * Math.pow(tNorm, 3) * Math.exp((1.11 / vt) * (1 - 1 / tNorm));
  const bf = Math.max(1, p.BF ?? 200);
  const br = Math.max(0.1, p.BR ?? 2);
  const nf = p.NF ?? 1.0;
  const nr = p.NR ?? 1.0;
  const vaf = p.VAF ?? 100;
  const ikf = p.IKF ?? 0.5;

  const vte = nf * vt;
  const vtc = nr * vt;

  const ef = safeExp(vbe / vte);
  const er = safeExp(vbc / vtc);

  const ifwd = is * (ef - 1);
  const irev = is * (er - 1);
  const difwd = (is / vte) * ef;
  const direv = (is / vtc) * er;

  // Base charge factor (Early effect + high-level injection)
  const q1 = 1 / Math.max(0.1, 1 - vbc / vaf);
  const q2 = ikf > 0 ? ifwd / ikf : 0;
  const sqrtTerm = Math.sqrt(Math.max(1e-12, 1 + 4 * q2));
  const qb = (q1 * (1 + sqrtTerm)) / 2;

  const dqbdvbe = ikf > 0 ? (q1 * (difwd / ikf)) / sqrtTerm : 0;
  const dqbdvbc = (q1 * q1 / vaf) * ((1 + sqrtTerm) / 2);

  const ibe = ifwd / bf + gmin * vbe;
  const ibc = irev / br + gmin * vbc;
  const ib = ibe + ibc;

  const it = (ifwd - irev) / qb;
  const ic = it - ibc;
  const ie = -(ic + ib);

  const gpi = difwd / bf + gmin;
  const gmu = direv / br + gmin;

  const gm = (difwd * qb - (ifwd - irev) * dqbdvbe) / (qb * qb);
  const go = (-direv * qb - (ifwd - irev) * dqbdvbc) / (qb * qb) - gmu;

  const cje = p.CJE ?? 5e-12;
  const cjc = p.CJC ?? 2e-12;
  const tf = p.TF ?? 3e-10;
  const cbe = cje * (vbe < 0.35 ? Math.pow(1 - vbe / 0.75, -0.33) : 1.35) + tf * Math.max(0, gm);
  const cbc = cjc * (vbc < 0.35 ? Math.pow(1 - vbc / 0.75, -0.33) : 1.35);

  return { ic, ib, ie, gpi, gmu, gm, go, cbe, cbc };
}

export interface MosEvalResult {
  id: number; // Drain -> Source current
  gm: number; // dId/dVgs
  gds: number; // dId/dVds
  cgs: number;
  cgd: number;
  cds: number;
}

/**
 * Evaluates Level-1 Shichman-Hodges MOSFET with smooth subthreshold transition
 * (C1 continuous across Vth so Newton-Raphson converges reliably).
 * Caller handles PMOS sign reversal.
 */
export function evaluateMosfet(
  vgs: number,
  vds: number,
  model: SpiceModelCard | undefined,
  wOverride?: number,
  lOverride?: number,
  gmin = 1e-12
): MosEvalResult {
  const p = model?.params ?? {};
  const vto = Math.abs(p.VTO ?? 2.0);
  const kp = p.KP ?? 0.1;
  const lambda = p.LAMBDA ?? 0.02;
  const w = wOverride ?? p.W ?? 1;
  const l = lOverride ?? p.L ?? 1;
  const beta = kp * (w / Math.max(1e-6, l));

  // Reverse drain/source symmetry if Vds < 0
  let reversed = false;
  let vgsEff = vgs;
  let vdsEff = vds;
  if (vds < 0) {
    reversed = true;
    vdsEff = -vds;
    vgsEff = vgs - vds;
  }

  // Smooth softplus for overdrive voltage: vov = delta * ln(1 + exp((vgsEff - vto)/delta))
  const delta = 0.05; // 50mV thermal smoothing width
  const u = (vgsEff - vto) / delta;
  let vov: number;
  let dvovDvgs: number;
  if (u > 30) {
    vov = vgsEff - vto;
    dvovDvgs = 1;
  } else if (u < -30) {
    vov = delta * Math.exp(u);
    dvovDvgs = Math.exp(u);
  } else {
    const eu = Math.exp(u);
    vov = delta * Math.log(1 + eu);
    dvovDvgs = eu / (1 + eu);
  }

  let ids = 0;
  let gmEff = 0;
  let gdsEff = gmin;

  if (vdsEff < vov) {
    // Triode / linear region
    const mod = 1 + lambda * vdsEff;
    const base = beta * (vov * vdsEff - 0.5 * vdsEff * vdsEff);
    ids = base * mod + gmin * vdsEff;
    gmEff = beta * vdsEff * mod * dvovDvgs;
    gdsEff = beta * (vov - vdsEff) * mod + beta * (vov * vdsEff - 0.5 * vdsEff * vdsEff) * lambda + gmin;
  } else {
    // Saturation region
    const mod = 1 + lambda * vdsEff;
    const base = 0.5 * beta * vov * vov;
    ids = base * mod + gmin * vdsEff;
    gmEff = beta * vov * mod * dvovDvgs;
    gdsEff = base * lambda + gmin;
  }

  const cgs = p.CGS ?? 1e-12;
  const cgd = p.CGD ?? 5e-13;
  const cds = p.CDS ?? 5e-13;

  if (reversed) {
    // Drain & source swapped: Id = -ids, Vgs_eff = Vgd = Vgs - Vds
    // dId/dVgs = -gmEff, dId/dVds = -( -gmEff - gdsEff ) = gmEff + gdsEff
    return {
      id: -ids,
      gm: -gmEff,
      gds: gmEff + gdsEff,
      cgs: cgd,
      cgd: cgs,
      cds,
    };
  }

  return {
    id: ids,
    gm: gmEff,
    gds: gdsEff,
    cgs,
    cgd,
    cds,
  };
}

/**
 * Evaluates Level-1 JFET (NJF/PJF).
 */
export function evaluateJfet(
  vgs: number,
  vds: number,
  model: SpiceModelCard | undefined,
  gmin = 1e-12
): { id: number; gm: number; gds: number; ig: number; gg: number; cgs: number; cgd: number } {
  const p = model?.params ?? {};
  const vto = p.VTO ?? -1.5; // negative for NJF
  const beta = p.BETA ?? 1e-3;
  const lambda = p.LAMBDA ?? 0.015;
  const is = p.IS ?? 1e-14;

  // Smooth gate-source diode conduction if forward biased
  const vt = 0.02585;
  const eg = safeExp(vgs / vt);
  const ig = is * (eg - 1) + gmin * vgs;
  const gg = (is / vt) * eg + gmin;

  const vovRaw = vgs - vto;
  const delta = 0.03;
  const u = vovRaw / delta;
  const vov = u > 30 ? vovRaw : u < -30 ? delta * Math.exp(u) : delta * Math.log(1 + Math.exp(u));
  const dvov = u > 30 ? 1 : u < -30 ? Math.exp(u) : Math.exp(u) / (1 + Math.exp(u));

  const vdsEff = Math.max(0, vds);
  const mod = 1 + lambda * vdsEff;
  let id: number;
  let gm: number;
  let gds: number;

  if (vdsEff < vov) {
    id = beta * (2 * vov * vdsEff - vdsEff * vdsEff) * mod + gmin * vds;
    gm = 2 * beta * vdsEff * mod * dvov;
    gds = beta * (2 * vov - 2 * vdsEff) * mod + beta * (2 * vov * vdsEff - vdsEff * vdsEff) * lambda + gmin;
  } else {
    id = beta * vov * vov * mod + gmin * vds;
    gm = 2 * beta * vov * mod * dvov;
    gds = beta * vov * vov * lambda + gmin;
  }

  return {
    id,
    gm,
    gds,
    ig,
    gg,
    cgs: p.CGS ?? 4e-12,
    cgd: p.CGD ?? 2e-12,
  };
}
