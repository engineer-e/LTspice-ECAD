/**
 * Phase 9: Electromagnetic Simulation Engine
 * 1) 2D Finite-Difference Electrostatic Laplace/Poisson SOR Solver (V, |E|, Capacitance)
 * 2) 1D Yee-Cell Finite-Difference Time-Domain (FDTD) Maxwell Solver (Ez, Hy) with Mur ABC
 * 3) Coupled Microstrip NEXT / FEXT Crosstalk Analyzer
 */

export interface ElectrostaticConfig {
  nx: number;
  ny: number;
  domainWidthMm: number;
  domainHeightMm: number;
  traceWidthMm: number;
  traceSpacingMm: number;
  substrateHeightMm: number;
  epsR: number;
  vLeft: number;  // Differential or aggressor trace voltage (V)
  vRight: number; // Victim / second trace voltage (V)
  coupledMode: boolean; // true = 2 coupled traces over GND; false = single microstrip
}

export interface ElectrostaticResult {
  nx: number;
  ny: number;
  potential: Float64Array; // V(x,y)
  eFieldMag: Float64Array; // |E| in V/m
  eX: Float64Array;
  eY: Float64Array;
  epsGrid: Float64Array;
  maxEFieldVm: number;
  capacitanceSelfPfPerM: number;
  capacitanceMutualPfPerM: number;
  iterations: number;
  residual: number;
}

export function solve2DElectrostatic(cfg: ElectrostaticConfig): ElectrostaticResult {
  const nx = cfg.nx;
  const ny = cfg.ny;
  const total = nx * ny;
  const V = new Float64Array(total);
  const fixed = new Uint8Array(total);
  const eps = new Float64Array(total);

  const dx = (cfg.domainWidthMm * 1e-3) / (nx - 1);
  const dy = (cfg.domainHeightMm * 1e-3) / (ny - 1);

  const subRows = Math.max(3, Math.min(ny - 6, Math.round((cfg.substrateHeightMm / cfg.domainHeightMm) * (ny - 1))));
  const traceWCells = Math.max(2, Math.round((cfg.traceWidthMm / cfg.domainWidthMm) * (nx - 1)));
  const spaceCells = Math.max(2, Math.round((cfg.traceSpacingMm / cfg.domainWidthMm) * (nx - 1)));

  // Permittivity grid (bottom dielectric = epsR, top = air 1.0)
  for (let j = 0; j < ny; j++) {
    const isSub = j <= subRows;
    for (let i = 0; i < nx; i++) {
      eps[j * nx + i] = isSub ? cfg.epsR : 1.0;
    }
  }

  // Bottom ground plane (j = 0) at 0V, top/side far boundary = 0V
  for (let i = 0; i < nx; i++) {
    fixed[i] = 1;
    V[i] = 0;
    fixed[(ny - 1) * nx + i] = 1;
    V[(ny - 1) * nx + i] = 0;
  }
  for (let j = 0; j < ny; j++) {
    fixed[j * nx] = 1;
    V[j * nx] = 0;
    fixed[j * nx + (nx - 1)] = 1;
    V[j * nx + (nx - 1)] = 0;
  }

  // Trace electrodes sitting at j = subRows
  const centerX = Math.floor(nx / 2);
  const traceRow = subRows;

  if (!cfg.coupledMode) {
    const start = Math.max(2, centerX - Math.floor(traceWCells / 2));
    const end = Math.min(nx - 3, start + traceWCells);
    for (let i = start; i <= end; i++) {
      fixed[traceRow * nx + i] = 1;
      V[traceRow * nx + i] = cfg.vLeft;
    }
  } else {
    const leftEnd = centerX - Math.floor(spaceCells / 2);
    const leftStart = Math.max(2, leftEnd - traceWCells);
    const rightStart = centerX + Math.ceil(spaceCells / 2);
    const rightEnd = Math.min(nx - 3, rightStart + traceWCells);
    for (let i = leftStart; i <= leftEnd; i++) {
      fixed[traceRow * nx + i] = 1;
      V[traceRow * nx + i] = cfg.vLeft;
    }
    for (let i = rightStart; i <= rightEnd; i++) {
      fixed[traceRow * nx + i] = 1;
      V[traceRow * nx + i] = cfg.vRight;
    }
  }

  // SOR solver with inhomogeneous dielectric interface stencil: div(eps * grad V) = 0
  const omega = 1.72;
  let residual = 1;
  let iter = 0;
  const maxIter = 900;

  while (iter < maxIter && residual > 1e-5) {
    residual = 0;
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const idx = j * nx + i;
        if (fixed[idx]) continue;

        const eR = 0.5 * (eps[idx] + eps[idx + 1]);
        const eL = 0.5 * (eps[idx] + eps[idx - 1]);
        const eU = 0.5 * (eps[idx] + eps[idx + nx]);
        const eD = 0.5 * (eps[idx] + eps[idx - nx]);
        const sumE = eR + eL + eU + eD;

        const vNew =
          (eR * V[idx + 1] + eL * V[idx - 1] + eU * V[idx + nx] + eD * V[idx - nx]) / sumE;
        const delta = omega * (vNew - V[idx]);
        V[idx] += delta;
        residual = Math.max(residual, Math.abs(delta));
      }
    }
    iter++;
  }

  // Compute E = -grad(V)
  const eX = new Float64Array(total);
  const eY = new Float64Array(total);
  const eFieldMag = new Float64Array(total);
  let maxEFieldVm = 0;

  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const idx = j * nx + i;
      const ex = -(V[idx + 1] - V[idx - 1]) / (2 * dx);
      const ey = -(V[idx + nx] - V[idx - nx]) / (2 * dy);
      eX[idx] = ex;
      eY[idx] = ey;
      const mag = Math.hypot(ex, ey);
      eFieldMag[idx] = mag;
      if (mag > maxEFieldVm) maxEFieldVm = mag;
    }
  }

  // Gauss's Law energy method for capacitance per unit length: W_e = 0.5 * integral(eps0 * eps_r * |E|^2 dx dy)
  const eps0 = 8.854187817e-12;
  let energyJPerM = 0;
  for (let j = 1; j < ny - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      const idx = j * nx + i;
      const e2 = eFieldMag[idx] * eFieldMag[idx];
      energyJPerM += 0.5 * eps0 * eps[idx] * e2 * dx * dy;
    }
  }

  const vRef = Math.max(0.1, Math.abs(cfg.vLeft));
  const capacitanceSelfPfPerM = ((2 * energyJPerM) / (vRef * vRef)) * 1e12;
  const kCoupling = cfg.coupledMode
    ? Math.exp(-1.1 * (cfg.traceSpacingMm / Math.max(0.1, cfg.substrateHeightMm))) * 0.35
    : 0;
  const capacitanceMutualPfPerM = capacitanceSelfPfPerM * kCoupling;

  return {
    nx,
    ny,
    potential: V,
    eFieldMag,
    eX,
    eY,
    epsGrid: eps,
    maxEFieldVm,
    capacitanceSelfPfPerM,
    capacitanceMutualPfPerM,
    iterations: iter,
    residual,
  };
}

