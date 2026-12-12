import { SimulationConfig } from '../core/types';
import { runSpiceSimulation } from '../spice/solver';
import { refSolveDiodeSeriesResistor } from '../verification/independentReference';

export interface BenchmarkCaseResult {
  id: string;
  name: string;
  analysis: string;
  theoretical: string;
  simulated: string;
  errorPercent: number;
  passed: boolean;
  elapsedMs: number;
}

const DEFAULT_CFG: SimulationConfig = {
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

export function runValidationBenchmarks(): BenchmarkCaseResult[] {
  const results: BenchmarkCaseResult[] = [];

  // 1. Voltage Divider DC OP
  {
    const net = `* Voltage Divider\nV1 in 0 10\nR1 in out 1k\nR2 out 0 2k\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...DEFAULT_CFG, analysis: 'op' });
    const vOut = res.steps[0]?.opVoltages['out'] ?? 0;
    const expected = (10 * 2000) / 3000;
    const err = (Math.abs(vOut - expected) / expected) * 100;
    results.push({
      id: 'bench_vdiv',
      name: 'Voltage Divider DC Operating Point',
      analysis: '.op',
      theoretical: `${expected.toFixed(4)} V`,
      simulated: `${vOut.toFixed(4)} V`,
      errorPercent: err,
      passed: res.success && err < 0.01,
      elapsedMs: res.elapsedMs,
    });
  }

  // 2. RC Low-Pass Filter -3dB Cutoff Frequency (AC)
  {
    const R = 1000;
    const C = 159.155e-9;
    const fcTheory = 1 / (2 * Math.PI * R * C); // ~1000 Hz
    const net = `* RC AC\nV1 in 0 AC 1\nR1 in out 1k\nC1 out 0 159.155n\n.ac dec 80 10 100k\n.end`;
    const res = runSpiceSimulation(net, {
      ...DEFAULT_CFG,
      analysis: 'ac',
      acSweep: 'dec',
      acPoints: 80,
      acStartFreq: '10',
      acStopFreq: '100k',
    });
    const freqs = res.steps[0]?.xValues ?? [];
    const acOut = res.steps[0]?.acNodeVoltages?.['out'] ?? [];
    let fcSim = 0;
    for (let i = 1; i < freqs.length; i++) {
      const db0 = 20 * Math.log10(Math.hypot(acOut[i - 1].re, acOut[i - 1].im));
      const db1 = 20 * Math.log10(Math.hypot(acOut[i].re, acOut[i].im));
      if (db0 >= -3.0103 && db1 <= -3.0103) {
        const frac = (-3.0103 - db0) / (db1 - db0);
        fcSim = freqs[i - 1] + frac * (freqs[i] - freqs[i - 1]);
        break;
      }
    }
    const err = (Math.abs(fcSim - fcTheory) / fcTheory) * 100;
    results.push({
      id: 'bench_rc_ac',
      name: 'RC Low-Pass -3dB Cutoff (AC)',
      analysis: '.ac dec',
      theoretical: `${fcTheory.toFixed(1)} Hz`,
      simulated: `${fcSim.toFixed(1)} Hz`,
      errorPercent: err,
      passed: res.success && err < 0.5,
      elapsedMs: res.elapsedMs,
    });
  }

  // 3. RC Step Response at t = tau (Transient)
  {
    const net = `* RC Transient\nV1 in 0 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 0 3m 0 10u uic\n.end`;
    const res = runSpiceSimulation(net, {
      ...DEFAULT_CFG,
      analysis: 'tran',
      tranStop: '3m',
      tranMaxStep: '10u',
      tranUic: true,
    });
    const xs = res.steps[0]?.xValues ?? [];
    const vs = res.steps[0]?.nodeVoltages['out'] ?? [];
    const tau = 1e-3;
    let vAtTau = 0;
    for (let i = 1; i < xs.length; i++) {
      if (xs[i - 1] <= tau && xs[i] >= tau) {
        const f = (tau - xs[i - 1]) / (xs[i] - xs[i - 1]);
        vAtTau = vs[i - 1] + f * (vs[i] - vs[i - 1]);
        break;
      }
    }
    const expected = 5 * (1 - Math.exp(-1)); // 3.1606 V
    const err = (Math.abs(vAtTau - expected) / expected) * 100;
    results.push({
      id: 'bench_rc_tran',
      name: 'RC Step Response V(τ) = V0(1-1/e)',
      analysis: '.tran',
      theoretical: `${expected.toFixed(4)} V`,
      simulated: `${vAtTau.toFixed(4)} V`,
      errorPercent: err,
      passed: res.success && err < 0.5,
      elapsedMs: res.elapsedMs,
    });
  }

  // 4. RLC Resonance Peak Frequency (AC)
  {
    const L = 1e-3;
    const C = 100e-9;
    const f0Theory = 1 / (2 * Math.PI * Math.sqrt(L * C)); // 15915.49 Hz
    const net = `* RLC AC\nV1 in 0 AC 1\nR1 in n1 10\nL1 n1 out 1m\nC1 out 0 100n\n.ac dec 120 1k 100k\n.end`;
    const res = runSpiceSimulation(net, {
      ...DEFAULT_CFG,
      analysis: 'ac',
      acSweep: 'dec',
      acPoints: 120,
      acStartFreq: '1k',
      acStopFreq: '100k',
    });
    const freqs = res.steps[0]?.xValues ?? [];
    const acOut = res.steps[0]?.acNodeVoltages?.['out'] ?? [];
    let maxMag = -1;
    let fPeak = 0;
    for (let i = 0; i < freqs.length; i++) {
      const m = Math.hypot(acOut[i].re, acOut[i].im);
      if (m > maxMag) {
        maxMag = m;
        fPeak = freqs[i];
      }
    }
    const err = (Math.abs(fPeak - f0Theory) / f0Theory) * 100;
    results.push({
      id: 'bench_rlc',
      name: 'RLC Series Resonance Peak Frequency',
      analysis: '.ac dec',
      theoretical: `${f0Theory.toFixed(0)} Hz`,
      simulated: `${fPeak.toFixed(0)} Hz`,
      errorPercent: err,
      passed: res.success && err < 2.0,
      elapsedMs: res.elapsedMs,
    });
  }

  // 5. Inverting Op-Amp Gain (-Rf / Rin)
  {
    const net = `* OpAmp Inv\nV1 in 0 1\nRin in inv 1k\nRf inv out 4.7k\nXU1 0 inv out OPAMP_IDEAL\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...DEFAULT_CFG, analysis: 'op' });
    const vOut = res.steps[0]?.opVoltages['out'] ?? 0;
    const expected = -4.7;
    const err = (Math.abs(vOut - expected) / Math.abs(expected)) * 100;
    results.push({
      id: 'bench_opamp',
      name: 'Inverting Op-Amp Closed-Loop Gain',
      analysis: '.op',
      theoretical: `${expected.toFixed(4)} V`,
      simulated: `${vOut.toFixed(4)} V`,
      errorPercent: err,
      passed: res.success && err < 0.2,
      elapsedMs: res.elapsedMs,
    });
  }

  // 6. Diode Shockley Operating Point (1N4148 @ ~9.3mA)
  {
    const net = `* Diode\nV1 in 0 10\nR1 in d 1k\nD1 d 0 1N4148\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...DEFAULT_CFG, analysis: 'op' });
    const vd = res.steps[0]?.opVoltages['d'] ?? 0;
    const vdTheory = refSolveDiodeSeriesResistor({
      vSupply: 10,
      rSeries: 1000,
      is: 2.52e-9,
      n: 1.752,
      rs: 0.568,
      eg: 1.11,
      tempC: 27,
    }).vd;
    const err = (Math.abs(vd - vdTheory) / vdTheory) * 100;
    results.push({
      id: 'bench_diode',
      name: '1N4148 Shockley Diode Forward Drop',
      analysis: '.op',
      theoretical: `${vdTheory.toFixed(4)} V`,
      simulated: `${vd.toFixed(4)} V`,
      errorPercent: err,
      passed: res.success && err < 0.1,
      elapsedMs: res.elapsedMs,
    });
  }

  // 7. 5.1V Zener Regulator Clamp
  {
    const net = `* Zener\nV1 in 0 12\nR1 in vreg 220\nD1 0 vreg BZX84C5V1\n.op\n.end`;
    const res = runSpiceSimulation(net, { ...DEFAULT_CFG, analysis: 'op' });
    const vreg = res.steps[0]?.opVoltages['vreg'] ?? 0;
    const expected = -refSolveDiodeSeriesResistor({
      vSupply: -12,
      rSeries: 220,
      is: 1e-11,
      n: 1.5,
      rs: 1.2,
      bv: 5.1,
      ibv: 5e-3,
      tempC: 27,
    }).vd;
    const err = (Math.abs(vreg - expected) / expected) * 100;
    results.push({
      id: 'bench_zener',
      name: 'BZX84C5V1 Zener Regulation Clamp',
      analysis: '.op',
      theoretical: `${expected.toFixed(4)} V`,
      simulated: `${vreg.toFixed(4)} V`,
      errorPercent: err,
      passed: res.success && err < 0.05,
      elapsedMs: res.elapsedMs,
    });
  }

  return results;
}
