/**
 * Independent Mathematical & Physical Reference Calculators.
 * STRICT RULE: This module MUST NEVER import anything from ../spice/*.
 * Every analytical equation and numerical reference is computed purely from physical constants and closed-form math.
 */

const Q_C = 1.602176634e-19;
const K_B = 1.380649e-23;

export function refThermalVoltage(tempC: number): number {
  return (K_B * (tempC + 273.15)) / Q_C;
}

/** Exact analytical RC charging/discharging Vc(t) = V_inf + (V0 - V_inf)*exp(-t/(R*C)) */
export function refRcStepVoltage(t: number, v0: number, vInf: number, r: number, c: number): number {
  const tau = r * c;
  return vInf + (v0 - vInf) * Math.exp(-t / tau);
}

/** Exact analytical RL step current i(t) = (V_s / R) * (1 - exp(-R*t/L)) */
export function refRlStepCurrent(t: number, vStep: number, r: number, l: number): number {
  const tau = l / r;
  return (vStep / r) * (1 - Math.exp(-t / tau));
}

/**
 * Exact 2nd-order Series RLC step response for capacitor voltage Vc(t) from zero initial state.
 * Solves L*C*v'' + R*C*v' + v = V_step.
 */
export function refRlcStepCapVoltage(t: number, vStep: number, r: number, l: number, c: number): number {
  if (t <= 0) return 0;
  const alpha = r / (2 * l);
  const omega0 = 1 / Math.sqrt(l * c);
  if (alpha < omega0 - 1e-9) {
    // Underdamped
    const omegaD = Math.sqrt(omega0 * omega0 - alpha * alpha);
    return vStep * (1 - Math.exp(-alpha * t) * (Math.cos(omegaD * t) + (alpha / omegaD) * Math.sin(omegaD * t)));
  } else if (Math.abs(alpha - omega0) <= 1e-9) {
    // Critically damped
    return vStep * (1 - Math.exp(-alpha * t) * (1 + alpha * t));
  } else {
    // Overdamped
    const s1 = -alpha + Math.sqrt(alpha * alpha - omega0 * omega0);
    const s2 = -alpha - Math.sqrt(alpha * alpha - omega0 * omega0);
    const a1 = (vStep * s2) / (s1 - s2);
    const a2 = (-vStep * s1) / (s1 - s2);
    return vStep + a1 * Math.exp(s1 * t) + a2 * Math.exp(s2 * t);
  }
}

/** Exact complex transfer function H(jw) = 1 / (1 + j*w*R*C) for RC Low-Pass */
export function refRcTransferFunction(freqHz: number, r: number, c: number): { mag: number; magDb: number; phaseDeg: number } {
  const w = 2 * Math.PI * freqHz;
  const reDen = 1;
  const imDen = w * r * c;
  const denomSq = reDen * reDen + imDen * imDen;
  const hRe = reDen / denomSq;
  const hIm = -imDen / denomSq;
  const mag = Math.hypot(hRe, hIm);
  return {
    mag,
    magDb: 20 * Math.log10(Math.max(1e-18, mag)),
    phaseDeg: (Math.atan2(hIm, hRe) * 180) / Math.PI,
  };
}

/** Exact complex transfer function H(jw) = 1 / ((1 - w^2 L C) + j w R C) for Series RLC across C */
export function refRlcCapTransferFunction(
  freqHz: number,
  r: number,
  l: number,
  c: number
): { mag: number; magDb: number; phaseDeg: number } {
  const w = 2 * Math.PI * freqHz;
  const reDen = 1 - w * w * l * c;
  const imDen = w * r * c;
  const denomSq = reDen * reDen + imDen * imDen;
  const hRe = reDen / denomSq;
  const hIm = -imDen / denomSq;
  const mag = Math.hypot(hRe, hIm);
  return {
    mag,
    magDb: 20 * Math.log10(Math.max(1e-18, mag)),
    phaseDeg: (Math.atan2(hIm, hRe) * 180) / Math.PI,
  };
}

/**
 * Independent Transcendental Diode Loop Solver (Shockley + Rs + Zener BV)
 * Solves V_supply - I(V_d) * R_series - V_d = 0 using pure 60-iteration Bisection (guaranteed monotone root).
 */
export function refSolveDiodeSeriesResistor(params: {
  vSupply: number;
  rSeries: number;
  is: number;
  n: number;
  rs: number;
  bv?: number;
  ibv?: number;
  eg?: number;
  tempC?: number;
}): { vd: number; id: number } {
  const tempC = params.tempC ?? 27;
  const vt = refThermalVoltage(tempC);
  const tNorm = (tempC + 273.15) / 300.15;
  const eg = params.eg ?? 1.11;
  const isT = params.is * Math.pow(tNorm, 3) * Math.exp((eg / vt) * (1 - 1 / tNorm));
  const nVt = params.n * vt;
  const bv = params.bv ?? 1e6;
  const ibv = params.ibv ?? 1e-3;

  // Express V_d as a strictly increasing function of junction voltage v_j:
  // I(v_j) = Is*(exp(v_j/nVt)-1) - Ibv*exp(-(v_j+Bv)/Vt)
  // Loop KVL: F(v_j) = v_j + I(v_j)*(Rs + R_series) - V_supply = 0
  const evalI = (vj: number) => {
    const fwd = vj / nVt > 40 ? isT * Math.exp(40) * (1 + vj / nVt - 40) : isT * (Math.exp(vj / nVt) - 1);
    let rev = 0;
    if (bv < 1e4 && vj < -bv + 10 * vt) {
      const arg = -(vj + bv) / vt;
      rev = arg > 40 ? ibv * Math.exp(40) * (1 + arg - 40) : ibv * Math.exp(arg);
    }
    return fwd - rev;
  };

  let lo = Math.min(-bv - 2, params.vSupply - 2, -2);
  let hi = Math.max(2, params.vSupply + 2);
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const f = mid + evalI(mid) * (params.rs + params.rSeries) - params.vSupply;
    if (f < 0) lo = mid;
    else hi = mid;
  }
  const vj = 0.5 * (lo + hi);
  const id = evalI(vj);
  const vd = vj + id * params.rs;
  return { vd, id };
}

/** Independent Shichman-Hodges Level-1 Saturation / Triode MOSFET Current */
export function refMosfetCurrent(vgs: number, vds: number, vto: number, kp: number, lambda: number, w = 1, l = 1): number {
  const vov = vgs - vto;
  if (vov <= 0) return 0;
  const beta = kp * (w / l);
  if (vds < vov) {
    return beta * (vov * vds - 0.5 * vds * vds) * (1 + lambda * vds);
  }
  return 0.5 * beta * vov * vov * (1 + lambda * vds);
}