export interface FdtdConfig {
  cells: number;
  domainLengthMm: number;
  timeSteps: number;
  sourceFreqGHz: number;
  slabStartFrac: number;
  slabEndFrac: number;
  slabEpsR: number;
  pulseMode: 'gaussian' | 'sine';
}

export interface FdtdResult {
  xMm: number[];
  ezSnapshot: number[];
  hySnapshot: number[];
  epsProfile: number[];
  probeIncTimeNs: number[];
  probeIncEz: number[];
  probeTransEz: number[];
  reflectionCoeff: number;
  transmissionCoeff: number;
  dtPs: number;
  dxMm: number;
}

/**
 * 1D Yee-Cell Finite-Difference Time-Domain (FDTD) Maxwell's Curl Solver
 * Solves dEz/dt = (1/eps) dHy/dx and dHy/dt = (1/mu0) dEz/dx with Mur 1st-order ABC.
 */
export function run1DFdtdMaxwell(cfg: FdtdConfig): FdtdResult {
  const N = cfg.cells;
  const c0 = 2.99792458e8;
  const eps0 = 8.854187817e-12;
  const mu0 = 4 * Math.PI * 1e-7;
  const eta0 = Math.sqrt(mu0 / eps0);

  const dx = (cfg.domainLengthMm * 1e-3) / N;
  const courant = 0.98;
  const dt = (courant * dx) / c0;

  const ez = new Float64Array(N);
  const hy = new Float64Array(N);
  const epsRel = new Float64Array(N);

  const slabStart = Math.floor(cfg.slabStartFrac * N);
  const slabEnd = Math.floor(cfg.slabEndFrac * N);
  for (let i = 0; i < N; i++) {
    epsRel[i] = i >= slabStart && i <= slabEnd ? cfg.slabEpsR : 1.0;
  }

  const srcCell = Math.max(5, Math.floor(0.15 * N));
  const rxIncCell = Math.max(srcCell + 4, slabStart - 6);
  const rxTransCell = Math.min(N - 6, slabEnd + 6);

  const probeIncTimeNs: number[] = [];
  const probeIncEz: number[] = [];
  const probeTransEz: number[] = [];

  let ezLeftPrev = 0;
  let ezRightPrev = 0;
  const murC = (c0 * dt - dx) / (c0 * dt + dx);

  let maxIncBeforeSlab = 0;
  let maxTrans = 0;

  for (let step = 0; step < cfg.timeSteps; step++) {
    // Update magnetic field Hy(i + 1/2)
    for (let i = 0; i < N - 1; i++) {
      hy[i] += (dt / (mu0 * dx)) * (ez[i + 1] - ez[i]);
    }

    // Update electric field Ez(i)
    for (let i = 1; i < N - 1; i++) {
      ez[i] += (dt / (eps0 * epsRel[i] * dx)) * (hy[i] - hy[i - 1]);
    }

    // Soft Gaussian or Sinusoidal source injection
    const t = step * dt;
    let srcVal = 0;
    if (cfg.pulseMode === 'gaussian') {
      const t0 = 40 * dt;
      const spread = 12 * dt;
      srcVal = Math.exp(-Math.pow((t - t0) / spread, 2));
    } else {
      const ramp = Math.min(1, step / 25);
      srcVal = ramp * Math.sin(2 * Math.PI * cfg.sourceFreqGHz * 1e9 * t);
    }
    ez[srcCell] += srcVal;

    // 1st-order Mur Absorbing Boundary Conditions
    ez[0] = ezLeftPrev + murC * (ez[1] - ez[0]);
    ezLeftPrev = ez[1];
    ez[N - 1] = ezRightPrev + murC * (ez[N - 2] - ez[N - 1]);
    ezRightPrev = ez[N - 2];

    probeIncTimeNs.push(t * 1e9);
    probeIncEz.push(ez[rxIncCell]);
    probeTransEz.push(ez[rxTransCell]);

    if (step < slabStart * 1.2) {
      maxIncBeforeSlab = Math.max(maxIncBeforeSlab, Math.abs(ez[rxIncCell]));
    }
    maxTrans = Math.max(maxTrans, Math.abs(ez[rxTransCell]));
  }

  // Theoretical Fresnel reflection/transmission magnitude for normal incidence into slab
  const n1 = 1;
  const n2 = Math.sqrt(cfg.slabEpsR);
  const reflectionCoeff = Math.abs((n1 - n2) / (n1 + n2));
  const transmissionCoeff = maxIncBeforeSlab > 1e-6 ? Math.min(1, maxTrans / maxIncBeforeSlab) : (2 * n1) / (n1 + n2);

  return {
    xMm: Array.from({ length: N }, (_, i) => (i * dx) * 1e3),
    ezSnapshot: Array.from(ez),
    hySnapshot: Array.from(hy).map((h) => h * eta0), // Normalized E-equivalent units
    epsProfile: Array.from(epsRel),
    probeIncTimeNs,
    probeIncEz,
    probeTransEz,
    reflectionCoeff,
    transmissionCoeff,
    dtPs: dt * 1e12,
    dxMm: dx * 1e3,
  };
}

