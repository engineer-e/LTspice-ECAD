import React, { useMemo, useState } from 'react';
import { Activity, CheckCircle2, Play, ShieldCheck, Wrench } from 'lucide-react';
import {
  ConnectivityResult,
  SchematicDocument,
  SimulationConfig,
} from '../core/types';
import {
  computeReliabilityPhysics,
  MonteCarloResult,
  runMonteCarloAndSensitivity,
} from '../multiphysics/reliabilityEngine';
import {
  diagnoseCircuitFaults,
  FaultHypothesis,
  optimizeCircuitParameters,
  OptimizationResult,
  SynthesisResult,
  synthesizeCircuitFromSpec,
  TopologyGoal,
} from '../multiphysics/optimizerEngine';

interface ReliabilityAndOptWorkbenchProps {
  doc: SchematicDocument;
  connectivity: ConnectivityResult;
  simConfig: SimulationConfig;
  onCreateSchematicTab: (doc: SchematicDocument, simCfg: SimulationConfig) => void;
  onUpdateActiveDoc: (doc: SchematicDocument) => void;
}

export const ReliabilityAndOptWorkbench: React.FC<ReliabilityAndOptWorkbenchProps> = ({
  doc,
  connectivity,
  simConfig,
  onCreateSchematicTab,
  onUpdateActiveDoc,
}) => {
  const [subMode, setSubMode] = useState<'reliability' | 'optimizer'>('reliability');

  // Monte Carlo state
  const availableNodes = useMemo(
    () => connectivity.nets.filter((n) => !n.isGround).map((n) => n.name),
    [connectivity]
  );
  const [targetNode, setTargetNode] = useState(() => (availableNodes.includes('out') ? 'out' : availableNodes[0] ?? 'n1'));
  const [runs, setRuns] = useState(80);
  const [resTol, setResTol] = useState(5);
  const [capTol, setCapTol] = useState(10);
  const [dist, setDist] = useState<'gaussian' | 'uniform'>('gaussian');
  const [lsl, setLsl] = useState(1.0);
  const [usl, setUsl] = useState(10.0);
  const [mcResult, setMcResult] = useState<MonteCarloResult | null>(null);

  // Physics-of-failure inputs
  const [junctionTempC, setJunctionTempC] = useState(75);
  const [traceCurrentMa, setTraceCurrentMa] = useState(350);

  // Synthesis & Optimization state
  const [topology, setTopology] = useState<TopologyGoal>('voltage_divider');
  const [vInV, setVInV] = useState(12);
  const [targetOutV, setTargetOutV] = useState(3.3);
  const [cutoffHz, setCutoffHz] = useState(1500);
  const [synthResult, setSynthResult] = useState<SynthesisResult | null>(null);

  const [optTargetV, setOptTargetV] = useState(3.3);
  const [optSnapE24, setOptSnapE24] = useState(true);
  const [optResult, setOptResult] = useState<OptimizationResult | null>(null);

  // Fault diagnosis
  const [measuredV, setMeasuredV] = useState(0.05);
  const [faults, setFaults] = useState<FaultHypothesis[]>([]);

  const aging = useMemo(
    () => computeReliabilityPhysics(junctionTempC, traceCurrentMa, 0.35, 35, 0.7, 250000),
    [junctionTempC, traceCurrentMa]
  );

  const activeNode = availableNodes.includes(targetNode) ? targetNode : availableNodes[0] ?? 'out';

  const handleRunMc = () => {
    const res = runMonteCarloAndSensitivity(doc, connectivity, simConfig, {
      runs,
      resTolPct: resTol,
      capTolPct: capTol,
      indTolPct: capTol,
      srcTolPct: 1,
      distribution: dist,
      targetNode: activeNode,
      lsl,
      usl,
      seed: 42,
    });
    setMcResult(res);
  };

  const handleSynthesize = () => {
    const res = synthesizeCircuitFromSpec({
      topology,
      vInV,
      targetOutV,
      cutoffHz,
      maxPowerMw: 80,
      qFactor: 2.0,
    });
    setSynthResult(res);
  };

  const handleOptimize = () => {
    const passives = doc.components.filter((c) => c.kind === 'R').map((c) => c.ref).slice(0, 3);
    if (passives.length === 0) return;
    const res = optimizeCircuitParameters(doc, simConfig, passives, activeNode, optTargetV, optSnapE24);
    setOptResult(res);
  };

  const handleDiagnose = () => {
    const res = diagnoseCircuitFaults(doc, simConfig, { [activeNode]: measuredV });
    setFaults(res);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="h-10 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3 text-xs">
        <button
          onClick={() => setSubMode('reliability')}
          className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 ${subMode === 'reliability' ? 'bg-sky-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Phase 13: Monte Carlo, Sensitivity & Aging Physics
        </button>
        <button
          onClick={() => setSubMode('optimizer')}
          className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 ${subMode === 'optimizer' ? 'bg-sky-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
        >
          <Wrench className="w-3.5 h-3.5" />
          Phase 14: Auto-Synthesis, Optimizer & Fault Diagnosis
        </button>
      </div>

      {subMode === 'reliability' ? (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                SPICE Monte Carlo Setup
              </div>
              <div className="space-y-2">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-500">Target Node V(node)</span>
                  <select value={activeNode} onChange={(e) => setTargetNode(e.target.value)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono">
                    {availableNodes.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Trials (N)</span>
                    <input type="number" min="20" max="300" step="10" value={runs} onChange={(e) => setRuns(Math.min(300, Math.max(10, Number(e.target.value) || 80)))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Distribution</span>
                    <select value={dist} onChange={(e) => setDist(e.target.value as 'gaussian' | 'uniform')} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                      <option value="gaussian">Gaussian (3σ)</option>
                      <option value="uniform">Uniform (±Tol)</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">R Tol (±%)</span>
                    <input type="number" min="0" max="25" value={resTol} onChange={(e) => setResTol(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">C/L Tol (±%)</span>
                    <input type="number" min="0" max="30" value={capTol} onChange={(e) => setCapTol(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Spec LSL (V)</span>
                    <input type="number" step="0.5" value={lsl} onChange={(e) => setLsl(Number(e.target.value))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-500">Spec USL (V)</span>
                    <input type="number" step="0.5" value={usl} onChange={(e) => setUsl(Number(e.target.value))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
                  </label>
                </div>
                <button onClick={handleRunMc} className="w-full py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium flex items-center justify-center gap-1.5">
                  <Play className="w-3.5 h-3.5" /> Run Monte Carlo SPICE Sweep
                </button>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Arrhenius & Electromigration Physics
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">Junction Temp: <span className="font-mono">{junctionTempC}°C</span></span>
                <input type="range" min="25" max="150" value={junctionTempC} onChange={(e) => setJunctionTempC(Number(e.target.value))} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">Trace Current (mA): <span className="font-mono">{traceCurrentMa} mA</span></span>
                <input type="range" min="50" max="2000" step="50" value={traceCurrentMa} onChange={(e) => setTraceCurrentMa(Number(e.target.value))} />
              </label>
              <div className="bg-slate-100 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
                <div className="flex justify-between"><span>Arrhenius AF:</span><span className="text-amber-600 dark:text-amber-400 font-semibold">{aging.arrheniusAf.toFixed(2)}×</span></div>
                <div className="flex justify-between"><span>Derated MTTF:</span><span>{(aging.deratedMttfHours / 1000).toFixed(1)} khr</span></div>
                <div className="flex justify-between"><span>FIT Rate:</span><span>{aging.fitRatePerBillionHours.toFixed(0)} FIT</span></div>
                <div className="flex justify-between"><span>Cu J_density:</span><span>{aging.currentDensityAPerCm2.toFixed(0)} A/cm²</span></div>
              </div>
            </div>
          </aside>

          <div className="flex-1 p-4 overflow-y-auto space-y-4">
            {!mcResult ? (
              <div className="h-64 flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-800 rounded text-xs text-slate-500">
                <Activity className="w-8 h-8 mb-2 opacity-40" />
                Click <strong>Run Monte Carlo SPICE Sweep</strong> to sample {runs} tolerance trials on the active schematic.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-slate-500 text-[11px]">Mean V({mcResult.targetNode})</div>
                    <div className="font-mono text-base font-semibold mt-0.5">{mcResult.mean.toFixed(4)} V</div>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-slate-500 text-[11px]">Std Dev (σ)</div>
                    <div className="font-mono text-base font-semibold mt-0.5">{(mcResult.stdDev * 1000).toFixed(2)} mV</div>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-slate-500 text-[11px]">Worst-Case Range</div>
                    <div className="font-mono text-xs font-semibold mt-1">{mcResult.worstCaseLow.toFixed(3)} – {mcResult.worstCaseHigh.toFixed(3)} V</div>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-slate-500 text-[11px]">Spec Yield</div>
                    <div className={`font-mono text-base font-semibold mt-0.5 ${mcResult.yieldPct >= 95 ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {mcResult.yieldPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-slate-500 text-[11px]">Process Cpk</div>
                    <div className="font-mono text-base font-semibold mt-0.5 text-sky-600 dark:text-sky-400">{mcResult.cpk.toFixed(2)}</div>
                  </div>
                </div>

                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
                  <h3 className="text-xs font-semibold mb-2">Monte Carlo Distribution Histogram ({mcResult.runsCompleted} SPICE runs in {mcResult.elapsedMs.toFixed(1)} ms)</h3>
                  <svg viewBox="0 0 600 160" className="w-full h-44 bg-slate-950 rounded border border-slate-800">
                    {(() => {
                      const maxCnt = Math.max(1, ...mcResult.bins.map((b) => b.count));
                      const barW = 540 / mcResult.bins.length;
                      return mcResult.bins.map((b, i) => {
                        const h = (b.count / maxCnt) * 110;
                        const x = 30 + i * barW;
                        const y = 132 - h;
                        const inSpec = b.binCenter >= lsl && b.binCenter <= usl;
                        return (
                          <g key={i}>
                            <rect x={x + 2} y={y} width={barW - 4} height={h} fill={inSpec ? '#38bdf8' : '#fb7185'} rx={2} />
                            <text x={x + barW / 2} y={148} textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="IBM Plex Mono">
                              {b.binCenter.toFixed(2)}
                            </text>
                          </g>
                        );
                      });
                    })()}
                  </svg>
                </section>

                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
                  <h3 className="text-xs font-semibold mb-2">Normalized Parameter Sensitivity Ranking S_p^y</h3>
                  <table className="w-full text-xs font-mono">
                    <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left py-1">Component</th>
                        <th className="text-right py-1">Normalized S</th>
                        <th className="text-right py-1">Tolerance Contribution</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mcResult.sensitivities.map((s) => (
                        <tr key={s.ref} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-1 font-semibold">{s.ref}</td>
                          <td className="py-1 text-right">{s.normalizedSensitivity.toFixed(4)}</td>
                          <td className="py-1 text-right text-amber-600 dark:text-amber-400">±{s.impactPctPer10PctTol.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 p-4 overflow-y-auto grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          {/* Card 1: Auto-Synthesis */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3.5 space-y-3">
            <h3 className="font-semibold text-sm">1. Constraint-Based E24 Synthesis</h3>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Target Topology</span>
              <select value={topology} onChange={(e) => setTopology(e.target.value as TopologyGoal)} className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <option value="voltage_divider">Resistive Voltage Divider</option>
                <option value="rc_lowpass">1st-Order RC Low-Pass Filter</option>
                <option value="rlc_bandpass">2nd-Order Series RLC Bandpass</option>
                <option value="inverting_opamp">Inverting Op-Amp Gain Stage</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">V_in (V)</span>
                <input type="number" step="0.5" value={vInV} onChange={(e) => setVInV(Number(e.target.value) || 5)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">Target V_out (V)</span>
                <input type="number" step="0.1" value={targetOutV} onChange={(e) => setTargetOutV(Number(e.target.value) || 3.3)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
              </label>
              <label className="flex flex-col gap-1 col-span-2">
                <span className="text-slate-500">Cutoff / Center Freq (Hz)</span>
                <input type="number" step="100" value={cutoffHz} onChange={(e) => setCutoffHz(Number(e.target.value) || 1000)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
              </label>
            </div>
            <button onClick={handleSynthesize} className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium">
              Synthesize E24 Circuit & Verify
            </button>
            {synthResult && (
              <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {synthResult.achievedSpecLabel}
                </div>
                <div className="space-y-0.5 font-mono text-[11px]">
                  {synthResult.bom.map((b) => (
                    <div key={b.ref} className="flex justify-between"><span>{b.ref} ({b.role})</span><span>{b.value}</span></div>
                  ))}
                </div>
                <button
                  onClick={() => onCreateSchematicTab(synthResult.document, synthResult.simConfig)}
                  className="w-full py-1.5 rounded border border-sky-500 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 font-medium"
                >
                  Open Synthesized Schematic in New Tab
                </button>
              </div>
            )}
          </section>

          {/* Card 2: Parameter Optimizer */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3.5 space-y-3">
            <h3 className="font-semibold text-sm">2. SPICE-in-the-Loop Parameter Optimizer</h3>
            <p className="text-[11px] text-slate-500">
              Automatically tunes resistors on active sheet <strong>{doc.name}</strong> via Pattern Search so V({activeNode}) hits target.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">Target Node</span>
                <select value={activeNode} onChange={(e) => setTargetNode(e.target.value)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono">
                  {availableNodes.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-slate-500">Goal Voltage (V)</span>
                <input type="number" step="0.1" value={optTargetV} onChange={(e) => setOptTargetV(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
              </label>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={optSnapE24} onChange={(e) => setOptSnapE24(e.target.checked)} />
              <span>Snap optimized resistors to standard E24 series</span>
            </label>
            <button onClick={handleOptimize} className="w-full py-1.5 rounded bg-violet-600 hover:bg-violet-700 text-white font-medium">
              Optimize Active Sheet Resistors
            </button>
            {optResult && (
              <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-mono text-[11px]">
                  V({optResult.targetNode}): {optResult.initialValue.toFixed(3)}V → <strong className="text-emerald-600 dark:text-emerald-400">{optResult.finalValue.toFixed(4)}V</strong>
                </div>
                <div className="font-mono text-[11px] space-y-0.5">
                  {Object.entries(optResult.optimizedParams).map(([k, v]) => (
                    <div key={k} className="flex justify-between"><span>{k}:</span><span>{v}Ω</span></div>
                  ))}
                </div>
                <button
                  onClick={() => onUpdateActiveDoc(optResult.updatedDoc)}
                  className="w-full py-1.5 rounded border border-violet-500 text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/30 font-medium"
                >
                  Apply Tuned Values to Active Schematic
                </button>
              </div>
            )}
          </section>

          {/* Card 3: Fault Diagnosis */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3.5 space-y-3">
            <h3 className="font-semibold text-sm">3. Fault Localization & Diagnosis</h3>
            <p className="text-[11px] text-slate-500">
              Enter measured bench voltage at V({activeNode}); engine injects OPEN/SHORT/DRIFT defects into SPICE to rank root causes.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Measured Bench V({activeNode}) [V]</span>
              <input type="number" step="0.1" value={measuredV} onChange={(e) => setMeasuredV(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <button onClick={handleDiagnose} className="w-full py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium">
              Diagnose Fault Candidates
            </button>
            {faults.length > 0 && (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {faults.map((f, idx) => (
                  <div key={idx} className="p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono">
                    <div>
                      <span className="font-semibold">{f.componentRef}</span> · {f.faultMode}
                      <div className="text-[10px] text-slate-500">ΔV_err = {f.scoreErrorV.toFixed(3)} V</div>
                    </div>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">{f.confidencePct.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
