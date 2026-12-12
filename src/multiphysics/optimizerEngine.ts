/**
 * Phase 14: Automatic Circuit Synthesis, Parameter Optimization & Fault Diagnosis Engine
 * - Constraint-based circuit topology generator using standard E24 resistor/capacitor series
 * - Real SPICE-in-the-loop coordinate-descent parameter optimizer
 * - Automated fault localization comparing measured node voltages against nominal SPICE OP & fault candidates
 */

import {
  ConnectivityResult,
  PlacedComponent,
  SchematicDocument,
  SimulationConfig,
} from '../core/types';
import { analyzeConnectivity, generateSpiceNetlist } from '../connectivity/netlistEngine';
import { formatEngineeringValue, formatSpiceValue, parseEngineeringValue } from '../core/units';
import { runSpiceSimulation } from '../spice/solver';

const E24_MANTISSAS = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0,
  3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1,
];

export function snapToE24(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return value;
  const exp = Math.floor(Math.log10(value));
  const base = Math.pow(10, exp);
  const mantissa = value / base;
  let best = E24_MANTISSAS[0];
  let bestDiff = Infinity;
  for (const m of E24_MANTISSAS) {
    const d = Math.abs(m - mantissa);
    if (d < bestDiff) {
      bestDiff = d;
      best = m;
    }
  }
  const nextDecadeDiff = Math.abs(10 - mantissa);
  if (nextDecadeDiff < bestDiff) return 10 * base;
  return best * base;
}

export type TopologyGoal =
  | 'voltage_divider'
  | 'rc_lowpass'
  | 'rlc_bandpass'
  | 'inverting_opamp';

export interface SynthesisSpec {
  topology: TopologyGoal;
  vInV: number;
  targetOutV: number;    // For divider / opamp
  cutoffHz: number;      // For RC / RLC
  maxPowerMw: number;    // Power budget
  qFactor: number;       // For RLC
}

export interface SynthesisResult {
  document: SchematicDocument;
  simConfig: SimulationConfig;
  summary: string;
  bom: Array<{ ref: string; value: string; role: string }>;
  achievedSpecLabel: string;
  verifiedBySpice: boolean;
}

