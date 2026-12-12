/**
 * Engineer Field/Lab Test Protocols & Experimental CSV Bench Data Validator.
 * Enables an engineer to:
 * 1. Follow exact laboratory measurement procedures (instruments, probes, wiring, SPICE testbench).
 * 2. Export blank CSV measurement templates + runnable .cir netlists.
 * 3. Upload/paste real oscilloscope, DMM, VNA, or SMU CSV measurements and compute
 *    RMSE, MAE, Max Error, Bias, and R^2 against VoltForge SPICE predictions.
 * 4. Promote status to EXPERIMENTALLY VALIDATED strictly when real user CSV passes tolerances.
 */

import { SimulationConfig } from '../core/types';
import { runSpiceSimulation } from '../spice/solver';

export interface LabTestProtocol {
  id: string;
  title: string;
  processDomain: string;
  instruments: string[];
  circuitNetlist: string;
  simConfig: SimulationConfig;
  targetSeries: { type: 'nodeV' | 'acDb' | 'opSweepV' | 'opSweepI'; key: string };
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  procedureSteps: string[];
  acceptanceCriterion: string;
  maxAllowedRmse: number;
  maxAllowedPointErr: number;
  minR2: number;
  csvHeader: string;
  templateXs: number[];
}

export interface ExperimentalComparisonResult {
  protocolId: string;
  pointCount: number;
  rmse: number;
  mae: number;
  maxError: number;
  meanBias: number;
  rSquared: number;
  passed: boolean;
  isRealUserCsv: boolean;
  status: 'NOT TESTED' | 'TEST FAILED' | 'CROSS-VALIDATED' | 'EXPERIMENTALLY VALIDATED';
  rows: Array<{ x: number; simulated: number; measured: number; residual: number }>;
  errorMsg?: string;
}

const BASE_CFG: SimulationConfig = {
  analysis: 'op',
  tranStep: '0',
  tranStop: '5m',
  tranStart: '0',
  tranMaxStep: '10u',
  tranUic: true,
  acSweep: 'dec',
  acPoints: 40,
  acStartFreq: '1k',
  acStopFreq: '100k',
  dcSource: 'V1',
  dcStart: '0',
  dcStop: '1.0',
  dcStep: '0.05',
  stepEnabled: false,
  stepTarget: '',
  stepStart: '1',
  stepStop: '5',
  stepIncrement: '1',
  tempCelsius: 25,
};

