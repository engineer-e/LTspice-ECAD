/**
 * Phase 13: Reliability, Statistical Monte Carlo, Sensitivity & Aging Physics Engine
 * - Real SPICE-in-the-loop Monte Carlo simulation (Gaussian / Uniform tolerances)
 * - Worst-Case Min/Max Corner Analysis & Local Normalized Sensitivity S_p^y
 * - Yield & Process Capability Index (Cpk)
 * - Arrhenius Thermal Aging Acceleration & Black's Law Electromigration MTTF
 */

import { ConnectivityResult, PlacedComponent, SchematicDocument, SimulationConfig } from '../core/types';
import { generateSpiceNetlist } from '../connectivity/netlistEngine';
import { parseEngineeringValue } from '../core/units';
import { runSpiceSimulation } from '../spice/solver';

export interface MonteCarloConfig {
  runs: number;
  resTolPct: number;
  capTolPct: number;
  indTolPct: number;
  srcTolPct: number;
  distribution: 'gaussian' | 'uniform';
  targetNode: string; // e.g. 'out'
  lsl: number;
  usl: number;
  seed: number;
}

export interface SensitivityItem {
  ref: string;
  nominalValue: number;
  normalizedSensitivity: number; // (dy/y) / (dp/p)
  impactPctPer10PctTol: number;
}

export interface MonteCarloResult {
  runsCompleted: number;
  targetNode: string;
  values: number[];
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  cpk: number;
  yieldPct: number;
  bins: Array<{ binCenter: number; count: number }>;
  worstCaseLow: number;
  worstCaseHigh: number;
  sensitivities: SensitivityItem[];
  elapsedMs: number;
}

function makeSeededRng(seed: number) {
  let s = seed >>> 0 || 123456789;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function sampleMultiplier(rand: () => number, tolPct: number, dist: 'gaussian' | 'uniform'): number {
  const frac = tolPct / 100;
  if (frac <= 0) return 1;
  if (dist === 'uniform') {
    return 1 + (rand() * 2 - 1) * frac;
  }
  // Box-Muller Gaussian where 3-sigma = tolPct
  const u1 = Math.max(1e-9, rand());
  const u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  const clampedZ = Math.max(-3.5, Math.min(3.5, z));
  return Math.max(0.05, 1 + clampedZ * (frac / 3));
}

function extractTargetScalar(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simConfig: SimulationConfig,
  targetNode: string
): number | null {
  const opCfg: SimulationConfig = { ...simConfig, analysis: 'op', stepEnabled: false };
  const net = generateSpiceNetlist(doc, conn, opCfg);
  const res = runSpiceSimulation(net, opCfg);
  if (!res.success || res.steps.length === 0) return null;
  const opV = res.steps[0].opVoltages;
  if (targetNode in opV) return opV[targetNode];
  const keys = Object.keys(opV).filter((k) => k !== '0');
  return keys.length > 0 ? opV[keys[0]] : null;
}

export function runMonteCarloAndSensitivity(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simConfig: SimulationConfig,
  cfg: MonteCarloConfig
): MonteCarloResult {
  const t0 = performance.now();
  const rand = makeSeededRng(cfg.seed);

  const adjustable = doc.components.filter((c) => {
    if (c.kind === 'R' || c.kind === 'C' || c.kind === 'L' || c.kind === 'V') {
      const val = parseEngineeringValue(c.value);
      return val !== null && Number.isFinite(val) && val !== 0;
    }
    return false;
  });

  const nominalY = extractTargetScalar(doc, conn, simConfig, cfg.targetNode) ?? 0;

  // 1. Local sensitivity analysis (+1% perturbation per component)
  const sensitivities: SensitivityItem[] = [];
  for (const comp of adjustable) {
    const nom = parseEngineeringValue(comp.value)!;
    const modDoc: SchematicDocument = {
      ...doc,
      components: doc.components.map((c) =>
        c.id === comp.id ? { ...c, value: (nom * 1.01).toPrecision(8) } : c
      ),
    };
    const yPert = extractTargetScalar(modDoc, conn, simConfig, cfg.targetNode) ?? nominalY;
    const relDy = Math.abs(nominalY) > 1e-12 ? (yPert - nominalY) / nominalY : yPert - nominalY;
    const s = relDy / 0.01;
    const tol =
      comp.kind === 'R'
        ? cfg.resTolPct
        : comp.kind === 'C'
          ? cfg.capTolPct
          : comp.kind === 'L'
            ? cfg.indTolPct
            : cfg.srcTolPct;
    sensitivities.push({
      ref: comp.ref,
      nominalValue: nom,
      normalizedSensitivity: s,
      impactPctPer10PctTol: Math.abs(s) * tol,
    });
  }
  sensitivities.sort((a, b) => Math.abs(b.normalizedSensitivity) - Math.abs(a.normalizedSensitivity));

  // 2. Worst-case corners using sensitivity signs
  const buildCornerDoc = (sign: 1 | -1): SchematicDocument => ({
    ...doc,
    components: doc.components.map((c: PlacedComponent) => {
      const nom = parseEngineeringValue(c.value);
      if (nom === null) return c;
      const sens = sensitivities.find((s) => s.ref === c.ref)?.normalizedSensitivity ?? 0;
      const tol =
        c.kind === 'R'
          ? cfg.resTolPct
          : c.kind === 'C'
            ? cfg.capTolPct
            : c.kind === 'L'
              ? cfg.indTolPct
              : c.kind === 'V'
                ? cfg.srcTolPct
                : 0;
      if (tol === 0) return c;
      const dir = (sens >= 0 ? 1 : -1) * sign;
      return { ...c, value: (nom * (1 + (dir * tol) / 100)).toPrecision(8) };
    }),
  });

  const wcLow = extractTargetScalar(buildCornerDoc(-1), conn, simConfig, cfg.targetNode) ?? nominalY;
  const wcHigh = extractTargetScalar(buildCornerDoc(1), conn, simConfig, cfg.targetNode) ?? nominalY;

  // 3. Monte Carlo SPICE trials
  const values: number[] = [];
  for (let r = 0; r < cfg.runs; r++) {
    const mcDoc: SchematicDocument = {
      ...doc,
      components: doc.components.map((c) => {
        const nom = parseEngineeringValue(c.value);
        if (nom === null) return c;
        let tol = 0;
        if (c.kind === 'R') tol = cfg.resTolPct;
        else if (c.kind === 'C') tol = cfg.capTolPct;
        else if (c.kind === 'L') tol = cfg.indTolPct;
        else if (c.kind === 'V') tol = cfg.srcTolPct;
        if (tol === 0) return c;
        const mult = sampleMultiplier(rand, tol, cfg.distribution);
        return { ...c, value: (nom * mult).toPrecision(8) };
      }),
    };
    const y = extractTargetScalar(mcDoc, conn, simConfig, cfg.targetNode);
    if (y !== null && Number.isFinite(y)) values.push(y);
  }

  const n = Math.max(1, values.length);
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, n - 1);
  const stdDev = Math.sqrt(variance);
  const min = values.length > 0 ? Math.min(...values) : nominalY;
  const max = values.length > 0 ? Math.max(...values) : nominalY;

  const passCount = values.filter((v) => v >= cfg.lsl && v <= cfg.usl).length;
  const yieldPct = (passCount / n) * 100;
  const cpk =
    stdDev > 1e-12
      ? Math.min((cfg.usl - mean) / (3 * stdDev), (mean - cfg.lsl) / (3 * stdDev))
      : mean >= cfg.lsl && mean <= cfg.usl
        ? 3.0
        : 0;

  // Histogram (12 bins)
  const numBins = 12;
  const span = Math.max(1e-9, max - min);
  const binW = span / numBins;
  const bins = Array.from({ length: numBins }, (_, i) => ({
    binCenter: min + (i + 0.5) * binW,
    count: 0,
  }));
  for (const v of values) {
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor((v - min) / binW)));
    bins[idx].count++;
  }

  return {
    runsCompleted: values.length,
    targetNode: cfg.targetNode,
    values,
    mean,
    stdDev,
    min,
    max,
    cpk,
    yieldPct,
    bins,
    worstCaseLow: Math.min(wcLow, wcHigh),
    worstCaseHigh: Math.max(wcLow, wcHigh),
    sensitivities,
    elapsedMs: performance.now() - t0,
  };
}

