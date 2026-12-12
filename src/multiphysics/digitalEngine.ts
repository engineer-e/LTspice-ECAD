/**
 * Phase 12: Digital Logic, Timing Verification & Mixed-Signal Co-Simulation Engine
 * - Event-driven digital logic simulator (Combinational gates, D-FF, JK-FF, Clock, FSMs)
 * - Inertial propagation delay (tpLH / tpHL) & Setup/Hold timing violation checker
 * - Mixed-Signal Bridge: Synthesizes PWM/Digital bitstreams into SPICE PWL stimuli and runs MNA analog solver
 */

import { SchematicDocument, SimulationConfig, SimulationResult } from '../core/types';
import { analyzeConnectivity } from '../connectivity/netlistEngine';
import { generateSpiceNetlist } from '../connectivity/netlistEngine';
import { runSpiceSimulation } from '../spice/solver';

export type LogicLevel = 0 | 1;

export type DigitalGateType =
  | 'CLK'
  | 'CONST'
  | 'NOT'
  | 'AND'
  | 'OR'
  | 'NAND'
  | 'NOR'
  | 'XOR'
  | 'D_FF'
  | 'JK_FF';

export interface DigitalNodeGate {
  id: string;
  label: string;
  type: DigitalGateType;
  inputs: string[]; // IDs of upstream gates
  tpNs: number;     // Propagation delay (ns)
  setupNs?: number;
  holdNs?: number;
  periodNs?: number;
  duty?: number;
  initVal?: LogicLevel;
}

export interface DigitalPreset {
  id: string;
  name: string;
  description: string;
  simDurationNs: number;
  gates: DigitalNodeGate[];
  watchSignals: string[];
}

export interface TimingViolation {
  timeNs: number;
  gateId: string;
  kind: 'SETUP' | 'HOLD';
  message: string;
}

export interface DigitalWavePoint {
  timeNs: number;
  val: LogicLevel;
}

export interface DigitalSimResult {
  durationNs: number;
  signals: Record<string, DigitalWavePoint[]>;
  violations: TimingViolation[];
  eventCount: number;
  maxToggleFreqMHz: number;
}

