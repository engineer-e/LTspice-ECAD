/**
 * Phase 11: Semiconductor Physics & 1D TCAD Simulation Engine
 * - Material Physics (Si, GaAs, 4H-SiC, GaN) with temperature-dependent bandgap & intrinsic carrier concentration
 * - 1D Nonlinear Poisson-Boltzmann PN Junction Solver (Newton-Raphson + Tridiagonal Thomas LU)
 * - Drift-Diffusion Shockley/Sah-Noyce-Shockley I-V & Depletion C-V Extraction
 * - Physical MOSFET Channel Characterization & SPICE .model Parameter Extractor
 */

export type SemiconductorMaterialId = 'Si' | 'GaAs' | '4H-SiC' | 'GaN';

export interface SemiconductorMaterial {
  id: SemiconductorMaterialId;
  name: string;
  eg300Ev: number;
  varshniAlphaEvK: number;
  varshniBetaK: number;
  nc300Cm3: number;
  nv300Cm3: number;
  epsRel: number;
  muN300Cm2Vs: number;
  muP300Cm2Vs: number;
  vSatCmS: number;
  eCritVPerCm: number;
}

export const SEMICONDUCTOR_MATERIALS: Record<SemiconductorMaterialId, SemiconductorMaterial> = {
  Si: {
    id: 'Si',
    name: 'Silicon (Si)',
    eg300Ev: 1.124,
    varshniAlphaEvK: 4.73e-4,
    varshniBetaK: 636,
    nc300Cm3: 2.86e19,
    nv300Cm3: 3.10e19,
    epsRel: 11.7,
    muN300Cm2Vs: 1417,
    muP300Cm2Vs: 470,
    vSatCmS: 1.07e7,
    eCritVPerCm: 3.0e5,
  },
  GaAs: {
    id: 'GaAs',
    name: 'Gallium Arsenide (GaAs)',
    eg300Ev: 1.424,
    varshniAlphaEvK: 5.405e-4,
    varshniBetaK: 204,
    nc300Cm3: 4.7e17,
    nv300Cm3: 9.0e18,
    epsRel: 12.9,
    muN300Cm2Vs: 8500,
    muP300Cm2Vs: 400,
    vSatCmS: 1.2e7,
    eCritVPerCm: 4.0e5,
  },
  '4H-SiC': {
    id: '4H-SiC',
    name: 'Silicon Carbide (4H-SiC)',
    eg300Ev: 3.26,
    varshniAlphaEvK: 6.5e-4,
    varshniBetaK: 1300,
    nc300Cm3: 1.69e19,
    nv300Cm3: 2.49e19,
    epsRel: 9.7,
    muN300Cm2Vs: 950,
    muP300Cm2Vs: 115,
    vSatCmS: 2.0e7,
    eCritVPerCm: 2.2e6,
  },
  GaN: {
    id: 'GaN',
    name: 'Gallium Nitride (GaN)',
    eg300Ev: 3.39,
    varshniAlphaEvK: 9.09e-4,
    varshniBetaK: 830,
    nc300Cm3: 2.3e18,
    nv300Cm3: 4.6e19,
    epsRel: 8.9,
    muN300Cm2Vs: 1250,
    muP300Cm2Vs: 170,
    vSatCmS: 2.5e7,
    eCritVPerCm: 3.3e6,
  },
};

export interface PnJunctionConfig {
  material: SemiconductorMaterialId;
  naCm3: number;       // Acceptor doping P-side (cm^-3)
  ndCm3: number;       // Donor doping N-side (cm^-3)
  tempK: number;       // Lattice temperature (K)
  vBiasV: number;      // Applied bias (+ forward, - reverse)
  areaUm2: number;     // Junction cross-section area (um^2)
  profile: 'abrupt' | 'graded';
  tauNs: number;       // Minority carrier lifetime (ns)
}