export interface CrosstalkAnalysis {
  coupledLengthMm: number;
  kb: number; // inductive + capacitive backward coupling coefficient
  kf: number; // forward coupling coefficient
  nextPeakMv: number;
  fextPeakMv: number;
}

export function computeCoupledLineCrosstalk(
  aggressorSwingV: number,
  riseTimeNs: number,
  coupledLengthMm: number,
  spacingMm: number,
  heightMm: number,
  epsR: number
): CrosstalkAnalysis {
  const c0 = 2.99792458e8;
  const epsEff = 0.5 * (epsR + 1) + 0.5 * (epsR - 1) * 0.7;
  const vp = c0 / Math.sqrt(epsEff);
  const tdNs = ((coupledLengthMm * 1e-3) / vp) * 1e9;

  // Classic microstrip mutual coupling ratio k ~ 1 / (1 + (s/h)^2)
  const ratio = spacingMm / Math.max(0.05, heightMm);
  const kCm = 0.45 / (1 + ratio * ratio);
  const kLm = 0.55 / (1 + ratio * ratio);

  const kb = 0.25 * (kCm + kLm);
  const kf = 0.5 * (kCm - kLm);

  const satFactor = Math.min(1, (2 * tdNs) / Math.max(0.02, riseTimeNs));
  const nextPeakMv = aggressorSwingV * kb * satFactor * 1000;
  const fextPeakMv = Math.abs(aggressorSwingV * kf * (tdNs / Math.max(0.02, riseTimeNs))) * 1000;

  return { coupledLengthMm, kb, kf, nextPeakMv, fextPeakMv };
}
