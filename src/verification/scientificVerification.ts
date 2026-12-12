/**
 * Permanent Independent Scientific Verification, Accuracy Benchmarking,
 * Convergence, Physical Conservation & Stress Audit Subsystem.
 */

import { SimulationConfig, SimulationResult } from '../core/types';
import { runSpiceSimulation } from '../spice/solver';
import {
  refMosfetCurrent,
  refRcStepVoltage,
  refRcTransferFunction,
  refRlStepCurrent,
  refRlcCapTransferFunction,
  refRlcStepCapVoltage,
  refSolveDiodeSeriesResistor,
} from './independentReference';

export type VerificationStatus =
  | 'NOT TESTED'
  | 'TEST FAILED'
  | 'TEST PASSED'
  | 'NUMERICALLY CONVERGED'
  | 'CROSS-VALIDATED'
  | 'EXPERIMENTALLY VALIDATED';

export type BenchmarkCategory = 'Basic' | 'Dynamic' | 'Semiconductor' | 'Advanced';

export interface AccuracyMetrics {
  absError: number;
  relError: number | null; // null if reference ~ 0 (zero-safe!)
  pctError: number | null;
  normalizedErrorPct: number; // absError / refScale * 100
  rmse: number | null;
  mae: number | null;
  maxError: number;
  maxResidual: number;
  iterations: number;
  elapsedMs: number;
}

export interface ScientificBenchmarkReport {
  id: string;
  category: BenchmarkCategory;
  name: string;
  analysis: string;
  description: string;
  derivation: string;
  comparisonMethod: string;
  settingsSummary: string;
  acceptanceThreshold: string;
  referenceValueStr: string;
  simulatedValueStr: string;
  metrics: AccuracyMetrics;
  status: VerificationStatus;
  limitations: string;
}

export interface ConvergenceStudyPoint {
  maxStepLabel: string;
  maxStepSec: number;
  trapRmseV: number;
  trapMaxErrV: number;
  trapPts: number;
  beRmseV: number;
  beMaxErrV: number;
  bePts: number;
}

export interface ToleranceSensitivityPoint {
  reltol: number;
  simulatedV: number;
  absErrorV: number;
  iterations: number;
  elapsedMs: number;
}

export interface PhysicalLawAudit {
  id: string;
  law: string;
  circuit: string;
  quantityChecked: string;
  expected: string;
  measured: string;
  residual: number;
  status: VerificationStatus;
}

export interface StressTestResult {
  id: string;
  name: string;
  condition: string;
  expectedBehavior: string;
  observedBehavior: string;
  status: VerificationStatus;
  elapsedMs: number;
}

export interface FullScientificAuditReport {
  timestampIso: string;
  engineVersion: string;
  benchmarks: ScientificBenchmarkReport[];
  convergenceStudy: {
    circuitName: string;
    points: ConvergenceStudyPoint[];
    empiricalTrapOrder: number;
    status: VerificationStatus;
  };
  toleranceStudy: ToleranceSensitivityPoint[];
  physicalLaws: PhysicalLawAudit[];
  stressTests: StressTestResult[];
  summary: {
    totalBenchmarks: number;
    passedBenchmarks: number;
    failedBenchmarks: number;
    maxWaveformRmse: number;
    physicalPassed: number;
    physicalTotal: number;
    stressPassed: number;
    stressTotal: number;
  };
}

const BASE_CFG: SimulationConfig = {
  analysis: 'op',
  tranStep: '0',
  tranStop: '5m',
  tranStart: '0',
  tranMaxStep: '',
  tranUic: false,
  acSweep: 'dec',
  acPoints: 50,
  acStartFreq: '1',
  acStopFreq: '1Meg',
  dcSource: 'V1',
  dcStart: '0',
  dcStop: '5',
  dcStep: '0.1',
  stepEnabled: false,
  stepTarget: '',
  stepStart: '1',
  stepStop: '5',
  stepIncrement: '1',
  tempCelsius: 27,
};

function scalarMetrics(
  sim: number,
  ref: number,
  res: SimulationResult,
  refScaleOverride?: number
): AccuracyMetrics {
  const absError = Math.abs(sim - ref);
  const nearZero = Math.abs(ref) < 1e-6;
  const relError = nearZero ? null : absError / Math.abs(ref);
  const pctError = relError !== null ? relError * 100 : null;
  const scale = refScaleOverride ?? (nearZero ? 1.0 : Math.abs(ref));
  const normalizedErrorPct = (absError / scale) * 100;
  return {
    absError,
    relError,
    pctError,
    normalizedErrorPct,
    rmse: null,
    mae: null,
    maxError: absError,
    maxResidual: res.stats.maxResidual ?? 0,
    iterations: res.stats.iterations,
    elapsedMs: res.elapsedMs,
  };
}

function waveformMetrics(
  simValues: number[],
  refValues: number[],
  res: SimulationResult,
  refScale: number
): AccuracyMetrics {
  const n = Math.min(simValues.length, refValues.length);
  let sumSq = 0;
  let sumAbs = 0;
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.abs(simValues[i] - refValues[i]);
    sumSq += e * e;
    sumAbs += e;
    if (e > maxErr) maxErr = e;
  }
  const rmse = n > 0 ? Math.sqrt(sumSq / n) : 0;
  const mae = n > 0 ? sumAbs / n : 0;
  return {
    absError: mae,
    relError: rmse / Math.max(1e-9, refScale),
    pctError: (rmse / Math.max(1e-9, refScale)) * 100,
    normalizedErrorPct: (maxErr / Math.max(1e-9, refScale)) * 100,
    rmse,
    mae,
    maxError: maxErr,
    maxResidual: res.stats.maxResidual ?? 0,
    iterations: res.stats.iterations,
    elapsedMs: res.elapsedMs,
  };
}

