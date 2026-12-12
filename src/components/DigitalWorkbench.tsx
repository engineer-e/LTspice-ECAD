import React, { useMemo, useState } from 'react';
import { AlertCircle, Binary, CheckCircle2, Play } from 'lucide-react';
import {
  DIGITAL_PRESETS,
  DigitalWavePoint,
  runEventDrivenDigitalSimulation,
  runMixedSignalPwmCoSimulation,
} from '../multiphysics/digitalEngine';

export const DigitalWorkbench: React.FC = () => {
  const [presetId, setPresetId] = useState(DIGITAL_PRESETS[0].id);
  const [pwmFreqKHz, setPwmFreqKHz] = useState(20);
  const [dutyPct, setDutyPct] = useState(45);
  const [rOhm, setROhm] = useState(1000);
  const [cUf, setCUf] = useState(0.47);
  const [threshV, setThreshV] = useState(2.2);

  const preset = useMemo(
    () => DIGITAL_PRESETS.find((p) => p.id === presetId) ?? DIGITAL_PRESETS[0],
    [presetId]
  );

  const digResult = useMemo(() => runEventDrivenDigitalSimulation(preset), [preset]);
  const mixedResult = useMemo(
    () => runMixedSignalPwmCoSimulation(pwmFreqKHz, dutyPct, rOhm, cUf, 5.0, threshV),
    [pwmFreqKHz, dutyPct, rOhm, cUf, threshV]
  );

  const buildDigitalStepPath = (pts: DigitalWavePoint[], durationNs: number, rowTop: number, rowH: number) => {
    const w = 680;
    const x0 = 85;
    const spanW = w - x0 - 15;
    const yHigh = rowTop + 4;
    const yLow = rowTop + rowH - 4;
    if (!pts || pts.length === 0) return '';
    let d = `M${x0},${pts[0].val === 1 ? yHigh : yLow}`;
    let prevY = pts[0].val === 1 ? yHigh : yLow;
    for (let i = 1; i < pts.length; i++) {
      const x = x0 + (pts[i].timeNs / durationNs) * spanW;
      const ny = pts[i].val === 1 ? yHigh : yLow;
      d += ` L${x.toFixed(1)},${prevY} L${x.toFixed(1)},${ny}`;
      prevY = ny;
    }
    d += ` L${x0 + spanW},${prevY}`;
    return d;
  };

  // Mixed-signal analog curve path
  const mixedStep = mixedResult.analogFilterSim.steps[0];
  const mixedTime = mixedStep?.xValues ?? [];
  const mixedVout = mixedStep?.nodeVoltages['vout'] ?? [];
  const analogPath = useMemo(() => {
    if (mixedTime.length === 0 || mixedVout.length === 0) return '';
    const tMax = Math.max(1e-9, mixedTime[mixedTime.length - 1]);
    return mixedTime
      .map((t, idx) => {
        const x = 35 + (t / tMax) * 620;
        const y = 145 - (Math.max(0, Math.min(5.2, mixedVout[idx] ?? 0)) / 5.2) * 120;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [mixedTime, mixedVout]);

  const rowH = 28;
  const svgH = Math.max(140, preset.watchSignals.length * rowH + 26);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Binary className="w-3.5 h-3.5 text-emerald-500" />
            Event-Driven Digital Circuits
          </div>
          <div className="space-y-1.5">
            {DIGITAL_PRESETS.map((p) => (
              <button
                key={p.id}
                onClick={() => setPresetId(p.id)}
                className={`w-full text-left p-2 rounded border transition ${
                  presetId === p.id
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="font-semibold">{p.name}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{p.description}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            Timing Verification ({digResult.violations.length})
          </div>
          {digResult.violations.length === 0 ? (
            <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              All D-FF setup/hold constraints met.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {digResult.violations.slice(0, 5).map((v, idx) => (
                <div key={idx} className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px]">
                  <div className="font-semibold flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> {v.kind} VIOLATION
                  </div>
                  <div className="mt-0.5">{v.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Play className="w-3.5 h-3.5 text-sky-500" />
            Mixed-Signal PWM → SPICE Bridge
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">PWM Frequency (kHz): <span className="font-mono">{pwmFreqKHz}</span></span>
            <input type="range" min="2" max="100" value={pwmFreqKHz} onChange={(e) => setPwmFreqKHz(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">Duty Cycle: <span className="font-mono">{dutyPct}%</span></span>
            <input type="range" min="10" max="90" step="5" value={dutyPct} onChange={(e) => setDutyPct(Number(e.target.value))} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Filter R (Ω)</span>
              <input type="number" step="100" min="100" value={rOhm} onChange={(e) => setROhm(Math.max(100, Number(e.target.value) || 1000))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Filter C (µF)</span>
              <input type="number" step="0.1" min="0.05" value={cUf} onChange={(e) => setCUf(Math.max(0.05, Number(e.target.value) || 0.47))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">Comparator V_th: <span className="font-mono">{threshV.toFixed(1)} V</span></span>
            <input type="range" min="0.5" max="4.5" step="0.1" value={threshV} onChange={(e) => setThreshV(Number(e.target.value))} />
          </label>
        </div>
      </aside>

      <div className="flex-1 p-4 overflow-y-auto space-y-4">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-xs font-semibold">Event-Driven Digital Logic Timing Diagram ({preset.name})</h3>
              <p className="text-[11px] text-slate-500">
                Discrete event queue: {digResult.eventCount} transitions simulated over {digResult.durationNs} ns (f_max = {digResult.maxToggleFreqMHz.toFixed(1)} MHz)
              </p>
            </div>
          </div>
          <svg viewBox={`0 0 680 ${svgH}`} className="w-full bg-slate-950 rounded border border-slate-800">
            {preset.watchSignals.map((sigId, idx) => {
              const top = 12 + idx * rowH;
              const pts = digResult.signals[sigId] ?? [];
              const path = buildDigitalStepPath(pts, digResult.durationNs, top, rowH);
              const color = sigId === 'CLK' ? '#f59e0b' : idx % 2 === 0 ? '#34d399' : '#38bdf8';
              return (
                <g key={sigId}>
                  <line x1={80} y1={top + rowH} x2={668} y2={top + rowH} stroke="rgba(148,163,184,0.12)" />
                  <text x={10} y={top + rowH / 2 + 4} fill="#cbd5e1" fontSize="11" fontFamily="IBM Plex Mono, monospace">
                    {sigId}
                  </text>
                  <path d={path} fill="none" stroke={color} strokeWidth="1.7" />
                </g>
              );
            })}
            {digResult.violations.slice(0, 6).map((v, i) => {
              const x = 85 + (v.timeNs / digResult.durationNs) * (680 - 100);
              return <line key={i} x1={x} y1={8} x2={x} y2={svgH - 12} stroke="#fb7185" strokeDasharray="3 2" strokeWidth="1.2" />;
            })}
          </svg>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold">Mixed-Signal Digital PWM → SPICE MNA Analog RC Filter Co-Simulation</h3>
              <p className="text-[11px] text-slate-500">
                Real SPICE transient solve of 0–5V PWM stream through {rOhm}Ω / {cUf}µF reconstruction filter
              </p>
            </div>
            <div className="flex gap-4 font-mono text-xs">
              <div>Ideal DC: <span className="text-slate-400">{((5 * dutyPct) / 100).toFixed(2)} V</span></div>
              <div>SPICE Avg: <span className="text-sky-600 dark:text-sky-400 font-semibold">{mixedResult.avgOutV.toFixed(3)} V</span></div>
              <div>Ripple: <span className="text-amber-600 dark:text-amber-400 font-semibold">{mixedResult.rippleMv.toFixed(1)} mV</span></div>
            </div>
          </div>
          <svg viewBox="0 0 680 165" className="w-full h-44 bg-slate-950 rounded border border-slate-800">
            <line
              x1={35}
              y1={145 - (threshV / 5.2) * 120}
              x2={655}
              y2={145 - (threshV / 5.2) * 120}
              stroke="#fb7185"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
            <text x={42} y={140 - (threshV / 5.2) * 120} fill="#fb7185" fontSize="10" fontFamily="IBM Plex Mono">
              Comparator Vth={threshV.toFixed(1)}V (Logic={mixedResult.digitalOutputSamples[mixedResult.digitalOutputSamples.length - 1] ?? 0})
            </text>
            <path d={analogPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
          </svg>
        </section>
      </div>
    </div>
  );
};