export interface PnJunctionTcadResult {
  xUm: number[];
  netDopingCm3: number[];
  potentialV: number[];
  eFieldKVPerCm: number[];
  ecEv: number[];
  evEv: number[];
  electronConcCm3: number[];
  holeConcCm3: number[];
  vbiV: number;
  depletionWidthUm: number;
  maxEFieldKVPerCm: number;
  breakdownVoltageV: number;
  ivCurve: Array<{ v: number; iMa: number }>;
  cvCurve: Array<{ vr: number; cPf: number }>;
  extractedSpiceModel: string;
  egEv: number;
  niCm3: number;
  convergenceIterations: number;
}

const Q_C = 1.602176634e-19;
const KB_EV = 8.617333262e-5;
const EPS0_F_PER_CM = 8.854187817e-14;

export function computeMaterialAtTemp(matId: SemiconductorMaterialId, tempK: number) {
  const m = SEMICONDUCTOR_MATERIALS[matId];
  const eg0 = m.eg300Ev + (m.varshniAlphaEvK * 90000) / (300 + m.varshniBetaK);
  const egEv = eg0 - (m.varshniAlphaEvK * tempK * tempK) / (tempK + m.varshniBetaK);
  const tRatio = tempK / 300;
  const nc = m.nc300Cm3 * Math.pow(tRatio, 1.5);
  const nv = m.nv300Cm3 * Math.pow(tRatio, 1.5);
  const niCm3 = Math.sqrt(nc * nv) * Math.exp(-egEv / (2 * KB_EV * tempK));
  const vt = KB_EV * tempK;
  const muN = m.muN300Cm2Vs * Math.pow(tRatio, -2.1);
  const muP = m.muP300Cm2Vs * Math.pow(tRatio, -2.2);
  return { m, egEv, niCm3, vt, muN, muP };
}

/**
 * Thomas tridiagonal solver for J * deltaPsi = -F
 */
function solveTridiagonal(a: Float64Array, b: Float64Array, c: Float64Array, d: Float64Array): Float64Array {
  const n = d.length;
  const cp = new Float64Array(n);
  const dp = new Float64Array(n);
  const x = new Float64Array(n);

  cp[0] = c[0] / b[0];
  dp[0] = d[0] / b[0];
  for (let i = 1; i < n; i++) {
    const denom = b[i] - a[i] * cp[i - 1];
    cp[i] = i < n - 1 ? c[i] / denom : 0;
    dp[i] = (d[i] - a[i] * dp[i - 1]) / denom;
  }
  x[n - 1] = dp[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    x[i] = dp[i] - cp[i] * x[i + 1];
  }
  return x;
}