export const LAB_TEST_PROTOCOLS: LabTestProtocol[] = [
  {
    id: 'lab_rc_step',
    title: 'RC Step Transient Oscilloscope Validation (R=1 kΩ, C=1 µF)',
    processDomain: 'Transient Solver (MNA + Trap)',
    instruments: [
      'Function Generator (5Vpp 100Hz Square, Rs=50Ω or low-Z buffer)',
      'Digital Oscilloscope (>= 1 MSa/s, 10x passive probe >= 10 MΩ compensated)',
      '4-wire LCR Meter (measure actual R_meas & C_meas prior to test)',
    ],
    circuitNetlist: `* Lab RC Step Testbench\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 0 5m 0 10u uic\n.end`,
    simConfig: { ...BASE_CFG, analysis: 'tran', tranStop: '5m', tranMaxStep: '10u', tranUic: true },
    targetSeries: { type: 'nodeV', key: 'out' },
    xLabel: 'Time',
    xUnit: 's',
    yLabel: 'V(out)',
    yUnit: 'V',
    procedureSteps: [
      'Measure actual resistor R1 and capacitor C1 at 1 kHz on LCR meter; verify dielectric absorption.',
      'Connect 10x compensated oscilloscope probe across C1 with short ground spring clip.',
      'Trigger on rising 0->5 V step edge; capture at least 5 ms (5τ) at >= 1 MSa/s.',
      'Export oscilloscope trace as 2-column CSV: time_s, voltage_v and paste/upload below.',
    ],
    acceptanceCriterion: 'RMSE < 50 mV, Max Error < 150 mV, R² > 0.995',
    maxAllowedRmse: 0.05,
    maxAllowedPointErr: 0.15,
    minR2: 0.995,
    csvHeader: 'time_s,v_out_measured_V',
    templateXs: [0, 0.0002, 0.0005, 0.001, 0.0015, 0.002, 0.003, 0.004, 0.005],
  },
  {
    id: 'lab_rlc_bode',
    title: 'Series RLC Frequency Response (VNA / Bode Analyzer)',
    processDomain: 'AC Small-Signal Complex Solver',
    instruments: [
      'Vector Network Analyzer or FRA / Bode Plotter (1 kHz – 100 kHz)',
      '10 Ω non-inductive sense resistor, 1 mH ferrite inductor, 100 nF C0G/NP0 cap',
    ],
    circuitNetlist: `* Lab RLC AC Sweep\nV1 in 0 AC 1\nR1 in n1 10\nL1 n1 out 1m\nC1 out 0 100n\n.ac dec 40 1k 100k\n.end`,
    simConfig: { ...BASE_CFG, analysis: 'ac', acSweep: 'dec', acPoints: 40, acStartFreq: '1k', acStopFreq: '100k' },
    targetSeries: { type: 'acDb', key: 'out' },
    xLabel: 'Frequency',
    xUnit: 'Hz',
    yLabel: '|V(out)/V(in)|',
    yUnit: 'dB',
    procedureSteps: [
      'Perform open/short/through calibration on FRA or VNA across 1 kHz – 100 kHz.',
      'Measure actual inductor ESR at 15.9 kHz and add to R1 if ESR > 0.5 Ω.',
      'Sweep 100 mVrms stimulus from 1 kHz to 100 kHz and record 20*log10|Vout/Vin| (dB).',
      'Upload 2-column CSV: freq_Hz, mag_dB.',
    ],
    acceptanceCriterion: 'RMSE < 1.0 dB, Max Error < 2.5 dB, R² > 0.98',
    maxAllowedRmse: 1.0,
    maxAllowedPointErr: 2.5,
    minR2: 0.98,
    csvHeader: 'freq_Hz,mag_dB_measured',
    templateXs: [1000, 3000, 8000, 12000, 15915, 20000, 30000, 60000, 100000],
  },
  {
    id: 'lab_diode_iv',
    title: '1N4148 Forward I-V Curve (SMU / SourceMeter Sweep)',
    processDomain: 'Semiconductor Physics (Shockley + Rs)',
    instruments: [
      'Source Measure Unit (Keithley 2400 / Keysight B2901A) in 4-wire Kelvin mode',
      'DUT: 1N4148 silicon diode in thermal equilibrium at 25°C (short pulse to avoid self-heating)',
    ],
    circuitNetlist: `* Lab 1N4148 DC Sweep\nV1 d 0 0\nD1 d 0 1N4148\n.dc V1 0 0.85 0.05\n.end`,
    simConfig: { ...BASE_CFG, analysis: 'dc', dcSource: 'V1', dcStart: '0', dcStop: '0.85', dcStep: '0.025', tempCelsius: 25 },
    targetSeries: { type: 'opSweepI', key: 'V1' },
    xLabel: 'Vd',
    xUnit: 'V',
    yLabel: 'Id',
    yUnit: 'A',
    procedureSteps: [
      'Use 4-wire Kelvin clips directly at diode body leads to cancel lead resistance.',
      'Sweep voltage 0.0 V to 0.85 V (current compliance 50 mA, pulse width < 5 ms).',
      'Record positive diode current Id (A) into anode vs Vd (V).',
      'Upload 2-column CSV: vd_V, id_A.',
    ],
    acceptanceCriterion: 'RMSE < 2 mA, Max Error < 5 mA, R² > 0.99',
    maxAllowedRmse: 0.002,
    maxAllowedPointErr: 0.005,
    minR2: 0.99,
    csvHeader: 'vd_V,id_A_measured',
    templateXs: [0.3, 0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8],
  },
  {
    id: 'lab_buck_pwm',
    title: '100 kHz Buck Converter Steady-State Output (Scope + Electronic Load)',
    processDomain: 'Power Electronics & Switching Nonlinear Solver',
    instruments: [
      '10 V DC Bench Supply, Gate Driver (0–5 V, 100 kHz, 40% duty)',
      'MOSFET/Switch + 1N4148/Schottky diode + 220 µH inductor + 10 µF cap + 10 Ω load',
      'Oscilloscope / 5.5-digit DMM across Rload',
    ],
    circuitNetlist: `* Lab Buck Converter\nVctrl ctrl 0 PULSE(0 5 0 10n 10n 4u 10u)\nVin in 0 10\nS1 in sw ctrl 0 SWMOD\nDfree 0 sw 1N4148\nLfilt sw out 220u IC=0\nCfilt out 0 10u IC=0\nRload out 0 10\n.model SWMOD SW(RON=0.1 ROFF=1Meg VT=2.5 VH=0.1)\n.tran 0 1.5m 0 0.5u uic\n.end`,
    simConfig: { ...BASE_CFG, analysis: 'tran', tranStop: '1.5m', tranMaxStep: '0.5u', tranUic: true },
    targetSeries: { type: 'nodeV', key: 'out' },
    xLabel: 'Time',
    xUnit: 's',
    yLabel: 'V(out)',
    yUnit: 'V',
    procedureSteps: [
      'Measure steady-state output voltage across 10 Ω load resistor between t=1.2 ms and 1.5 ms.',
      'Capture AC+DC coupled waveform with short ground spring to suppress switch-node EMI pickup.',
      'Upload 2-column CSV: time_s, v_out_V.',
    ],
    acceptanceCriterion: 'RMSE < 250 mV, Max Error < 500 mV, R² > 0.90',
    maxAllowedRmse: 0.25,
    maxAllowedPointErr: 0.5,
    minR2: 0.9,
    csvHeader: 'time_s,v_out_measured_V',
    templateXs: [0.0001, 0.0003, 0.0005, 0.0008, 0.001, 0.0012, 0.0014, 0.0015],
  },
];