export function synthesizeCircuitFromSpec(spec: SynthesisSpec): SynthesisResult {
  const baseSimCfg: SimulationConfig = {
    analysis: 'op',
    tranStep: '10u',
    tranStop: '5m',
    tranStart: '0',
    tranMaxStep: '20u',
    tranUic: false,
    acSweep: 'dec',
    acPoints: 25,
    acStartFreq: '10',
    acStopFreq: '1Meg',
    dcSource: 'V1',
    dcStart: '0',
    dcStop: String(spec.vInV),
    dcStep: '0.5',
    stepEnabled: false,
    stepTarget: 'param R1',
    stepStart: '1k',
    stepStop: '10k',
    stepIncrement: '1k',
    tempCelsius: 27,
  };

  if (spec.topology === 'voltage_divider') {
    const ratio = Math.max(0.05, Math.min(0.95, spec.targetOutV / Math.max(0.1, spec.vInV)));
    const minTotalR = (spec.vInV * spec.vInV) / Math.max(1e-4, spec.maxPowerMw * 1e-3);
    const rTotal = Math.max(2000, minTotalR * 1.2);
    const r2 = snapToE24(rTotal * ratio);
    const r1 = snapToE24(rTotal * (1 - ratio));
    const r1Spice = formatSpiceValue(r1);
    const r2Spice = formatSpiceValue(r2);

    const doc: SchematicDocument = {
      id: `synth_div_${Date.now()}`,
      name: `Synth Divider (${spec.targetOutV}V)`,
      components: [
        { id: 'g1', kind: 'GND', ref: 'GND', value: '0', x: 0, y: 12, rotation: 0, mirrored: false },
        { id: 'v1', kind: 'V', ref: 'V1', value: String(spec.vInV), x: 0, y: 4, rotation: 0, mirrored: false },
        { id: 'r1', kind: 'R', ref: 'R1', value: r1Spice, x: 6, y: 2, rotation: 90, mirrored: false },
        { id: 'r2', kind: 'R', ref: 'R2', value: r2Spice, x: 10, y: 6, rotation: 0, mirrored: false },
        { id: 'l1', kind: 'LABEL', ref: 'LBL', value: 'out', labelName: 'out', x: 10, y: 2, rotation: 0, mirrored: false },
      ],
      wires: [
        { id: 'w1', x1: 0, y1: 2, x2: 4, y2: 2 },
        { id: 'w2', x1: 8, y1: 2, x2: 10, y2: 2 },
        { id: 'w3', x1: 10, y1: 2, x2: 10, y2: 4 },
        { id: 'w4', x1: 0, y1: 6, x2: 0, y2: 12 },
        { id: 'w5', x1: 10, y1: 8, x2: 10, y2: 12 },
        { id: 'w6', x1: 10, y1: 12, x2: 0, y2: 12 },
      ],
      texts: [{ id: 't1', x: 2, y: -1, text: '.op', type: 'directive' }],
      customModels: [],
    };
    const conn = analyzeConnectivity(doc);
    const res = runSpiceSimulation(generateSpiceNetlist(doc, conn, baseSimCfg), baseSimCfg);
    const actualV = res.steps[0]?.opVoltages['out'] ?? 0;

    return {
      document: doc,
      simConfig: baseSimCfg,
      summary: `Synthesized E24 resistive divider meeting P <= ${spec.maxPowerMw} mW.`,
      bom: [
        { ref: 'V1', value: `${spec.vInV} V`, role: 'Input Source' },
        { ref: 'R1', value: formatEngineeringValue(r1, 'Ω', 3), role: 'Upper Leg' },
        { ref: 'R2', value: formatEngineeringValue(r2, 'Ω', 3), role: 'Lower Leg' },
      ],
      achievedSpecLabel: `SPICE Verified V(out) = ${actualV.toFixed(4)} V (Target ${spec.targetOutV.toFixed(2)} V)`,
      verifiedBySpice: res.success,
    };
  }

  if (spec.topology === 'rc_lowpass') {
    const fc = Math.max(1, spec.cutoffHz);
    const cVal = fc > 50e3 ? 1e-9 : fc > 1e3 ? 10e-9 : 100e-9;
    const rIdeal = 1 / (2 * Math.PI * fc * cVal);
    const rSnap = snapToE24(rIdeal);
    const rStr = formatSpiceValue(rSnap);
    const cStr = formatSpiceValue(cVal);
    const fcActual = 1 / (2 * Math.PI * rSnap * cVal);

    const acCfg: SimulationConfig = { ...baseSimCfg, analysis: 'ac', acStartFreq: '1', acStopFreq: '10Meg' };
    const doc: SchematicDocument = {
      id: `synth_rc_${Date.now()}`,
      name: `Synth RC LPF (${Math.round(fcActual)}Hz)`,
      components: [
        { id: 'g1', kind: 'GND', ref: 'GND', value: '0', x: 0, y: 10, rotation: 0, mirrored: false },
        {
          id: 'v1',
          kind: 'V',
          ref: 'V1',
          value: 'AC 1',
          x: 0,
          y: 4,
          rotation: 0,
          mirrored: false,
          sourceConfig: { mode: 'DC', dcValue: '0', acMag: '1', acPhase: '0' },
        },
        { id: 'r1', kind: 'R', ref: 'R1', value: rStr, x: 6, y: 2, rotation: 90, mirrored: false },
        { id: 'c1', kind: 'C', ref: 'C1', value: cStr, x: 10, y: 6, rotation: 0, mirrored: false },
        { id: 'l1', kind: 'LABEL', ref: 'LBL', value: 'out', labelName: 'out', x: 10, y: 2, rotation: 0, mirrored: false },
      ],
      wires: [
        { id: 'w1', x1: 0, y1: 2, x2: 4, y2: 2 },
        { id: 'w2', x1: 8, y1: 2, x2: 10, y2: 2 },
        { id: 'w3', x1: 10, y1: 2, x2: 10, y2: 4 },
        { id: 'w4', x1: 0, y1: 6, x2: 0, y2: 10 },
        { id: 'w5', x1: 10, y1: 8, x2: 10, y2: 10 },
        { id: 'w6', x1: 10, y1: 10, x2: 0, y2: 10 },
      ],
      texts: [{ id: 't1', x: 2, y: -1, text: '.ac dec 25 1 10Meg', type: 'directive' }],
      customModels: [],
    };
    const conn = analyzeConnectivity(doc);
    const res = runSpiceSimulation(generateSpiceNetlist(doc, conn, acCfg), acCfg);

    return {
      document: doc,
      simConfig: acCfg,
      summary: `Synthesized 1st-order RC Low-Pass Filter with E24 resistance.`,
      bom: [
        { ref: 'R1', value: `${rStr}Ω`, role: 'Series Filter Resistor' },
        { ref: 'C1', value: `${cStr}F`, role: 'Shunt Filter Capacitor' },
      ],
      achievedSpecLabel: `Actual fc = ${formatEngineeringValue(fcActual, 'Hz', 3)} (Target ${formatEngineeringValue(fc, 'Hz', 3)})`,
      verifiedBySpice: res.success,
    };
  }

  if (spec.topology === 'rlc_bandpass') {
    const f0 = Math.max(10, spec.cutoffHz);
    const q = Math.max(0.5, Math.min(20, spec.qFactor));
    const lVal = 1e-3; // 1mH standard choke
    const cIdeal = 1 / (Math.pow(2 * Math.PI * f0, 2) * lVal);
    const cSnap = snapToE24(cIdeal);
    const rIdeal = (1 / q) * Math.sqrt(lVal / cSnap);
    const rSnap = snapToE24(rIdeal);
    const rStr = formatSpiceValue(rSnap);
    const cStr = formatSpiceValue(cSnap);
    const f0Actual = 1 / (2 * Math.PI * Math.sqrt(lVal * cSnap));

    const acCfg: SimulationConfig = { ...baseSimCfg, analysis: 'ac', acStartFreq: '10', acStopFreq: '10Meg' };
    const doc: SchematicDocument = {
      id: `synth_rlc_${Date.now()}`,
      name: `Synth Series RLC (${Math.round(f0Actual)}Hz)`,
      components: [
        { id: 'g1', kind: 'GND', ref: 'GND', value: '0', x: 0, y: 10, rotation: 0, mirrored: false },
        {
          id: 'v1',
          kind: 'V',
          ref: 'V1',
          value: 'AC 1',
          x: 0,
          y: 4,
          rotation: 0,
          mirrored: false,
          sourceConfig: { mode: 'DC', dcValue: '0', acMag: '1', acPhase: '0' },
        },
        { id: 'l1', kind: 'L', ref: 'L1', value: '1m', x: 4, y: 2, rotation: 90, mirrored: false },
        { id: 'c1', kind: 'C', ref: 'C1', value: cStr, x: 10, y: 2, rotation: 90, mirrored: false },
        { id: 'r1', kind: 'R', ref: 'R1', value: rStr, x: 14, y: 6, rotation: 0, mirrored: false },
        { id: 'lbl', kind: 'LABEL', ref: 'LBL', value: 'out', labelName: 'out', x: 14, y: 2, rotation: 0, mirrored: false },
      ],
      wires: [
        { id: 'w1', x1: 0, y1: 2, x2: 2, y2: 2 },
        { id: 'w2', x1: 6, y1: 2, x2: 8, y2: 2 },
        { id: 'w3', x1: 12, y1: 2, x2: 14, y2: 2 },
        { id: 'w4', x1: 14, y1: 2, x2: 14, y2: 4 },
        { id: 'w5', x1: 0, y1: 6, x2: 0, y2: 10 },
        { id: 'w6', x1: 14, y1: 8, x2: 14, y2: 10 },
        { id: 'w7', x1: 14, y1: 10, x2: 0, y2: 10 },
      ],
      texts: [{ id: 't1', x: 2, y: -1, text: '.ac dec 40 10 10Meg', type: 'directive' }],
      customModels: [],
    };
    const conn = analyzeConnectivity(doc);
    const res = runSpiceSimulation(generateSpiceNetlist(doc, conn, acCfg), acCfg);

    return {
      document: doc,
      simConfig: acCfg,
      summary: `Synthesized Series RLC Bandpass Filter tuned for Q=${q.toFixed(1)}.`,
      bom: [
        { ref: 'L1', value: '1 mH', role: 'Resonant Inductor' },
        { ref: 'C1', value: `${cStr}F`, role: 'Resonant Capacitor' },
        { ref: 'R1', value: `${rStr}Ω`, role: 'Damping / Output Load' },
      ],
      achievedSpecLabel: `Actual f0 = ${formatEngineeringValue(f0Actual, 'Hz', 3)}`,
      verifiedBySpice: res.success,
    };
  }

  // Inverting Op-Amp Gain Stage
  const gain = Math.max(0.2, Math.abs(spec.targetOutV) / Math.max(0.1, Math.abs(spec.vInV)));
  const rIn = 10000;
  const rFb = snapToE24(rIn * gain);
  const rFbStr = formatSpiceValue(rFb);

  const doc: SchematicDocument = {
    id: `synth_opamp_${Date.now()}`,
    name: `Synth Inverting Amp (-${(rFb / rIn).toFixed(2)}x)`,
    components: [
      { id: 'g1', kind: 'GND', ref: 'GND', value: '0', x: 0, y: 12, rotation: 0, mirrored: false },
      { id: 'g2', kind: 'GND', ref: 'GND', value: '0', x: 10, y: 8, rotation: 0, mirrored: false },
      { id: 'v1', kind: 'V', ref: 'V1', value: String(spec.vInV), x: 0, y: 6, rotation: 0, mirrored: false },
      { id: 'r1', kind: 'R', ref: 'R1', value: '10k', x: 4, y: 4, rotation: 90, mirrored: false },
      { id: 'r2', kind: 'R', ref: 'R2', value: rFbStr, x: 12, y: 0, rotation: 90, mirrored: false },
      { id: 'u1', kind: 'OPAMP', ref: 'U1', value: 'OPAMP_IDEAL', model: 'OPAMP_IDEAL', x: 12, y: 5, rotation: 0, mirrored: false },
      { id: 'lbl', kind: 'LABEL', ref: 'LBL', value: 'out', labelName: 'out', x: 18, y: 5, rotation: 0, mirrored: false },
    ],
    wires: [
      { id: 'w1', x1: 0, y1: 4, x2: 2, y2: 4 },
      { id: 'w2', x1: 6, y1: 4, x2: 8, y2: 4 },
      { id: 'w3', x1: 8, y1: 4, x2: 9, y2: 4 },
      { id: 'w4', x1: 8, y1: 4, x2: 8, y2: 0 },
      { id: 'w5', x1: 8, y1: 0, x2: 10, y2: 0 },
      { id: 'w6', x1: 14, y1: 0, x2: 16, y2: 0 },
      { id: 'w7', x1: 16, y1: 0, x2: 16, y2: 5 },
      { id: 'w8', x1: 15, y1: 5, x2: 18, y2: 5 },
      { id: 'w9', x1: 9, y1: 6, x2: 10, y2: 6 },
      { id: 'w10', x1: 10, y1: 6, x2: 10, y2: 8 },
      { id: 'w11', x1: 0, y1: 8, x2: 0, y2: 12 },
    ],
    texts: [{ id: 't1', x: 2, y: -2, text: '.op', type: 'directive' }],
    customModels: [],
  };
  const conn = analyzeConnectivity(doc);
  const res = runSpiceSimulation(generateSpiceNetlist(doc, conn, baseSimCfg), baseSimCfg);
  const actualV = res.steps[0]?.opVoltages['out'] ?? 0;

  return {
    document: doc,
    simConfig: baseSimCfg,
    summary: `Synthesized Inverting Operational Amplifier stage using E24 feedback resistor.`,
    bom: [
      { ref: 'R1', value: '10 kΩ', role: 'Input Resistor' },
      { ref: 'R2', value: `${rFbStr}Ω`, role: 'Feedback Resistor' },
      { ref: 'U1', value: 'OPAMP_IDEAL', role: 'Gain Block' },
    ],
    achievedSpecLabel: `SPICE Verified V(out) = ${actualV.toFixed(4)} V (Gain = -${(rFb / rIn).toFixed(2)})`,
    verifiedBySpice: res.success,
  };
}