export function solve1DPnJunctionTcad(cfg: PnJunctionConfig): PnJunctionTcadResult {
  const { m, egEv, niCm3, vt, muN, muP } = computeMaterialAtTemp(cfg.material, cfg.tempK);
  const epsS = m.epsRel * EPS0_F_PER_CM;

  const vbiV = Math.max(0.05, vt * Math.log((cfg.naCm3 * cfg.ndCm3) / Math.max(1, niCm3 * niCm3)));
  const vAppliedEff = Math.min(vbiV - 0.08, cfg.vBiasV); // safe depletion clamp for Poisson
  const vTot = Math.max(0.04, vbiV - vAppliedEff);

  // Analytical depletion width to size TCAD simulation domain appropriately
  const wDepCm = Math.sqrt(((2 * epsS) / Q_C) * ((cfg.naCm3 + cfg.ndCm3) / (cfg.naCm3 * cfg.ndCm3)) * vTot);
  const domainCm = Math.max(2e-4, Math.min(25e-4, wDepCm * 4.5));
  const N = 161;
  const dxCm = domainCm / (N - 1);
  const mid = Math.floor(N / 2);

  const xUm = new Array<number>(N);
  const netDopingCm3 = new Array<number>(N);
  const transitionLen = cfg.profile === 'graded' ? wDepCm * 0.35 : dxCm * 0.4;

  for (let i = 0; i < N; i++) {
    const xCm = (i - mid) * dxCm;
    xUm[i] = xCm * 1e4;
    if (cfg.profile === 'abrupt') {
      netDopingCm3[i] = i < mid ? -cfg.naCm3 : cfg.ndCm3;
    } else {
      const s = 0.5 * (1 + Math.tanh(xCm / Math.max(1e-6, transitionLen)));
      netDopingCm3[i] = -cfg.naCm3 * (1 - s) + cfg.ndCm3 * s;
    }
  }

  // Normalized thermal-voltage potential u = psi / vt
  const u = new Float64Array(N);
  const uLeft = -Math.log(Math.max(1, cfg.naCm3 / niCm3));
  const uRight = Math.log(Math.max(1, cfg.ndCm3 / niCm3)) - vAppliedEff / vt;
  const uSplit = uRight - uLeft;

  // Initial guess: smooth tanh across junction
  for (let i = 0; i < N; i++) {
    const xi = ((i - mid) * dxCm) / Math.max(wDepCm * 0.25, dxCm * 2);
    u[i] = 0.5 * (uLeft + uRight) + 0.5 * uSplit * Math.tanh(xi);
  }
  u[0] = uLeft;
  u[N - 1] = uRight;

  // Scale factor lambda^2 = (dx^2 * q * ni) / (epsS * vt)
  const coeff = (dxCm * dxCm * Q_C) / (epsS * vt);

  // Depletion-quasi-Fermi approximation: p(x) uses left quasi-Fermi (0), n(x) uses right quasi-Fermi (-vAppliedEff/vt)
  const phiN = vAppliedEff / vt;
  const innerN = N - 2;
  const aDiag = new Float64Array(innerN);
  const bDiag = new Float64Array(innerN);
  const cDiag = new Float64Array(innerN);
  const rhs = new Float64Array(innerN);

  let iter = 0;
  for (; iter < 45; iter++) {
    let maxStep = 0;
    for (let k = 0; k < innerN; k++) {
      const i = k + 1;
      const uVal = u[i];
      // Clamp exponents for numerical overflow safety
      const pArg = Math.max(-75, Math.min(75, -uVal));
      const nArg = Math.max(-75, Math.min(75, uVal + phiN));
      const p = niCm3 * Math.exp(pArg);
      const n = niCm3 * Math.exp(nArg);

      const fLap = u[i + 1] - 2 * uVal + u[i - 1];
      const fPoisson = coeff * (p - n + netDopingCm3[i]);
      const residual = fLap + fPoisson;
      const dFdU = -2 - coeff * (p + n);

      aDiag[k] = k === 0 ? 0 : 1;
      bDiag[k] = dFdU;
      cDiag[k] = k === innerN - 1 ? 0 : 1;
      rhs[k] = -residual;
    }

    const delta = solveTridiagonal(aDiag, bDiag, cDiag, rhs);
    for (let k = 0; k < innerN; k++) {
      const clamped = Math.max(-10, Math.min(10, delta[k]));
      u[k + 1] += clamped;
      if (Math.abs(clamped) > maxStep) maxStep = Math.abs(clamped);
    }
    if (maxStep < 1e-6) break;
  }

  const potentialV = new Array<number>(N);
  const eFieldKVPerCm = new Array<number>(N);
  const ecEv = new Array<number>(N);
  const evEv = new Array<number>(N);
  const electronConcCm3 = new Array<number>(N);
  const holeConcCm3 = new Array<number>(N);

  let maxEFieldKVPerCm = 0;
  for (let i = 0; i < N; i++) {
    potentialV[i] = u[i] * vt;
    const pArg = Math.max(-75, Math.min(75, -u[i]));
    const nArg = Math.max(-75, Math.min(75, u[i] + phiN));
    holeConcCm3[i] = Math.max(1e-5, niCm3 * Math.exp(pArg));
    electronConcCm3[i] = Math.max(1e-5, niCm3 * Math.exp(nArg));
    // Energy bands relative to equilibrium Fermi level
    ecEv[i] = egEv / 2 - potentialV[i];
    evEv[i] = -egEv / 2 - potentialV[i];
  }

  for (let i = 0; i < N; i++) {
    const dv =
      i === 0
        ? potentialV[1] - potentialV[0]
        : i === N - 1
          ? potentialV[N - 1] - potentialV[N - 2]
          : (potentialV[i + 1] - potentialV[i - 1]) / 2;
    const eKV = (-dv / dxCm) / 1000;
    eFieldKVPerCm[i] = eKV;
    if (Math.abs(eKV) > maxEFieldKVPerCm) maxEFieldKVPerCm = Math.abs(eKV);
  }

  // Minority carrier diffusion lengths & Shockley IS
  const areaCm2 = cfg.areaUm2 * 1e-8;
  const tauS = cfg.tauNs * 1e-9;
  const dn = muN * vt;
  const dp = muP * vt;
  const ln = Math.sqrt(dn * tauS);
  const lp = Math.sqrt(dp * tauS);
  const isAmp = Q_C * areaCm2 * niCm3 * niCm3 * (dn / (ln * cfg.naCm3) + dp / (lp * cfg.ndCm3));
  const cjoF = areaCm2 * Math.sqrt((Q_C * epsS * (cfg.naCm3 * cfg.ndCm3)) / (2 * (cfg.naCm3 + cfg.ndCm3) * vbiV));
  const nEff = cfg.naCm3 > 1e17 && cfg.ndCm3 > 1e17 ? 1.15 : 1.05;
  const rsBulk = 0.002 / Math.max(1e-6, areaCm2 * Q_C * (muN * cfg.ndCm3 * 0.05));
  const rsClamped = Math.min(25, Math.max(0.05, rsBulk));

  // Analytical avalanche breakdown estimate: BV = epsS * E_crit^2 / (2 * q * N_low)
  const nLow = Math.min(cfg.naCm3, cfg.ndCm3);
  const breakdownVoltageV = Math.min(2500, Math.max(3.5, (epsS * m.eCritVPerCm * m.eCritVPerCm) / (2 * Q_C * nLow)));

  const ivCurve: Array<{ v: number; iMa: number }> = [];
  for (let v = -Math.min(10, breakdownVoltageV * 0.4); v <= 1.2; v += 0.05) {
    // Solve v_j + I*rs = v via 8 Newton steps
    let vj = Math.min(v, 0.85 * vbiV);
    for (let k = 0; k < 10; k++) {
      const expArg = Math.min(36, vj / (nEff * vt));
      const iFwd = isAmp * (Math.exp(expArg) - 1);
      const aval = v < -breakdownVoltageV * 0.9 ? -isAmp * 1e6 * Math.exp(-(v + breakdownVoltageV) / 0.2) : 0;
      const iTot = iFwd + aval;
      const f = vj + iTot * rsClamped - v;
      const df = 1 + (rsClamped * isAmp * Math.exp(expArg)) / (nEff * vt);
      vj -= f / df;
    }
    const iFinal = isAmp * (Math.exp(Math.min(36, vj / (nEff * vt))) - 1);
    ivCurve.push({ v: Math.round(v * 100) / 100, iMa: iFinal * 1000 });
  }

  const cvCurve: Array<{ vr: number; cPf: number }> = [];
  const gradM = cfg.profile === 'graded' ? 0.333 : 0.5;
  for (let vr = 0; vr <= 10; vr += 0.5) {
    const cPf = (cjoF / Math.pow(1 + vr / vbiV, gradM)) * 1e12;
    cvCurve.push({ vr, cPf });
  }

  const extractedSpiceModel = `.model D_TCAD_${cfg.material.replace(/[^A-Za-z0-9]/g, '')} D(IS=${isAmp.toExponential(3)} N=${nEff.toFixed(2)} RS=${rsClamped.toFixed(2)} CJO=${(cjoF * 1e12).toFixed(3)}p VJ=${vbiV.toFixed(3)} M=${gradM.toFixed(3)} EG=${egEv.toFixed(3)} BV=${breakdownVoltageV.toFixed(1)})`;

  return {
    xUm,
    netDopingCm3,
    potentialV,
    eFieldKVPerCm,
    ecEv,
    evEv,
    electronConcCm3,
    holeConcCm3,
    vbiV,
    depletionWidthUm: wDepCm * 1e4,
    maxEFieldKVPerCm,
    breakdownVoltageV,
    ivCurve,
    cvCurve,
    extractedSpiceModel,
    egEv,
    niCm3,
    convergenceIterations: iter,
  };
}