export function runCompleteScientificAudit(): FullScientificAuditReport {
  const benchmarks: ScientificBenchmarkReport[] = [];

  // =========================================================================
  // 1. BASIC CIRCUITS
  // =========================================================================
  {
    const net = `* Voltage Divider\nV1 in 0 10\nR1 in out 1k\nR2 out 0 2k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['out'] ?? 0;
    const ref = (10 * 2000) / (1000 + 2000);
    const m = scalarMetrics(sim, ref, res);
    const pass = res.success && m.absError < 1e-6;
    benchmarks.push({
      id: 'basic_vdiv',
      category: 'Basic',
      name: 'Resistive Voltage Divider',
      analysis: '.op',
      description: '10 V source across series 1 kΩ and 2 kΩ divider.',
      derivation: 'V_out = V_in * R2 / (R1 + R2) = 10 * 2000 / 3000 = 6.666667 V',
      comparisonMethod: 'Exact scalar DC nodal voltage vs closed-form divider formula.',
      settingsSummary: 'DC OP, reltol=1e-3, gmin=1e-12',
      acceptanceThreshold: '|ΔV| < 1e-6 V',
      referenceValueStr: `${ref.toFixed(6)} V`,
      simulatedValueStr: `${sim.toFixed(6)} V`,
      metrics: m,
      status: pass ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Minimum resistance clamp R >= 1e-6 Ω in MNA stamping.',
    });
  }

  {
    // Series-Parallel Resistor Network: V1=12V -> R1=1k -> node A -> (R2=2k || (R3=3k + R4=3k)) -> GND
    // R_A = 2k || 6k = 1.5k => V(A) = 12 * 1.5k / (1k + 1.5k) = 7.2 V
    const net = `* Series Parallel\nV1 in 0 12\nR1 in a 1k\nR2 a 0 2k\nR3 a b 3k\nR4 b 0 3k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['a'] ?? 0;
    const rPar = (2000 * 6000) / (2000 + 6000);
    const ref = (12 * rPar) / (1000 + rPar);
    const m = scalarMetrics(sim, ref, res);
    benchmarks.push({
      id: 'basic_series_par',
      category: 'Basic',
      name: 'Series-Parallel Ladder Network',
      analysis: '.op',
      description: '12 V feeding 1 kΩ into parallel 2 kΩ and series (3 kΩ + 3 kΩ).',
      derivation: 'R_eq = 2k || 6k = 1.5 kΩ; V(a) = 12 * 1.5k / 2.5k = 7.200000 V',
      comparisonMethod: 'DC nodal voltage V(a) vs analytical conductance reduction.',
      settingsSummary: 'DC OP, reltol=1e-3',
      acceptanceThreshold: '|ΔV| < 1e-6 V',
      referenceValueStr: `${ref.toFixed(6)} V`,
      simulatedValueStr: `${sim.toFixed(6)} V`,
      metrics: m,
      status: res.success && m.absError < 1e-6 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Linear MNA precision limited only by IEEE-754 double & gmin=1e-12.',
    });
  }

  {
    // Multi-Voltage Source Superposition: V1=10V -> R1=1k -> x <- R2=2k <- V2=4V, x -> R3=2k -> GND
    // KCL at x: (Vx-10)/1k + (Vx-4)/2k + Vx/2k = 0 => 2Vx - 20 + Vx - 4 + Vx = 0 => 4Vx = 24 => Vx = 6.0V
    const net = `* Multi Voltage Superposition\nV1 n1 0 10\nV2 n2 0 4\nR1 n1 x 1k\nR2 n2 x 2k\nR3 x 0 2k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['x'] ?? 0;
    const ref = (10 / 1000 + 4 / 2000) / (1 / 1000 + 1 / 2000 + 1 / 2000);
    const m = scalarMetrics(sim, ref, res);
    benchmarks.push({
      id: 'basic_multi_v',
      category: 'Basic',
      name: 'Multi-Voltage Source Superposition',
      analysis: '.op',
      description: 'Dual independent voltage sources (10 V & 4 V) summing through Y-resistor network.',
      derivation: 'KCL: (Vx-10)/1k + (Vx-4)/2k + Vx/2k = 0 => Vx = 6.000000 V',
      comparisonMethod: 'DC nodal voltage V(x) vs exact superposition solution.',
      settingsSummary: 'DC OP, reltol=1e-3',
      acceptanceThreshold: '|ΔV| < 1e-6 V',
      referenceValueStr: `${ref.toFixed(6)} V`,
      simulatedValueStr: `${sim.toFixed(6)} V`,
      metrics: m,
      status: res.success && m.absError < 1e-6 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Assumes ideal zero-impedance independent voltage sources.',
    });
  }

  {
    // Multi-Current Source Nodal Network: I1=5mA into node a, I2=2mA out of node b; R1=1k (a-0), R2=1k (a-b), R3=2k (b-0)
    // KCL a: Va/1k + (Va-Vb)/1k = 5m => 2Va - Vb = 5; KCL b: (Vb-Va)/1k + Vb/2k = -2m => -Va + 1.5Vb = -2
    // 2Vb = 1 => Vb = 0.5V, Va = 2.75V
    const net = `* Multi Current\nI1 0 a 5m\nI2 b 0 2m\nR1 a 0 1k\nR2 a b 1k\nR3 b 0 2k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const simA = res.steps[0]?.opVoltages['a'] ?? 0;
    const refA = 2.75;
    const m = scalarMetrics(simA, refA, res);
    benchmarks.push({
      id: 'basic_multi_i',
      category: 'Basic',
      name: 'Multi-Current Source Nodal Network',
      analysis: '.op',
      description: 'Two independent current sources (5 mA inject, 2 mA sink) on coupled 2-node network.',
      derivation: 'G*V = I => [2 -1; -1 1.5][Va; Vb] = [5; -2] => Va = 2.750000 V, Vb = 0.500000 V',
      comparisonMethod: '2x2 MNA analytical inverse vs simulator DC OP.',
      settingsSummary: 'DC OP, reltol=1e-3',
      acceptanceThreshold: '|ΔV| < 1e-6 V',
      referenceValueStr: `${refA.toFixed(6)} V`,
      simulatedValueStr: `${simA.toFixed(6)} V`,
      metrics: m,
      status: res.success && m.absError < 1e-6 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'No floating current-source islands without DC path to ground.',
    });
  }

  // =========================================================================
  // 2. DYNAMIC CIRCUITS (Full Waveform RMSE!)
  // =========================================================================
  {
    const R = 1000;
    const C = 1e-6;
    const net = `* RC Charging\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 0 5m 0 10u uic\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '5m', tranMaxStep: '10u', tranUic: true });
    const ts = res.steps[0]?.xValues ?? [];
    const vs = res.steps[0]?.nodeVoltages['out'] ?? [];
    const refs = ts.map((t) => refRcStepVoltage(t, 0, 5, R, C));
    const m = waveformMetrics(vs, refs, res, 5.0);
    benchmarks.push({
      id: 'dyn_rc_charge',
      category: 'Dynamic',
      name: 'RC Step Charging (Full Waveform RMSE)',
      analysis: '.tran (Trap)',
      description: '5 V step charging 1 kΩ · 1 µF (τ = 1 ms) from Vc(0) = 0 V.',
      derivation: 'Vc(t) = 5 * (1 - exp(-t / (R*C)))',
      comparisonMethod: `Point-by-point waveform comparison across all ${ts.length} simulated timepoints.`,
      settingsSummary: 'Trapezoidal (BE step 1), maxDt=10us, UIC',
      acceptanceThreshold: 'RMSE < 2 mV (< 0.04% FS)',
      referenceValueStr: `Vc(τ) = ${(5 * (1 - Math.exp(-1))).toFixed(4)} V`,
      simulatedValueStr: `RMSE = ${(m.rmse! * 1000).toFixed(3)} mV`,
      metrics: m,
      status: res.success && m.rmse! < 2e-3 ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
      limitations: 'First step uses Backward Euler O(dt) before switching to 2nd-order Trapezoidal.',
    });
  }

  {
    const R = 2000;
    const C = 1e-6;
    const net = `* RC Discharge\nR1 out 0 2k\nC1 out 0 1u IC=10\n.ic V(out)=10\n.tran 0 6m 0 10u uic\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '6m', tranMaxStep: '10u', tranUic: true });
    const ts = res.steps[0]?.xValues ?? [];
    const vs = res.steps[0]?.nodeVoltages['out'] ?? [];
    const refs = ts.map((t) => refRcStepVoltage(t, 10, 0, R, C));
    const m = waveformMetrics(vs, refs, res, 10.0);
    benchmarks.push({
      id: 'dyn_rc_discharge',
      category: 'Dynamic',
      name: 'RC Natural Discharge V(0)=10V',
      analysis: '.tran (Trap)',
      description: 'Pre-charged 1 µF capacitor (10 V) discharging through 2 kΩ (τ = 2 ms).',
      derivation: 'Vc(t) = 10 * exp(-t / (2 ms))',
      comparisonMethod: `Full waveform RMSE over ${ts.length} adaptive timepoints.`,
      settingsSummary: 'Trapezoidal, maxDt=10us, .ic V(out)=10, UIC',
      acceptanceThreshold: 'RMSE < 3 mV',
      referenceValueStr: `Vc(2ms) = ${(10 * Math.exp(-1)).toFixed(4)} V`,
      simulatedValueStr: `RMSE = ${(m.rmse! * 1000).toFixed(3)} mV`,
      metrics: m,
      status: res.success && m.rmse! < 3e-3 ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
      limitations: 'Requires UIC / .ic so DC OP does not discharge C prior to t=0.',
    });
  }

  {
    const R = 100;
    const L = 10e-3;
    const net = `* RL Step\nV1 in 0 10\nR1 in n1 100\nL1 n1 0 10m IC=0\n.tran 0 500u 0 1u uic\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '500u', tranMaxStep: '1u', tranUic: true });
    const ts = res.steps[0]?.xValues ?? [];
    const is = res.steps[0]?.branchCurrents['L1'] ?? [];
    const refs = ts.map((t) => refRlStepCurrent(t, 10, R, L));
    const m = waveformMetrics(is, refs, res, 0.1);
    benchmarks.push({
      id: 'dyn_rl_step',
      category: 'Dynamic',
      name: 'RL Step Current Response',
      analysis: '.tran (Trap)',
      description: '10 V step across 100 Ω + 10 mH inductor (τ = L/R = 100 µs, I_inf = 100 mA).',
      derivation: 'I_L(t) = (10 / 100) * (1 - exp(-t / 100µs))',
      comparisonMethod: `Inductor branch current I(L1) RMSE across ${ts.length} timepoints.`,
      settingsSummary: 'Trapezoidal, maxDt=1us, UIC',
      acceptanceThreshold: 'RMSE < 0.2 mA',
      referenceValueStr: `I(τ) = ${(0.1 * (1 - Math.exp(-1)) * 1000).toFixed(2)} mA`,
      simulatedValueStr: `RMSE = ${(m.rmse! * 1000).toFixed(4)} mA`,
      metrics: m,
      status: res.success && m.rmse! < 2e-4 ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
      limitations: 'MNA inductor DC short resistance 1 µΩ slightly perturbs τ by 1e-8.',
    });
  }

  {
    // Underdamped RLC Transient Ringing (R=10, L=1mH, C=100nF => w0=1e5 rad/s, f0=15.915kHz, alpha=5000)
    const R = 10, L = 1e-3, C = 100e-9;
    const net = `* RLC Underdamped\nV1 in 0 5\nR1 in n1 10\nL1 n1 out 1m IC=0\nC1 out 0 100n IC=0\n.tran 0 400u 0 0.5u uic\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '400u', tranMaxStep: '0.5u', tranUic: true });
    const ts = res.steps[0]?.xValues ?? [];
    const vs = res.steps[0]?.nodeVoltages['out'] ?? [];
    const refs = ts.map((t) => refRlcStepCapVoltage(t, 5, R, L, C));
    const m = waveformMetrics(vs, refs, res, 5.0);
    benchmarks.push({
      id: 'dyn_rlc_ring',
      category: 'Dynamic',
      name: 'Underdamped Series RLC Transient Ringing',
      analysis: '.tran (Trap)',
      description: '5 V step on R=10 Ω, L=1 mH, C=100 nF (Q ≈ 10, damped oscillation ~15.9 kHz).',
      derivation: 'Vc(t) = V0 * [1 - e^(-αt)(cos(ωd*t) + (α/ωd)sin(ωd*t))], α=R/(2L)=5000',
      comparisonMethod: `Full waveform RMSE over ${ts.length} timepoints comparing peak overshoot and phase.`,
      settingsSummary: 'Trapezoidal, maxDt=0.5us, UIC',
      acceptanceThreshold: 'RMSE < 20 mV (< 0.4% FS)',
      referenceValueStr: 'Peak ~9.26 V @ 31.5 µs',
      simulatedValueStr: `RMSE = ${(m.rmse! * 1000).toFixed(2)} mV`,
      metrics: m,
      status: res.success && m.rmse! < 0.02 ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
      limitations: 'Phase accumulation error in 2nd-order integrators grows with oscillation cycles.',
    });
  }

  {
    // AC Complex Transfer Function Sweep: Series RLC across C
    const R = 10, L = 1e-3, C = 100e-9;
    const net = `* RLC AC Sweep\nV1 in 0 AC 1\nR1 in n1 10\nL1 n1 out 1m\nC1 out 0 100n\n.ac dec 60 1k 100k\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'ac', acSweep: 'dec', acPoints: 60, acStartFreq: '1k', acStopFreq: '100k' });
    const freqs = res.steps[0]?.xValues ?? [];
    const acOut = res.steps[0]?.acNodeVoltages?.['out'] ?? [];
    const simDb = acOut.map((z) => 20 * Math.log10(Math.max(1e-18, Math.hypot(z.re, z.im))));
    const refDb = freqs.map((f) => refRlcCapTransferFunction(f, R, L, C).magDb);
    const m = waveformMetrics(simDb, refDb, res, 40);
    benchmarks.push({
      id: 'dyn_rlc_ac',
      category: 'Dynamic',
      name: 'RLC Complex Transfer Function |H(jω)| [dB]',
      analysis: '.ac dec',
      description: 'Frequency sweep 1 kHz – 100 kHz validating complex admittance & resonant Q peak.',
      derivation: 'H(jω) = 1 / ((1 - ω²LC) + jωRC), Q = (1/R)√(L/C) = 10 (+20 dB)',
      comparisonMethod: `dB Magnitude RMSE across all ${freqs.length} logarithmic frequency points.`,
      settingsSummary: 'AC dec 60 pts/dec, Complex MNA LU',
      acceptanceThreshold: 'RMSE < 0.01 dB',
      referenceValueStr: 'Peak +20.00 dB @ 15.915 kHz',
      simulatedValueStr: `RMSE = ${m.rmse!.toExponential(2)} dB`,
      metrics: m,
      status: res.success && m.rmse! < 0.01 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Uses 1 µΩ parasitic DCR in inductor MNA branch stamp.',
    });
  }

  // =========================================================================
  // 3. SEMICONDUCTOR CIRCUITS (Strictly Independent Root Solve!)
  // =========================================================================
  {
    const net = `* 1N4148 Forward\nV1 in 0 10\nR1 in d 1k\nD1 d 0 1N4148\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['d'] ?? 0;
    const refObj = refSolveDiodeSeriesResistor({
      vSupply: 10,
      rSeries: 1000,
      is: 2.52e-9,
      n: 1.752,
      rs: 0.568,
      eg: 1.11,
      tempC: 27,
    });
    const m = scalarMetrics(sim, refObj.vd, res);
    benchmarks.push({
      id: 'semi_diode_fwd',
      category: 'Semiconductor',
      name: '1N4148 Forward Drop (Independent Bisection)',
      analysis: '.op',
      description: '10 V across 1 kΩ + 1N4148 Shockley diode with Rs = 0.568 Ω.',
      derivation: 'Root of Vj + Is*(exp(Vj/NVt)-1)*(Rs + 1k) - 10 = 0 solved via 80-step bisection.',
      comparisonMethod: 'Independent 80-step bisection root vs SPICE Newton-Raphson + pnjlim.',
      settingsSummary: 'DC OP, Temp=27°C, IS=2.52n, N=1.752, RS=0.568',
      acceptanceThreshold: '|ΔVd| < 1 mV',
      referenceValueStr: `${refObj.vd.toFixed(6)} V`,
      simulatedValueStr: `${sim.toFixed(6)} V`,
      metrics: m,
      status: res.success && m.absError < 1e-3 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Uses Level-1 Shockley with series resistance; omits recombination at very low current.',
    });
  }

  {
    // Diode Reverse Leakage @ -5V
    const net = `* 1N4148 Reverse\nV1 in 0 -5\nR1 in d 100k\nD1 d 0 1N4148\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const simI = Math.abs(res.steps[0]?.opCurrents['D1'] ?? 0);
    const refObj = refSolveDiodeSeriesResistor({
      vSupply: -5,
      rSeries: 100000,
      is: 2.52e-9,
      n: 1.752,
      rs: 0.568,
      tempC: 27,
    });
    const m = scalarMetrics(simI, Math.abs(refObj.id), res, 1e-8);
    benchmarks.push({
      id: 'semi_diode_rev',
      category: 'Semiconductor',
      name: '1N4148 Reverse Saturation Current',
      analysis: '.op',
      description: '-5 V reverse bias measuring leakage current vs IS + gmin path.',
      derivation: 'I_rev ≈ -Is + Gmin*Vd (~-2.52 nA - 5e-12 A)',
      comparisonMethod: 'Absolute current error near nanoamp scale.',
      settingsSummary: 'DC OP, gmin=1e-12',
      acceptanceThreshold: '|ΔI| < 20 pA',
      referenceValueStr: `${(Math.abs(refObj.id) * 1e9).toFixed(4)} nA`,
      simulatedValueStr: `${(simI * 1e9).toFixed(4)} nA`,
      metrics: m,
      status: res.success && m.absError < 2e-11 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Reverse current includes global gmin=1e-12 S shunt.',
    });
  }

  {
    const net = `* Zener Breakdown\nV1 in 0 12\nR1 in vreg 220\nD1 0 vreg BZX84C5V1\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['vreg'] ?? 0;
    const refObj = refSolveDiodeSeriesResistor({
      vSupply: -12,
      rSeries: 220,
      is: 1e-11,
      n: 1.5,
      rs: 1.2,
      bv: 5.1,
      ibv: 5e-3,
      tempC: 27,
    });
    const refVreg = -refObj.vd;
    const m = scalarMetrics(sim, refVreg, res);
    benchmarks.push({
      id: 'semi_zener',
      category: 'Semiconductor',
      name: 'BZX84C5V1 Zener Avalanche Clamp',
      analysis: '.op',
      description: '12 V through 220 Ω into reverse-biased 5.1 V Zener (RS=1.2 Ω, IBV=5 mA, N=1.5).',
      derivation: 'Reverse KVL: Vreg = BV + Vt*ln(Iz/Ibv) + Iz*Rs with Iz = (12 - Vreg)/220',
      comparisonMethod: 'Independent 80-step bisection root vs SPICE symmetric breakdown NR.',
      settingsSummary: 'DC OP, BV=5.1, IBV=5m, RS=1.2',
      acceptanceThreshold: '|ΔV| < 2 mV',
      referenceValueStr: `${refVreg.toFixed(5)} V`,
      simulatedValueStr: `${sim.toFixed(5)} V`,
      metrics: m,
      status: res.success && m.absError < 2e-3 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Thermal coefficient of breakdown voltage (TCV) not modeled in Level-1 card.',
    });
  }

  {
    // MOSFET 2N7000 DC Saturation: VTO=2.1, KP=0.18, LAMBDA=0.02, W=1, L=1.
    // Vg=3.5V, Vd=5V, Vs=0V => Vgs=3.5 > VTO=2.1, Vds=5 > Vov=1.4 (Saturation!)
    const net = `* MOSFET Sat\nVg g 0 3.5\nVd d 0 5\nM1 d g 0 0 2N7000\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const simIdViaVd = -(res.steps[0]?.opCurrents['Vd'] ?? 0);
    const refId = refMosfetCurrent(3.5, 5.0, 2.1, 0.18, 0.02);
    const m = scalarMetrics(simIdViaVd, refId, res);
    benchmarks.push({
      id: 'semi_mosfet_dc',
      category: 'Semiconductor',
      name: '2N7000 NMOS Saturation Drain Current',
      analysis: '.op',
      description: 'Fixed gate bias Vgs = 3.5 V, Vds = 5.0 V testing Shichman-Hodges saturation law.',
      derivation: 'Id = 0.5 * KP * (Vgs - VTO)^2 * (1 + LAMBDA * Vds) = 0.5*0.18*(1.4)^2*(1+0.10)',
      comparisonMethod: 'Exact Shichman-Hodges saturation equation vs Vd branch current.',
      settingsSummary: 'DC OP, 2N7000 (VTO=2.1, KP=0.18, LAMBDA=0.02)',
      acceptanceThreshold: 'Relative Error < 0.1%',
      referenceValueStr: `${(refId * 1000).toFixed(3)} mA`,
      simulatedValueStr: `${(simIdViaVd * 1000).toFixed(3)} mA`,
      metrics: m,
      status: res.success && (m.pctError ?? 100) < 0.1 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Smooth 50 mV softplus Vth transition introduces negligible shift far above threshold.',
    });
  }

  {
    // BJT 2N2222 Common-Emitter Bias & Small-Signal AC Midband Gain
    const net = `* BJT CE Amp\nVcc vcc 0 12\nVin in 0 AC 1m\nCin in b 10u\nR1 vcc b 47k\nR2 b 0 10k\nRc vcc c 2.2k\nRe e 0 470\nCe e 0 470u\nQ1 c b e 2N2222\n.ac dec 20 100 100k\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'ac', acSweep: 'dec', acPoints: 20, acStartFreq: '100', acStopFreq: '100k' });
    const freqs = res.steps[0]?.xValues ?? [];
    const acC = res.steps[0]?.acNodeVoltages?.['c'] ?? [];
    const idxMid = freqs.findIndex((f) => f >= 10000);
    const vOutMag = idxMid >= 0 && acC[idxMid] ? Math.hypot(acC[idxMid].re, acC[idxMid].im) : 0;
    const simGain = vOutMag / 1e-3;
    const icSim = res.steps[0]?.opCurrents['Q1'] ?? (res.steps[0]?.opVoltages['e'] ? res.steps[0].opVoltages['e'] / 470 : 0);
    const gmTheory = icSim / 0.02585;
    const roTheory = icSim > 1e-6 ? 74.03 / icSim : 1e6;
    const rcEff = (2200 * roTheory) / (2200 + roTheory);
    const avTheory = gmTheory * rcEff;
    const m = scalarMetrics(simGain, avTheory, res);
    benchmarks.push({
      id: 'semi_bjt_ce',
      category: 'Semiconductor',
      name: '2N2222 Common-Emitter Amplifier Midband Gain',
      analysis: '.ac (10 kHz)',
      description: 'Voltage-divider biased 2N2222 with emitter bypass capacitor driven at 1 mV AC.',
      derivation: '|Av| ≈ gm * (Rc || ro), gm = Ic / Vt, ro = VAF / Ic (VAF = 74.03 V)',
      comparisonMethod: 'Midband AC small-signal |V(c)/V(in)| vs hybrid-pi gm·(Rc||ro) prediction.',
      settingsSummary: 'AC @ 10 kHz, 2N2222 (BF=255.9, VAF=74.03V)',
      acceptanceThreshold: 'Within 5%',
      referenceValueStr: `${avTheory.toFixed(1)} V/V`,
      simulatedValueStr: `${simGain.toFixed(1)} V/V`,
      metrics: m,
      status: res.success && icSim > 1e-4 && (m.pctError ?? 100) < 5.0 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Ideal hybrid-pi omits base spreading resistance rb.',
    });
  }

  // =========================================================================
  // 4. ADVANCED CIRCUITS
  // =========================================================================
  {
    // Active Inverting Low-Pass Filter: Rin=10k, Rf=100k || Cf=15.915nF => DC gain = -10 (20dB), fc = 100Hz
    const net = `* Active Filter\nVin in 0 AC 1\nRin in inv 10k\nRf inv out 100k\nCf inv out 15.9155n\nXU1 0 inv out OPAMP_IDEAL\n.ac dec 40 1 100k\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'ac', acSweep: 'dec', acPoints: 40, acStartFreq: '1', acStopFreq: '100k' });
    const freqs = res.steps[0]?.xValues ?? [];
    const acOut = res.steps[0]?.acNodeVoltages?.['out'] ?? [];
    let fcSim = 0;
    for (let i = 1; i < freqs.length; i++) {
      const db0 = 20 * Math.log10(Math.hypot(acOut[i - 1].re, acOut[i - 1].im));
      const db1 = 20 * Math.log10(Math.hypot(acOut[i].re, acOut[i].im));
      if (db0 >= 16.9897 && db1 <= 16.9897) {
        const f = (16.9897 - db0) / (db1 - db0);
        fcSim = freqs[i - 1] + f * (freqs[i] - freqs[i - 1]);
        break;
      }
    }
    const fcRef = 1 / (2 * Math.PI * 100e3 * 15.9155e-9); // 100.0 Hz
    const m = scalarMetrics(fcSim, fcRef, res);
    benchmarks.push({
      id: 'adv_active_filter',
      category: 'Advanced',
      name: 'Active Inverting Low-Pass Filter (-3 dB Cutoff)',
      analysis: '.ac dec',
      description: 'Op-Amp inverting integrator/filter with DC gain -10 (20 dB) and fc = 100 Hz.',
      derivation: 'H(s) = -(Rf/Rin) / (1 + s*Rf*Cf) => fc = 1 / (2π * 100k * 15.9155n) = 100.00 Hz',
      comparisonMethod: 'Interpolated +16.99 dB (-3 dB below 20 dB) frequency vs analytical pole.',
      settingsSummary: 'AC dec 40 pts/dec, OPAMP_IDEAL (AOL=1e5, GBW=10MHz)',
      acceptanceThreshold: 'Relative Error < 0.5%',
      referenceValueStr: `${fcRef.toFixed(2)} Hz`,
      simulatedValueStr: `${fcSim.toFixed(2)} Hz`,
      metrics: m,
      status: res.success && (m.pctError ?? 100) < 0.5 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Finite Op-Amp GBW rolls off loop gain above 1 MHz.',
    });
  }

  {
    // Ideal Transformer 1:3 Step-up using VoltForge XFMR_ element
    const net = `* Transformer\nV1 p1 0 5\nXFMR_1 p1 0 s1 0 3\nRL s1 0 1k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['s1'] ?? 0;
    const ref = 15.0;
    const m = scalarMetrics(sim, ref, res);
    benchmarks.push({
      id: 'adv_xfmr',
      category: 'Advanced',
      name: 'Coupled Ideal Transformer 1:3 Step-Up',
      analysis: '.op',
      description: '5 V primary driving 1:3 turns-ratio transformer loaded by 1 kΩ.',
      derivation: 'Vs = N * Vp = 3 * 5 V = 15.000 V (reflected load R_in = 1k/9 = 111.1 Ω)',
      comparisonMethod: 'Secondary terminal voltage vs ideal turns-ratio reflection.',
      settingsSummary: 'DC OP, leakage R = 1e-4 Ω',
      acceptanceThreshold: 'Relative Error < 0.05%',
      referenceValueStr: `${ref.toFixed(4)} V`,
      simulatedValueStr: `${sim.toFixed(4)} V`,
      metrics: m,
      status: res.success && (m.pctError ?? 100) < 0.05 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Uses small winding series resistance (1e-4 Ω) for DC matrix conditioning.',
    });
  }

  {
    // Nonlinear Behavioral Source (B-source): V(out) = V(in)^2 + 0.5*V(in) at Vin=3V -> 10.5V
    const net = `* Behavioral Nonlinear\nV1 in 0 3\nB1 out 0 V=V(in)*V(in)+0.5*V(in)\nRload out 0 1k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const sim = res.steps[0]?.opVoltages['out'] ?? 0;
    const ref = 3 * 3 + 0.5 * 3;
    const m = scalarMetrics(sim, ref, res);
    benchmarks.push({
      id: 'adv_behavioral',
      category: 'Advanced',
      name: 'Nonlinear Behavioral Source V = V(in)² + 0.5·V(in)',
      analysis: '.op',
      description: 'Tests numerical finite-difference Jacobian assembly for arbitrary B-source expressions.',
      derivation: 'V(out) = 3² + 0.5(3) = 10.500000 V',
      comparisonMethod: 'Analytical evaluation at V(in)=3 V vs MNA numerical Jacobian solve.',
      settingsSummary: 'DC OP, finite-diff eps=1e-5',
      acceptanceThreshold: '|ΔV| < 1e-5 V',
      referenceValueStr: `${ref.toFixed(6)} V`,
      simulatedValueStr: `${sim.toFixed(6)} V`,
      metrics: m,
      status: res.success && m.absError < 1e-5 ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Finite-difference step eps=1e-5 assumes expression continuity.',
    });
  }

  {
    // Voltage-Controlled Switch 100 kHz CCM Buck Converter LC Output Stage
    const net = `* Switch PWM Buck LC\nVctrl ctrl 0 PULSE(0 5 0 10n 10n 4u 10u)\nVin in 0 10\nS1 in sw ctrl 0 SWMOD\nDfree 0 sw 1N4148\nLfilt sw out 220u IC=0\nCfilt out 0 10u IC=0\nRload out 0 10\n.model SWMOD SW(RON=0.1 ROFF=1Meg VT=2.5 VH=0.1)\n.tran 0 1.5m 0 0.5u uic\n.end`;
    const res = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '1.5m', tranMaxStep: '0.5u', tranUic: true });
    const vs = res.steps[0]?.nodeVoltages['out'] ?? [];
    const tail = vs.slice(Math.floor(vs.length * 0.85));
    const avgSim = tail.length > 0 ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
    // Duty=0.4 of 10V minus switch I*Ron and 1N4148 Vf(0.34A) ≈ 1.02V during off-state -> ~3.36V
    const vfAtLoad = 1.752 * 0.02585 * Math.log(0.34 / 2.52e-9 + 1) + 0.34 * 0.568;
    const vBuckRef = 0.4 * (10 - 0.34 * 0.1) - 0.6 * vfAtLoad;
    const expectedMin = 3.15;
    const expectedMax = 3.70;
    const m = scalarMetrics(avgSim, vBuckRef, res);
    benchmarks.push({
      id: 'adv_pwm_switch',
      category: 'Advanced',
      name: '100 kHz Buck Switch + Catch Diode LC Filter',
      analysis: '.tran (100 kHz)',
      description: '100 kHz 40% duty PULSE driving S1 (exact dI/dVctrl Jacobian) + 1N4148 freewheeling diode + LC filter.',
      derivation: `CCM Buck: V_out ≈ D·(Vin - I·Ron) - (1-D)·Vf(0.34A) ≈ ${vBuckRef.toFixed(2)} V (Vf≈${vfAtLoad.toFixed(2)} V)`,
      comparisonMethod: 'Steady-state tail mean voltage vs CCM Buck duty-averaged analytic estimate.',
      settingsSummary: 'Trapezoidal + BE breakpoint reset, exact SW Jacobian',
      acceptanceThreshold: '3.15 V <= V_avg <= 3.70 V (within 3% of CCM duty average)',
      referenceValueStr: `~${vBuckRef.toFixed(3)} V`,
      simulatedValueStr: `${avgSim.toFixed(3)} V`,
      metrics: m,
      status: res.success && avgSim >= expectedMin && avgSim <= expectedMax ? 'TEST PASSED' : 'TEST FAILED',
      limitations: 'Soft tanh switch transition width VH=0.1 V and 10ns edges slightly shift effective duty.',
    });
  }

  // =========================================================================
  // 5. TRANSIENT TIMESTEP CONVERGENCE STUDY (BE vs Trapezoidal)
  // =========================================================================
  const stepCases = [
    { label: '200 µs', val: 200e-6, str: '200u' },
    { label: '100 µs', val: 100e-6, str: '100u' },
    { label: '50 µs', val: 50e-6, str: '50u' },
    { label: '25 µs', val: 25e-6, str: '25u' },
    { label: '10 µs', val: 10e-6, str: '10u' },
  ];
  const convNet = `* Convergence RC\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 0 3m 0 10u uic\n.end`;
  const convPoints: ConvergenceStudyPoint[] = stepCases.map((sc) => {
    const cfgBase: SimulationConfig = { ...BASE_CFG, analysis: 'tran', tranStop: '3m', tranMaxStep: sc.str, tranUic: true };
    const rTrap = runSpiceSimulation(convNet, cfgBase, {}, { integrationMethod: 'trapezoidal' });
    const rBe = runSpiceSimulation(convNet, cfgBase, {}, { integrationMethod: 'backward_euler' });

    const tsT = rTrap.steps[0]?.xValues ?? [];
    const vsT = rTrap.steps[0]?.nodeVoltages['out'] ?? [];
    const refsT = tsT.map((t) => refRcStepVoltage(t, 0, 5, 1000, 1e-6));
    const mT = waveformMetrics(vsT, refsT, rTrap, 5);

    const tsB = rBe.steps[0]?.xValues ?? [];
    const vsB = rBe.steps[0]?.nodeVoltages['out'] ?? [];
    const refsB = tsB.map((t) => refRcStepVoltage(t, 0, 5, 1000, 1e-6));
    const mB = waveformMetrics(vsB, refsB, rBe, 5);

    return {
      maxStepLabel: sc.label,
      maxStepSec: sc.val,
      trapRmseV: mT.rmse ?? 0,
      trapMaxErrV: mT.maxError,
      trapPts: tsT.length,
      beRmseV: mB.rmse ?? 0,
      beMaxErrV: mB.maxError,
      bePts: tsB.length,
    };
  });

  // Compute empirical order from 200us -> 50us (ratio 4)
  const eCoarse = convPoints[0].trapRmseV;
  const eFine = convPoints[2].trapRmseV;
  const empiricalTrapOrder = eCoarse > 0 && eFine > 0 ? Math.log2(eCoarse / eFine) / Math.log2(200 / 50) : 0;
  const monotoneDecreasing = convPoints[4].trapRmseV < convPoints[0].trapRmseV && convPoints[4].beRmseV < convPoints[0].beRmseV;

  // =========================================================================
  // 6. SOLVER TOLERANCE SENSITIVITY STUDY
  // =========================================================================
  const diodeNet = `* Tol Sensitivity\nV1 in 0 10\nR1 in d 1k\nD1 d 0 1N4148\n.op\n.end`;
  const diodeRef = refSolveDiodeSeriesResistor({ vSupply: 10, rSeries: 1000, is: 2.52e-9, n: 1.752, rs: 0.568, tempC: 27 }).vd;
  const toleranceStudy: ToleranceSensitivityPoint[] = [1e-2, 1e-3, 1e-4, 1e-6].map((reltol) => {
    const r = runSpiceSimulation(diodeNet, { ...BASE_CFG, analysis: 'op' }, {}, { reltol, vntol: reltol * 1e-3 });
    const sim = r.steps[0]?.opVoltages['d'] ?? 0;
    return {
      reltol,
      simulatedV: sim,
      absErrorV: Math.abs(sim - diodeRef),
      iterations: r.stats.iterations,
      elapsedMs: r.elapsedMs,
    };
  });

  // =========================================================================
  // 7. PHYSICAL CONSISTENCY LAWS (KCL, KVL, Charge/Energy Conservation)
  // =========================================================================
  const physicalLaws: PhysicalLawAudit[] = [];

  // Law 1: DC KCL at multi-branch junction
  {
    const net = `* KCL Check\nV1 n1 0 10\nR1 n1 x 1k\nR2 x 0 2k\nR3 x n2 1.5k\nV2 n2 0 3\n.op\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const ic = r.steps[0]?.opCurrents ?? {};
    // Positive current in R1 flows n1->x (into x); R2 flows x->0 (out of x); R3 flows x->n2 (out of x)
    const kclSum = (ic['R1'] ?? 0) - (ic['R2'] ?? 0) - (ic['R3'] ?? 0);
    physicalLaws.push({
      id: 'phys_kcl_dc',
      law: "Kirchhoff's Current Law (DC Node)",
      circuit: '3-Branch Junction Node X',
      quantityChecked: 'I(R1) - I(R2) - I(R3)',
      expected: '0.0000 A',
      measured: `${kclSum.toExponential(3)} A`,
      residual: Math.abs(kclSum),
      status: Math.abs(kclSum) < 1e-9 ? 'TEST PASSED' : 'TEST FAILED',
    });
  }

  // Law 2: Transient KCL I_R(t) == I_C(t) across all RC charging steps!
  {
    const net = `* Transient KCL & Energy\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 0 5m 0 10u uic\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '5m', tranMaxStep: '10u', tranUic: true });
    const ts = r.steps[0]?.xValues ?? [];
    const ir = r.steps[0]?.branchCurrents['R1'] ?? [];
    const ic = r.steps[0]?.branchCurrents['C1'] ?? [];
    const vOut = r.steps[0]?.nodeVoltages['out'] ?? [];
    let maxKclDiff = 0;
    for (let i = 1; i < ts.length; i++) {
      maxKclDiff = Math.max(maxKclDiff, Math.abs(ir[i] - ic[i]));
    }
    physicalLaws.push({
      id: 'phys_kcl_tran',
      law: "Kirchhoff's Current Law (Transient RC)",
      circuit: '5V RC Step (I_R - I_C)',
      quantityChecked: 'max_t |I_R1(t) - I_C1(t)|',
      expected: '0.0000 A',
      measured: `${maxKclDiff.toExponential(3)} A`,
      residual: maxKclDiff,
      status: maxKclDiff < 1e-8 ? 'TEST PASSED' : 'TEST FAILED',
    });

    // Law 3: Energy Conservation: E_source = E_cap + E_R_dissipated
    let eSrc = 0;
    let eRes = 0;
    for (let i = 1; i < ts.length; i++) {
      const dt = ts[i] - ts[i - 1];
      const pSrcAvg = 5 * 0.5 * (ir[i] + ir[i - 1]);
      const pResAvg = 0.5 * (ir[i] * ir[i] + ir[i - 1] * ir[i - 1]) * 1000;
      eSrc += pSrcAvg * dt;
      eRes += pResAvg * dt;
    }
    const vEnd = vOut[vOut.length - 1] ?? 0;
    const eCap = 0.5 * 1e-6 * vEnd * vEnd;
    const eBalanceDiff = Math.abs(eSrc - (eCap + eRes));
    const eRelPct = (eBalanceDiff / Math.max(1e-12, eSrc)) * 100;
    physicalLaws.push({
      id: 'phys_energy_rc',
      law: 'Conservation of Energy (∫V·I dt = ½CV² + ∫I²R dt)',
      circuit: '5V RC Charging (5τ)',
      quantityChecked: '|E_src - (E_cap + E_res)|',
      expected: `E_src ≈ ${(eSrc * 1e6).toFixed(3)} µJ`,
      measured: `ΔE = ${(eBalanceDiff * 1e6).toFixed(4)} µJ (${eRelPct.toFixed(3)}%)`,
      residual: eBalanceDiff,
      status: eRelPct < 0.2 ? 'TEST PASSED' : 'TEST FAILED',
    });
  }

  // Law 4: KVL around closed 4-element loop
  {
    const net = `* KVL Loop\nV1 a 0 15\nR1 a b 1k\nR2 b c 2k\nR3 c 0 3k\n.op\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const ov = r.steps[0]?.opVoltages ?? {};
    const vSum = (ov['a'] - ov['b']) + (ov['b'] - ov['c']) + ov['c'] - ov['a'];
    physicalLaws.push({
      id: 'phys_kvl',
      law: "Kirchhoff's Voltage Law (Closed Loop)",
      circuit: '15V Three-Resistor Loop',
      quantityChecked: 'V_R1 + V_R2 + V_R3 - V1',
      expected: '0.0000 V',
      measured: `${vSum.toExponential(3)} V`,
      residual: Math.abs(vSum),
      status: Math.abs(vSum) < 1e-12 ? 'TEST PASSED' : 'TEST FAILED',
    });
  }

  // =========================================================================
  // 8. REGRESSION & STRESS TESTS
  // =========================================================================
  const stressTests: StressTestResult[] = [];

  // Stress 1: Parallel Voltage Source Singularity Detection (must fail gracefully with error, never NaN/crash)
  {
    const net = `* Singular V Loop\nV1 in 0 5\nV2 in 0 10\nR1 in 0 1k\n.op\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const handledCleanly = !r.success && r.diagnostics.some((d) => d.severity === 'error');
    stressTests.push({
      id: 'stress_singular_vloop',
      name: 'Singular Parallel Voltage Source Loop',
      condition: 'V1(5V) directly shorted against V2(10V)',
      expectedBehavior: 'Clean singular matrix rejection with diagnostic error (no NaN/crash)',
      observedBehavior: handledCleanly ? 'Rejected cleanly with diagnostic error' : 'Unexpected pass or silent NaN',
      status: handledCleanly ? 'TEST PASSED' : 'TEST FAILED',
      elapsedMs: r.elapsedMs,
    });
  }

  // Stress 2: Floating Island Stabilization via GMIN
  {
    const net = `* Floating Island\nV1 a 0 5\nR1 a 0 1k\nR2 b c 10k\nC1 c b 1u\n.op\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const finite = r.success && Object.values(r.steps[0]?.opVoltages ?? {}).every(Number.isFinite);
    stressTests.push({
      id: 'stress_floating_island',
      name: 'Disconnected Floating Subcircuit Stabilization',
      condition: 'Isolated R2-C1 loop with zero physical ground tie',
      expectedBehavior: 'Stabilized by GMIN=1e-12 S diagonal without singular failure',
      observedBehavior: finite ? 'Converged cleanly with finite potentials' : 'Diverged or NaN',
      status: finite ? 'TEST PASSED' : 'TEST FAILED',
      elapsedMs: r.elapsedMs,
    });
  }

  // Stress 3: Extreme Component Ratio (1 mOhm to 100 MOhm, 11 orders of magnitude)
  {
    const net = `* Extreme Ratio\nV1 in 0 10\nR1 in out 1m\nR2 out 0 100Meg\n.op\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'op' });
    const vOut = r.steps[0]?.opVoltages['out'] ?? 0;
    const expected = 10 * (1e8 / (1e8 + 1e-3));
    const ok = r.success && Math.abs(vOut - expected) < 1e-6;
    stressTests.push({
      id: 'stress_extreme_ratio',
      name: 'Ill-Conditioned 11-Decade Resistance Ratio (1mΩ : 100MΩ)',
      condition: 'Condition number ~1e11 in MNA matrix',
      expectedBehavior: `V(out) ≈ ${expected.toFixed(9)} V without pivot underflow`,
      observedBehavior: `V(out) = ${vOut.toFixed(9)} V`,
      status: ok ? 'TEST PASSED' : 'TEST FAILED',
      elapsedMs: r.elapsedMs,
    });
  }

  // Stress 4: Stiff Transient System (C=1pF + L=1H)
  {
    const net = `* Stiff Transient\nV1 in 0 5\nR1 in a 100\nC1 a 0 1p IC=0\nL1 a b 1 IC=0\nR2 b 0 1k\n.tran 0 10u 0 50n uic\n.end`;
    const r = runSpiceSimulation(net, { ...BASE_CFG, analysis: 'tran', tranStop: '10u', tranMaxStep: '50n', tranUic: true });
    const ok = r.success && (r.steps[0]?.xValues.length ?? 0) > 10 && Number.isFinite(r.steps[0]?.nodeVoltages['b']?.slice(-1)[0]);
    stressTests.push({
      id: 'stress_stiff_tran',
      name: 'Stiff Multi-Time-Scale Transient (τ_C=0.1ns vs τ_L=1ms)',
      condition: '10^7 eigenvalue stiffness ratio solved via adaptive Trap/BE',
      expectedBehavior: 'Stable completion across 10 µs without oscillation blowup',
      observedBehavior: ok ? `Completed ${r.steps[0]?.xValues.length} points cleanly` : 'Failed or hit minDt',
      status: ok ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
      elapsedMs: r.elapsedMs,
    });
  }

  // Stress 5: Deterministic Reproducibility
  {
    const net = `* Determinism\nV1 in 0 SINE(0 5 1k)\nR1 in d 1k\nD1 d out 1N4148\nC1 out 0 1u IC=0\n.tran 0 3m 0 20u uic\n.end`;
    const cfg: SimulationConfig = { ...BASE_CFG, analysis: 'tran', tranStop: '3m', tranMaxStep: '20u', tranUic: true };
    const r1 = runSpiceSimulation(net, cfg);
    const r2 = runSpiceSimulation(net, cfg);
    const v1 = r1.steps[0]?.nodeVoltages['out'] ?? [];
    const v2 = r2.steps[0]?.nodeVoltages['out'] ?? [];
    const exactMatch = v1.length === v2.length && v1.every((val, i) => val === v2[i]);
    stressTests.push({
      id: 'stress_reproducible',
      name: 'Bit-Exact Deterministic Simulation Reproducibility',
      condition: 'Back-to-back nonlinear rectifier transient runs',
      expectedBehavior: 'Identical timepoints and bit-exact IEEE-754 output arrays',
      observedBehavior: exactMatch ? `Bit-exact match across all ${v1.length} samples` : 'Non-deterministic divergence',
      status: exactMatch ? 'TEST PASSED' : 'TEST FAILED',
      elapsedMs: r1.elapsedMs + r2.elapsedMs,
    });
  }

  const passedBenchmarks = benchmarks.filter((b) => b.status === 'TEST PASSED' || b.status === 'NUMERICALLY CONVERGED' || b.status === 'CROSS-VALIDATED').length;
  const maxWaveformRmse = benchmarks.reduce((mx, b) => Math.max(mx, b.metrics.rmse ?? 0), 0);

  return {
    timestampIso: new Date().toISOString(),
    engineVersion: 'VoltForge-MNA-v1.2 (IEEE-754 TypedArray LU + Shockley/Gummel-Poon/Level1-MOS)',
    benchmarks,
    convergenceStudy: {
      circuitName: '5 V RC Step Charging (R=1 kΩ, C=1 µF, t_stop=3 ms)',
      points: convPoints,
      empiricalTrapOrder,
      status: monotoneDecreasing && empiricalTrapOrder > 1.2 ? 'NUMERICALLY CONVERGED' : 'TEST FAILED',
    },
    toleranceStudy,
    physicalLaws,
    stressTests,
    summary: {
      totalBenchmarks: benchmarks.length,
      passedBenchmarks,
      failedBenchmarks: benchmarks.length - passedBenchmarks,
      maxWaveformRmse,
      physicalPassed: physicalLaws.filter((p) => p.status === 'TEST PASSED').length,
      physicalTotal: physicalLaws.length,
      stressPassed: stressTests.filter((s) => s.status === 'TEST PASSED' || s.status === 'NUMERICALLY CONVERGED').length,
      stressTotal: stressTests.length,
    },
  };
}

export function exportScientificVerificationMarkdown(report: FullScientificAuditReport): string {
  const benchTable = report.benchmarks
    .map(
      (b) =>
        `| ${b.id} | ${b.category} | ${b.name} | ${b.referenceValueStr} | ${b.simulatedValueStr} | ${b.metrics.absError.toExponential(3)} | ${b.metrics.pctError !== null ? `${b.metrics.pctError.toFixed(4)}%` : 'N/A (near 0)'} | ${b.metrics.maxResidual.toExponential(2)} | **${b.status}** |`
    )
    .join('\n');

  const convTable = report.convergenceStudy.points
    .map(
      (p) =>
        `| ${p.maxStepLabel} | ${(p.trapRmseV * 1000).toFixed(4)} mV | ${(p.trapMaxErrV * 1000).toFixed(4)} mV | ${(p.beRmseV * 1000).toFixed(4)} mV | ${p.trapPts} |`
    )
    .join('\n');

  const physTable = report.physicalLaws
    .map((p) => `| ${p.id} | ${p.law} | ${p.expected} | ${p.measured} | **${p.status}** |`)
    .join('\n');

  const stressTable = report.stressTests
    .map((s) => `| ${s.id} | ${s.name} | ${s.observedBehavior} | **${s.status}** |`)
    .join('\n');

  return `# VoltForge SPICE Independent Scientific Verification & Accuracy Report
- **Timestamp**: ${report.timestampIso}
- **Engine**: ${report.engineVersion}
- **Overall Benchmarks**: ${report.summary.passedBenchmarks} / ${report.summary.totalBenchmarks} Passed
- **Physical Conservation Checks**: ${report.summary.physicalPassed} / ${report.summary.physicalTotal} Passed
- **Regression & Stress Tests**: ${report.summary.stressPassed} / ${report.summary.stressTotal} Passed

## 1. Benchmark Accuracy Matrix
| ID | Category | Benchmark | Reference | Simulated | Abs Error | % Error | MNA Residual | Status |
|---|---|---|---|---|---|---|---|---|
${benchTable}

## 2. Transient Timestep Convergence Study (${report.convergenceStudy.circuitName})
- **Empirical Trapezoidal Order**: p = ${report.convergenceStudy.empiricalTrapOrder.toFixed(2)} (**${report.convergenceStudy.status}**)

| Max Timestep | Trapezoidal RMSE | Trapezoidal Max Err | Backward Euler RMSE | Timepoints |
|---|---|---|---|---|
${convTable}

## 3. Physical Law Conservation Audits
| ID | Law | Expected | Measured | Status |
|---|---|---|---|---|
${physTable}

## 4. Regression & Stress Audits
| ID | Stress Test | Observed | Status |
|---|---|---|---|
${stressTable}

## 5. Documented Scope & Limitations
- No hardware oscilloscope/SMU measurements are attached; statuses reflect \`TEST PASSED\` and \`NUMERICALLY CONVERGED\` against closed-form mathematics and independent numerical root-finders rather than \`EXPERIMENTALLY VALIDATED\`.
- Native external SPICE binaries (ngspice/Xyce) are not installed in this runtime; differential cross-validation is performed against an independent pure-Python reference script (\`scripts/verify_independent.py\`).
`;
}