export interface OptimizationHistoryPoint {
  iter: number;
  values: Record<string, number>;
  achievedY: number;
  error: number;
}

export interface OptimizationResult {
  targetNode: string;
  targetValue: number;
  initialValue: number;
  finalValue: number;
  optimizedParams: Record<string, string>;
  history: OptimizationHistoryPoint[];
  updatedDoc: SchematicDocument;
}

/**
 * Real SPICE-in-the-loop Coordinate Pattern Search Optimizer:
 * Adjusts selected passive components to hit a target DC node voltage V(targetNode).
 */
export function optimizeCircuitParameters(
  doc: SchematicDocument,
  simConfig: SimulationConfig,
  tunableRefs: string[],
  targetNode: string,
  targetVoltageV: number,
  snapE24After = false
): OptimizationResult {
  const conn = analyzeConnectivity(doc);
  const opCfg: SimulationConfig = { ...simConfig, analysis: 'op', stepEnabled: false };

  const currentVals: Record<string, number> = {};
  for (const ref of tunableRefs) {
    const comp = doc.components.find((c) => c.ref === ref);
    const val = comp ? parseEngineeringValue(comp.value) : null;
    if (val && val > 0) currentVals[ref] = val;
  }

  const evalVoltage = (vals: Record<string, number>): number => {
    const modDoc: SchematicDocument = {
      ...doc,
      components: doc.components.map((c) =>
        c.ref in vals ? { ...c, value: vals[c.ref].toPrecision(6) } : c
      ),
    };
    const res = runSpiceSimulation(generateSpiceNetlist(modDoc, conn, opCfg), opCfg);
    return res.steps[0]?.opVoltages[targetNode] ?? 0;
  };

  const keys = Object.keys(currentVals);
  const history: OptimizationHistoryPoint[] = [];
  let yCurr = evalVoltage(currentVals);
  const initialValue = yCurr;
  let bestErr = Math.abs(yCurr - targetVoltageV);

  history.push({ iter: 0, values: { ...currentVals }, achievedY: yCurr, error: bestErr });

  let stepFrac = 0.25;
  for (let iter = 1; iter <= 18 && keys.length > 0 && bestErr > 1e-4; iter++) {
    let improved = false;
    for (const k of keys) {
      for (const dir of [1, -1]) {
        const trial = { ...currentVals, [k]: Math.max(1e-3, currentVals[k] * (1 + dir * stepFrac)) };
        const yTrial = evalVoltage(trial);
        const err = Math.abs(yTrial - targetVoltageV);
        if (err < bestErr) {
          currentVals[k] = trial[k];
          yCurr = yTrial;
          bestErr = err;
          improved = true;
        }
      }
    }
    history.push({ iter, values: { ...currentVals }, achievedY: yCurr, error: bestErr });
    if (!improved) stepFrac *= 0.5;
  }

  const finalVals: Record<string, number> = {};
  const optimizedParams: Record<string, string> = {};
  for (const k of keys) {
    const v = snapE24After ? snapToE24(currentVals[k]) : currentVals[k];
    finalVals[k] = v;
    optimizedParams[k] = formatSpiceValue(v);
  }

  const updatedDoc: SchematicDocument = {
    ...doc,
    components: doc.components.map((c: PlacedComponent) =>
      c.ref in optimizedParams ? { ...c, value: optimizedParams[c.ref] } : c
    ),
  };

  const finalValue = evalVoltage(finalVals);

  return {
    targetNode,
    targetValue: targetVoltageV,
    initialValue,
    finalValue,
    optimizedParams,
    history,
    updatedDoc,
  };
}