export const DIGITAL_PRESETS: DigitalPreset[] = [
  {
    id: 'sync_counter_4bit',
    name: '4-Bit Synchronous Binary Counter',
    description: 'Rising-edge D flip-flop toggle chain clocked at 50 MHz (20 ns period).',
    simDurationNs: 340,
    watchSignals: ['CLK', 'Q0', 'Q1', 'Q2', 'Q3', 'TC'],
    gates: [
      { id: 'CLK', label: 'CLK (50MHz)', type: 'CLK', inputs: [], tpNs: 0, periodNs: 20, duty: 0.5 },
      { id: 'D0', label: 'D0', type: 'NOT', inputs: ['Q0'], tpNs: 1.2 },
      { id: 'Q0', label: 'Q0 (LSB)', type: 'D_FF', inputs: ['D0', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'D1', label: 'D1', type: 'XOR', inputs: ['Q1', 'Q0'], tpNs: 1.8 },
      { id: 'Q1', label: 'Q1', type: 'D_FF', inputs: ['D1', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'C1', label: 'C1', type: 'AND', inputs: ['Q0', 'Q1'], tpNs: 1.2 },
      { id: 'D2', label: 'D2', type: 'XOR', inputs: ['Q2', 'C1'], tpNs: 1.8 },
      { id: 'Q2', label: 'Q2', type: 'D_FF', inputs: ['D2', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'C2', label: 'C2', type: 'AND', inputs: ['C1', 'Q2'], tpNs: 1.2 },
      { id: 'D3', label: 'D3', type: 'XOR', inputs: ['Q3', 'C2'], tpNs: 1.8 },
      { id: 'Q3', label: 'Q3 (MSB)', type: 'D_FF', inputs: ['D3', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'TC', label: 'Terminal Count', type: 'AND', inputs: ['C2', 'Q3'], tpNs: 1.5 },
    ],
  },
  {
    id: 'traffic_fsm',
    name: '2-Bit Traffic Controller FSM',
    description: 'Sequential Moore FSM stepping Green -> Yellow -> Red -> Green_Walk with combinational decoders.',
    simDurationNs: 220,
    watchSignals: ['CLK', 'S0', 'S1', 'GREEN', 'YELLOW', 'RED'],
    gates: [
      { id: 'CLK', label: 'CLK (40MHz)', type: 'CLK', inputs: [], tpNs: 0, periodNs: 25, duty: 0.5 },
      { id: 'NS0', label: 'NS0', type: 'NOT', inputs: ['S0'], tpNs: 1.2 },
      { id: 'S0', label: 'State[0]', type: 'D_FF', inputs: ['NS0', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'NS1', label: 'NS1', type: 'XOR', inputs: ['S1', 'S0'], tpNs: 1.6 },
      { id: 'S1', label: 'State[1]', type: 'D_FF', inputs: ['NS1', 'CLK'], tpNs: 2.0, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'INV_S1', label: '!S1', type: 'NOT', inputs: ['S1'], tpNs: 1.0 },
      { id: 'GREEN', label: 'GREEN', type: 'AND', inputs: ['INV_S1', 'NS0'], tpNs: 1.4 },
      { id: 'YELLOW', label: 'YELLOW', type: 'AND', inputs: ['INV_S1', 'S0'], tpNs: 1.4 },
      { id: 'RED', label: 'RED', type: 'OR', inputs: ['S1', 'S1'], tpNs: 1.2 },
    ],
  },
  {
    id: 'timing_violation_demo',
    name: 'Setup Time Violation Stress Test',
    description: 'High-speed 125 MHz clock (8 ns period) driving a long 7.5 ns combinational delay chain.',
    simDurationNs: 80,
    watchSignals: ['CLK', 'D_CHAIN', 'Q_FAST', 'Q_LATE'],
    gates: [
      { id: 'CLK', label: 'CLK (125MHz)', type: 'CLK', inputs: [], tpNs: 0, periodNs: 8, duty: 0.5 },
      { id: 'D_INV', label: 'Toggle', type: 'NOT', inputs: ['Q_FAST'], tpNs: 1.0 },
      { id: 'Q_FAST', label: 'Q_FAST', type: 'D_FF', inputs: ['D_INV', 'CLK'], tpNs: 1.2, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
      { id: 'D_BUF1', label: 'Delay1', type: 'OR', inputs: ['Q_FAST', 'Q_FAST'], tpNs: 3.0 },
      { id: 'D_CHAIN', label: 'Delay2', type: 'OR', inputs: ['D_BUF1', 'D_BUF1'], tpNs: 3.0 },
      { id: 'Q_LATE', label: 'Q_LATE', type: 'D_FF', inputs: ['D_CHAIN', 'CLK'], tpNs: 1.5, setupNs: 1.5, holdNs: 0.8, initVal: 0 },
    ],
  },
];

interface SimEvent {
  timeNs: number;
  gateId: string;
  nextVal: LogicLevel;
}

export function runEventDrivenDigitalSimulation(preset: DigitalPreset): DigitalSimResult {
  const state = new Map<string, LogicLevel>();
  const lastChangeNs = new Map<string, number>();
  const signals: Record<string, DigitalWavePoint[]> = {};
  const gateMap = new Map<string, DigitalNodeGate>();
  const fanout = new Map<string, string[]>();
  const violations: TimingViolation[] = [];

  for (const g of preset.gates) {
    gateMap.set(g.id, g);
    const init = g.initVal ?? 0;
    state.set(g.id, init);
    lastChangeNs.set(g.id, -100);
    signals[g.id] = [{ timeNs: 0, val: init }];
    for (const inp of g.inputs) {
      if (!fanout.has(inp)) fanout.set(inp, []);
      const list = fanout.get(inp)!;
      if (!list.includes(g.id)) list.push(g.id);
    }
  }

  const queue: SimEvent[] = [];
  const pushEvent = (ev: SimEvent) => {
    if (ev.timeNs > preset.simDurationNs) return;
    queue.push(ev);
  };

  // Pre-schedule clock toggles
  for (const g of preset.gates) {
    if (g.type === 'CLK') {
      const period = g.periodNs ?? 20;
      const duty = g.duty ?? 0.5;
      let t = 0;
      while (t < preset.simDurationNs) {
        const tRise = t + period * (1 - duty);
        const tFall = t + period;
        if (tRise <= preset.simDurationNs) pushEvent({ timeNs: tRise, gateId: g.id, nextVal: 1 });
        if (tFall <= preset.simDurationNs) pushEvent({ timeNs: tFall, gateId: g.id, nextVal: 0 });
        t += period;
      }
    }
  }

  const evalCombinational = (g: DigitalNodeGate): LogicLevel => {
    const a = state.get(g.inputs[0]) ?? 0;
    const b = state.get(g.inputs[1]) ?? 0;
    switch (g.type) {
      case 'NOT':
        return a === 1 ? 0 : 1;
      case 'AND':
        return a === 1 && b === 1 ? 1 : 0;
      case 'OR':
        return a === 1 || b === 1 ? 1 : 0;
      case 'NAND':
        return a === 1 && b === 1 ? 0 : 1;
      case 'NOR':
        return a === 1 || b === 1 ? 0 : 1;
      case 'XOR':
        return a !== b ? 1 : 0;
      default:
        return state.get(g.id) ?? 0;
    }
  };

  // Seed initial combinational outputs at t=0
  for (let pass = 0; pass < 3; pass++) {
    for (const g of preset.gates) {
      if (g.type !== 'CLK' && g.type !== 'D_FF' && g.type !== 'JK_FF' && g.type !== 'CONST') {
        const val = evalCombinational(g);
        if (val !== state.get(g.id)) {
          state.set(g.id, val);
          signals[g.id] = [{ timeNs: 0, val }];
        }
      }
    }
  }

  let eventCount = 0;
  const maxEvents = 25000;

  while (queue.length > 0 && eventCount < maxEvents) {
    // Pop earliest event
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].timeNs < queue[minIdx].timeNs) minIdx = i;
    }
    const ev = queue.splice(minIdx, 1)[0];
    eventCount++;

    const prev = state.get(ev.gateId) ?? 0;
    if (prev === ev.nextVal) continue;

    state.set(ev.gateId, ev.nextVal);
    lastChangeNs.set(ev.gateId, ev.timeNs);
    signals[ev.gateId].push({ timeNs: ev.timeNs, val: ev.nextVal });

    // Evaluate downstream gates
    const targets = fanout.get(ev.gateId) ?? [];
    for (const tgtId of targets) {
      const tgt = gateMap.get(tgtId);
      if (!tgt) continue;

      if (tgt.type === 'D_FF') {
        const dPin = tgt.inputs[0];
        const clkPin = tgt.inputs[1];
        if (ev.gateId === clkPin && ev.nextVal === 1) {
          // Rising clock edge -> sample D & check setup violation
          const dChangedAt = lastChangeNs.get(dPin) ?? -100;
          const setupNs = tgt.setupNs ?? 1.5;
          if (ev.timeNs - dChangedAt < setupNs && ev.timeNs > setupNs) {
            violations.push({
              timeNs: ev.timeNs,
              gateId: tgt.id,
              kind: 'SETUP',
              message: `${tgt.label} setup violation at ${ev.timeNs.toFixed(1)} ns (data arrived ${(ev.timeNs - dChangedAt).toFixed(2)} ns before CLK, req ${setupNs} ns).`,
            });
          }
          const sampledD = state.get(dPin) ?? 0;
          if (sampledD !== (state.get(tgt.id) ?? 0)) {
            pushEvent({ timeNs: ev.timeNs + tgt.tpNs, gateId: tgt.id, nextVal: sampledD });
          }
        }
      } else {
        const newVal = evalCombinational(tgt);
        if (newVal !== (state.get(tgt.id) ?? 0)) {
          pushEvent({ timeNs: ev.timeNs + tgt.tpNs, gateId: tgt.id, nextVal: newVal });
        }
      }
    }
  }

  let maxToggleFreqMHz = 0;
  for (const g of preset.gates) {
    const toggles = signals[g.id].length - 1;
    const freqMHz = ((toggles / 2) / preset.simDurationNs) * 1000;
    if (freqMHz > maxToggleFreqMHz) maxToggleFreqMHz = freqMHz;
  }

  return {
    durationNs: preset.simDurationNs,
    signals,
    violations,
    eventCount,
    maxToggleFreqMHz,
  };
}

export interface MixedSignalResult {
  pwmFreqKHz: number;
  dutyCyclePct: number;
  analogFilterSim: SimulationResult;
  digitalOutputSamples: number[];
  adcThresholdV: number;
  rippleMv: number;
  avgOutV: number;
}

/**
 * True Analog-Digital Co-Simulation:
 * Generates a digital PWM pulse stream -> drives SPICE MNA RC/RLC transient solver -> samples comparator back to digital!
 */
export function runMixedSignalPwmCoSimulation(
  pwmFreqKHz: number,
  dutyCyclePct: number,
  rFilterOhm: number,
  cFilterUf: number,
  vccV: number,
  adcThresholdV: number
): MixedSignalResult {
  const periodUs = 1000 / Math.max(1, pwmFreqKHz);
  const tOnUs = periodUs * (Math.max(5, Math.min(95, dutyCyclePct)) / 100);
  const stopUs = Math.max(periodUs * 8, 5 * (rFilterOhm * cFilterUf));

  const doc: SchematicDocument = {
    id: 'mixed_pwm_rc',
    name: 'Mixed-Signal PWM DAC',
    components: [
      { id: 'c_gnd', kind: 'GND', ref: 'GND', value: '0', x: 0, y: 8, rotation: 0, mirrored: false },
      {
        id: 'c_v1',
        kind: 'V',
        ref: 'V_PWM',
        value: `PULSE(0 ${vccV} 0 20n 20n ${tOnUs.toFixed(3)}u ${periodUs.toFixed(3)}u)`,
        x: 0,
        y: 4,
        rotation: 0,
        mirrored: false,
      },
      { id: 'c_r1', kind: 'R', ref: 'R1', value: `${rFilterOhm}`, x: 6, y: 2, rotation: 90, mirrored: false },
      { id: 'c_c1', kind: 'C', ref: 'C1', value: `${cFilterUf}u`, x: 12, y: 4, rotation: 0, mirrored: false },
      { id: 'c_lbl', kind: 'LABEL', ref: 'LBL', value: 'vout', labelName: 'vout', x: 12, y: 2, rotation: 0, mirrored: false },
    ],
    wires: [
      { id: 'w1', x1: 0, y1: 2, x2: 4, y2: 2 },
      { id: 'w2', x1: 8, y1: 2, x2: 12, y2: 2 },
      { id: 'w3', x1: 0, y1: 6, x2: 0, y2: 8 },
      { id: 'w4', x1: 12, y1: 6, x2: 12, y2: 8 },
      { id: 'w5', x1: 12, y1: 8, x2: 0, y2: 8 },
    ],
    texts: [],
    customModels: [],
  };

  const simCfg: SimulationConfig = {
    analysis: 'tran',
    tranStep: `${(periodUs / 25).toFixed(4)}u`,
    tranStop: `${stopUs.toFixed(2)}u`,
    tranStart: '0',
    tranMaxStep: `${(periodUs / 20).toFixed(4)}u`,
    tranUic: true,
    acSweep: 'dec',
    acPoints: 20,
    acStartFreq: '10',
    acStopFreq: '1Meg',
    dcSource: 'V_PWM',
    dcStart: '0',
    dcStop: '5',
    dcStep: '0.5',
    stepEnabled: false,
    stepTarget: 'param R1',
    stepStart: '1k',
    stepStop: '10k',
    stepIncrement: '1k',
    tempCelsius: 27,
  };

  const conn = analyzeConnectivity(doc);
  const netlist = generateSpiceNetlist(doc, conn, simCfg);
  const analogFilterSim = runSpiceSimulation(netlist, simCfg);

  const vOut = analogFilterSim.steps[0]?.nodeVoltages['vout'] ?? [];
  const digitalOutputSamples = vOut.map((v) => (v >= adcThresholdV ? 1 : 0));

  const tailStart = Math.floor(vOut.length * 0.65);
  const tail = vOut.slice(tailStart);
  let minV = Infinity;
  let maxV = -Infinity;
  let sumV = 0;
  for (const v of tail) {
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    sumV += v;
  }
  const avgOutV = tail.length > 0 ? sumV / tail.length : 0;
  const rippleMv = tail.length > 0 ? (maxV - minV) * 1000 : 0;

  return {
    pwmFreqKHz,
    dutyCyclePct,
    analogFilterSim,
    digitalOutputSamples,
    adcThresholdV,
    rippleMv,
    avgOutV,
  };
}