export interface MosfetTcadConfig {
  material: SemiconductorMaterialId;
  channelLengthUm: number;
  widthUm: number;
  toxNm: number;
  naSubCm3: number;
  tempK: number;
}

export interface MosfetTcadResult {
  vthV: number;
  coxUfPerCm2: number;
  kpUAperV2: number;
  idVdsFamilies: Array<{ vgs: number; points: Array<{ vds: number; idMa: number }> }>;
  idVgsTransfer: Array<{ vgs: number; idMa: number }>;
  extractedSpiceModel: string;
}

export function solveMosfetTcad(cfg: MosfetTcadConfig): MosfetTcadResult {
  const { m, niCm3, vt, muN } = computeMaterialAtTemp(cfg.material, cfg.tempK);
  const epsOx = 3.9 * EPS0_F_PER_CM;
  const epsS = m.epsRel * EPS0_F_PER_CM;
  const toxCm = cfg.toxNm * 1e-7;
  const cox = epsOx / toxCm; // F/cm^2

  const phiF = vt * Math.log(cfg.naSubCm3 / Math.max(1, niCm3));
  const vfb = -0.55 - phiF; // n+ poly gate approximation
  const qDep = Math.sqrt(2 * epsS * Q_C * cfg.naSubCm3 * (2 * phiF));
  const vthV = Math.max(0.25, vfb + 2 * phiF + qDep / cox);
  const gamma = Math.sqrt(2 * epsS * Q_C * cfg.naSubCm3) / cox;

  const wOverL = cfg.widthUm / Math.max(0.05, cfg.channelLengthUm);
  const kp = muN * cox; // A/V^2
  const lambda = 0.04 / Math.max(0.2, cfg.channelLengthUm);

  const evalIdMa = (vgs: number, vds: number): number => {
    const vov = vgs - vthV;
    if (vov <= 0) {
      // Subthreshold leakage
      return kp * wOverL * vt * vt * Math.exp(vov / (1.4 * vt)) * (1 - Math.exp(-vds / vt)) * 1000;
    }
    // Velocity saturation effective Vdsat
    const eSat = (2 * m.vSatCmS) / muN;
    const vDsat = (vov * eSat * (cfg.channelLengthUm * 1e-4)) / (vov + eSat * (cfg.channelLengthUm * 1e-4));
    const vEff = Math.min(vds, vDsat);
    const idA = kp * wOverL * ((vov - 0.5 * vEff) * vEff) * (1 + lambda * vds) / (1 + vEff / (eSat * cfg.channelLengthUm * 1e-4));
    return idA * 1000;
  };

  const vgsList = [1.0, 1.5, 2.0, 2.5, 3.0];
  const idVdsFamilies = vgsList.map((vgs) => {
    const points: Array<{ vds: number; idMa: number }> = [];
    for (let vds = 0; vds <= 3.5; vds += 0.1) {
      points.push({ vds: Math.round(vds * 10) / 10, idMa: evalIdMa(vgs, vds) });
    }
    return { vgs, points };
  });

  const idVgsTransfer: Array<{ vgs: number; idMa: number }> = [];
  for (let vgs = 0; vgs <= 3.3; vgs += 0.1) {
    idVgsTransfer.push({ vgs: Math.round(vgs * 10) / 10, idMa: evalIdMa(vgs, 2.5) });
  }

  const extractedSpiceModel = `.model NMOS_TCAD NMOS(VTO=${vthV.toFixed(3)} KP=${kp.toExponential(3)} GAMMA=${gamma.toFixed(3)} LAMBDA=${lambda.toFixed(4)} TOX=${(cfg.toxNm * 1e-9).toExponential(2)})`;

  return {
    vthV,
    coxUfPerCm2: cox * 1e6,
    kpUAperV2: kp * 1e6,
    idVdsFamilies,
    idVgsTransfer,
    extractedSpiceModel,
  };
}