export interface FaultHypothesis {
  componentRef: string;
  faultMode: 'OPEN (100MΩ)' | 'SHORT (0.05Ω)' | 'DRIFT (+50%)' | 'NOMINAL';
  scoreErrorV: number;
  confidencePct: number;
  predictedNodes: Record<string, number>;
}

/**
 * Automated SPICE Fault Localization Engine:
 * Injects candidate OPEN/SHORT/DRIFT defects into every passive/semiconductor component,
 * solves MNA .op, and ranks hypotheses by Euclidean distance to measured bench node voltages.
 */
export function diagnoseCircuitFaults(
  doc: SchematicDocument,
  simConfig: SimulationConfig,
  measuredVoltages: Record<string, number>
): FaultHypothesis[] {
  const conn = analyzeConnectivity(doc);
  const opCfg: SimulationConfig = { ...simConfig, analysis: 'op', stepEnabled: false };
  const measuredKeys = Object.keys(measuredVoltages).filter((k) => k !== '0');
  if (measuredKeys.length === 0) return [];

  const evalDistance = (testDoc: SchematicDocument): { err: number; preds: Record<string, number> } => {
    const res = runSpiceSimulation(generateSpiceNetlist(testDoc, conn, opCfg), opCfg);
    const opV = res.steps[0]?.opVoltages ?? {};
    let sumSq = 0;
    for (const k of measuredKeys) {
      const diff = (opV[k] ?? 0) - measuredVoltages[k];
      sumSq += diff * diff;
    }
    return { err: Math.sqrt(sumSq / measuredKeys.length), preds: opV };
  };

  const candidates: FaultHypothesis[] = [];
  const nom = evalDistance(doc);
  candidates.push({
    componentRef: 'NONE',
    faultMode: 'NOMINAL',
    scoreErrorV: nom.err,
    confidencePct: 0,
    predictedNodes: nom.preds,
  });

  const faultable = doc.components.filter((c) => c.kind === 'R' || c.kind === 'C' || c.kind === 'L');
  for (const comp of faultable) {
    const nomVal = parseEngineeringValue(comp.value);
    const modes: Array<{ label: FaultHypothesis['faultMode']; val: string }> = [
      { label: 'OPEN (100MΩ)', val: comp.kind === 'R' ? '100Meg' : '1f' },
      { label: 'SHORT (0.05Ω)', val: comp.kind === 'R' ? '0.05' : '1' },
    ];
    if (nomVal && comp.kind === 'R') {
      modes.push({ label: 'DRIFT (+50%)', val: (nomVal * 1.5).toPrecision(5) });
    }
    for (const m of modes) {
      const fDoc: SchematicDocument = {
        ...doc,
        components: doc.components.map((c) => (c.id === comp.id ? { ...c, value: m.val } : c)),
      };
      const { err, preds } = evalDistance(fDoc);
      candidates.push({
        componentRef: comp.ref,
        faultMode: m.label,
        scoreErrorV: err,
        confidencePct: 0,
        predictedNodes: preds,
      });
    }
  }

  candidates.sort((a, b) => a.scoreErrorV - b.scoreErrorV);
  const invScores = candidates.map((c) => 1 / (c.scoreErrorV + 0.02));
  const sumInv = invScores.reduce((a, b) => a + b, 0);
  return candidates.slice(0, 8).map((c, idx) => ({
    ...c,
    confidencePct: (invScores[idx] / Math.max(1e-9, sumInv)) * 100,
  }));
}