export interface AgingAndEmResult {
  arrheniusAf: number;
  nominalMttfHours: number;
  deratedMttfHours: number;
  currentDensityAPerCm2: number;
  electromigrationMttfHours: number;
  fitRatePerBillionHours: number;
}

/**
 * Phase 13 Physics-of-Failure:
 * - Arrhenius Acceleration Factor AF = exp((Ea/kB)*(1/T_ref - 1/T_use))
 * - Black's Equation Electromigration MTTF = A * J^-n * exp(Ea_em / (kB*T))
 */
export function computeReliabilityPhysics(
  junctionTempC: number,
  traceCurrentMa: number,
  traceWidthMm: number,
  copperThicknessUm: number,
  eaEv = 0.7,
  baseMttfHours = 250000
): AgingAndEmResult {
  const kB = 8.617333262e-5;
  const tRefK = 27 + 273.15;
  const tUseK = Math.max(200, junctionTempC + 273.15);

  const arrheniusAf = Math.exp((eaEv / kB) * (1 / tRefK - 1 / tUseK));
  const deratedMttfHours = baseMttfHours / Math.max(0.01, arrheniusAf);
  const fitRatePerBillionHours = 1e9 / Math.max(1, deratedMttfHours);

  // Cross-sectional area in cm^2: (W_mm * 0.1 cm) * (t_um * 1e-4 cm)
  const areaCm2 = Math.max(1e-7, (traceWidthMm * 0.1) * (copperThicknessUm * 1e-4));
  const currentDensityAPerCm2 = Math.abs(traceCurrentMa * 1e-3) / areaCm2;
  const jEff = Math.max(1.0, currentDensityAPerCm2);
  // Cu Black's law parameters: A ~ 1.5e7, n = 1.8, Ea_em = 0.8 eV
  const electromigrationMttfHours = Math.min(
    1e9,
    1.5e7 * Math.pow(jEff, -1.8) * Math.exp(0.8 / (kB * tUseK))
  );

  return {
    arrheniusAf,
    nominalMttfHours: baseMttfHours,
    deratedMttfHours,
    currentDensityAPerCm2,
    electromigrationMttfHours,
    fitRatePerBillionHours,
  };
}