function linearInterp(xs: number[], ys: number[], xTarget: number): number {
  if (xs.length === 0) return 0;
  if (xTarget <= xs[0]) return ys[0];
  if (xTarget >= xs[xs.length - 1]) return ys[xs.length - 1];
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= xTarget) lo = mid;
    else hi = mid;
  }
  const dx = xs[hi] - xs[lo];
  const f = dx > 0 ? (xTarget - xs[lo]) / dx : 0;
  return ys[lo] + f * (ys[hi] - ys[lo]);
}

export function runProtocolSimulationSeries(protocol: LabTestProtocol): { xs: number[]; ys: number[] } {
  const res = runSpiceSimulation(protocol.circuitNetlist, protocol.simConfig);
  const step = res.steps[0];
  if (!step) return { xs: [], ys: [] };
  const xs = step.xValues;
  if (protocol.targetSeries.type === 'nodeV') {
    return { xs, ys: step.nodeVoltages[protocol.targetSeries.key] ?? [] };
  }
  if (protocol.targetSeries.type === 'acDb') {
    const ac = step.acNodeVoltages?.[protocol.targetSeries.key] ?? [];
    return { xs, ys: ac.map((z) => 20 * Math.log10(Math.max(1e-18, Math.hypot(z.re, z.im)))) };
  }
  if (protocol.targetSeries.type === 'opSweepI') {
    // Current leaving V1 positive terminal = -I(V1)
    const br = step.branchCurrents[protocol.targetSeries.key] ?? [];
    return { xs, ys: br.map((i) => -i) };
  }
  return { xs, ys: step.nodeVoltages[protocol.targetSeries.key] ?? [] };
}

export function buildBlankCsvTemplate(protocol: LabTestProtocol): string {
  const rows = protocol.templateXs.map((x) => `${x},`).join('\n');
  return `${protocol.csvHeader}\n${rows}\n`;
}

/** Generates a clearly labeled synthetic demo CSV (with realistic 1% instrument noise) so engineers can test the parser UI without mistaking it for real bench measurements. */
export function generateSyntheticDemoCsv(protocol: LabTestProtocol): string {
  const { xs, ys } = runProtocolSimulationSeries(protocol);
  const lines = [protocol.csvHeader];
  protocol.templateXs.forEach((tx, idx) => {
    const simY = linearInterp(xs, ys, tx);
    // Deterministic pseudo-noise ±0.8% + tiny offset
    const jitter = ((idx % 3) - 1) * 0.006 * Math.max(0.01, Math.abs(simY));
    lines.push(`${tx},${(simY + jitter).toPrecision(6)}`);
  });
  return lines.join('\n') + '\n';
}

export function validateCsvAgainstProtocol(
  protocol: LabTestProtocol,
  csvText: string,
  isRealUserCsv: boolean
): ExperimentalComparisonResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('*'));

  const parsed: Array<{ x: number; y: number }> = [];
  for (const line of lines) {
    const parts = line.split(/[,\t;]+/).map((p) => p.trim());
    if (parts.length < 2) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      parsed.push({ x, y });
    }
  }

  if (parsed.length < 3) {
    return {
      protocolId: protocol.id,
      pointCount: parsed.length,
      rmse: 0,
      mae: 0,
      maxError: 0,
      meanBias: 0,
      rSquared: 0,
      passed: false,
      isRealUserCsv,
      status: 'NOT TESTED',
      rows: [],
      errorMsg: 'Need at least 3 numeric (x, measured_y) rows to compute experimental residuals.',
    };
  }

  const { xs, ys } = runProtocolSimulationSeries(protocol);
  const rows = parsed.map((pt) => {
    const sim = linearInterp(xs, ys, pt.x);
    return {
      x: pt.x,
      simulated: sim,
      measured: pt.y,
      residual: pt.y - sim,
    };
  });

  const n = rows.length;
  const meanY = rows.reduce((a, r) => a + r.measured, 0) / n;
  let sumSqRes = 0;
  let sumSqTot = 0;
  let sumAbs = 0;
  let sumBias = 0;
  let maxError = 0;
  for (const r of rows) {
    const absE = Math.abs(r.residual);
    sumSqRes += r.residual * r.residual;
    sumSqTot += (r.measured - meanY) * (r.measured - meanY);
    sumAbs += absE;
    sumBias += r.residual;
    if (absE > maxError) maxError = absE;
  }

  const rmse = Math.sqrt(sumSqRes / n);
  const mae = sumAbs / n;
  const meanBias = sumBias / n;
  const rSquared = sumSqTot > 1e-18 ? 1 - sumSqRes / sumSqTot : rmse < protocol.maxAllowedRmse ? 1 : 0;

  const passed =
    rmse <= protocol.maxAllowedRmse &&
    maxError <= protocol.maxAllowedPointErr &&
    rSquared >= protocol.minR2;

  const status: ExperimentalComparisonResult['status'] = !passed
    ? 'TEST FAILED'
    : isRealUserCsv
      ? 'EXPERIMENTALLY VALIDATED'
      : 'CROSS-VALIDATED';

  return {
    protocolId: protocol.id,
    pointCount: n,
    rmse,
    mae,
    maxError,
    meanBias,
    rSquared,
    passed,
    isRealUserCsv,
    status,
    rows,
  };
}
