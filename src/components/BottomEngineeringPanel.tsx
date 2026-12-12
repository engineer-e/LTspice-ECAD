import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Play,
  Plus,
  XCircle,
} from 'lucide-react';
import { BUILTIN_SPICE_MODELS, parseSpiceModelCard } from '../components_lib/models';
import { formatEngineeringValue } from '../core/units';
import {
  ConnectivityResult,
  DiagnosticMessage,
  SimulationResult,
  SpiceModelCard,
} from '../core/types';
import { BenchmarkCaseResult, runValidationBenchmarks } from '../examples/validationSuite';

export type EngineeringTab =
  | 'log'
  | 'netlist'
  | 'op'
  | 'models'
  | 'benchmarks'
  | 'reference';

interface Props {
  activeTab: EngineeringTab;
  onChangeTab: (tab: EngineeringTab) => void;
  netlist: string;
  connectivity: ConnectivityResult;
  simResult: SimulationResult | null;
  customModelLines: string[];
  onAddCustomModelLine: (line: string) => void;
  onRemoveCustomModelLine: (idx: number) => void;
  onRunCustomNetlist: (rawNetlist: string) => void;
}

export const BottomEngineeringPanel: React.FC<Props> = ({
  activeTab,
  onChangeTab,
  netlist,
  connectivity,
  simResult,
  customModelLines,
  onAddCustomModelLine,
  onRemoveCustomModelLine,
  onRunCustomNetlist,
}) => {
  const [customNetlistDraft, setCustomNetlistDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [newModelLine, setNewModelLine] = useState(
    '.model D_FAST D(IS=1e-12 RS=0.2 N=1.2 CJO=2p BV=50)'
  );
  const [modelSearch, setModelSearch] = useState('');
  const [benchmarks, setBenchmarks] = useState<BenchmarkCaseResult[] | null>(null);

  const allDiagnostics: DiagnosticMessage[] = useMemo(() => {
    const merged = [...connectivity.diagnostics, ...(simResult?.diagnostics ?? [])];
    const seen = new Set<string>();
    return merged.filter((d) => {
      const k = `${d.severity}:${d.message}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [connectivity.diagnostics, simResult?.diagnostics]);

  const displayedNetlist = customNetlistDraft ?? netlist;

  const handleCopyNetlist = () => {
    navigator.clipboard.writeText(displayedNetlist);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownloadCir = () => {
    const blob = new Blob([displayedNetlist], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'circuit.cir';
    a.click();
    URL.revokeObjectURL(url);
  };

  const parsedCustomModels = useMemo(() => {
    const list: Array<{ idx: number; raw: string; parsed: SpiceModelCard | null }> = [];
    customModelLines.forEach((raw, idx) => {
      list.push({ idx, raw, parsed: parseSpiceModelCard(raw) });
    });
    return list;
  }, [customModelLines]);

  const filteredBuiltinModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return Object.values(BUILTIN_SPICE_MODELS).filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.type.toLowerCase().includes(q) ||
        (m.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [modelSearch]);

  const opVoltages = simResult?.steps[0]?.opVoltages ?? {};
  const opCurrents = simResult?.steps[0]?.opCurrents ?? {};

  return (
    <div className="h-full flex flex-col bg-white dark:bg-[#0E131E] text-slate-800 dark:text-slate-200 overflow-hidden">
      {/* Sub-tabs */}
      <div className="flex items-center justify-between px-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1">
          {[
            { id: 'log', label: `Log & Diagnostics (${allDiagnostics.length})` },
            { id: 'netlist', label: 'SPICE Netlist' },
            { id: 'op', label: 'DC Operating Point' },
            { id: 'models', label: 'Models & Libraries' },
            { id: 'benchmarks', label: 'Validation Suite' },
            { id: 'reference', label: 'Compatibility & Shortcuts' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => onChangeTab(t.id as EngineeringTab)}
              className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === t.id
                  ? 'border-sky-600 text-sky-700 dark:text-sky-400 bg-white dark:bg-[#0E131E]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {simResult && (
          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 hidden sm:flex items-center gap-3 shrink-0">
            <span>Nodes: {simResult.stats.nodes}</span>
            <span>Elements: {simResult.stats.elements}</span>
            <span>NR Iters: {simResult.stats.iterations}</span>
            <span>{simResult.elapsedMs} ms</span>
          </div>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 text-xs">
        {activeTab === 'log' && (
          <div className="space-y-3">
            {allDiagnostics.length > 0 && (
              <div className="space-y-1.5">
                {allDiagnostics.map((d) => (
                  <div
                    key={d.id}
                    className={`flex items-start gap-2 px-3 py-2 rounded border ${
                      d.severity === 'error'
                        ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        : d.severity === 'warning'
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                        : 'bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                    }`}
                  >
                    {d.severity === 'error' ? (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-semibold uppercase text-[10px] mr-2">[{d.source}]</span>
                      <span>{d.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="font-mono text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded p-3 space-y-1 text-slate-700 dark:text-slate-300">
              {simResult ? (
                simResult.logs.map((line, i) => <div key={i}>{line}</div>)
              ) : (
                <div className="text-slate-400">
                  Connectivity check complete: {connectivity.nets.length} nets detected. Press F5 or click Run to execute SPICE solver.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'netlist' && (
          <div className="h-full flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {customNetlistDraft !== null
                    ? 'Editing custom SPICE netlist override'
                    : 'Auto-generated from schematic connectivity'}
                </span>
                {customNetlistDraft !== null && (
                  <button
                    onClick={() => setCustomNetlistDraft(null)}
                    className="text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Sync back to schematic
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onRunCustomNetlist(displayedNetlist)}
                  className="flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-medium"
                >
                  <Play className="w-3 h-3" />
                  Run Netlist
                </button>
                <button
                  onClick={handleCopyNetlist}
                  className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <Copy className="w-3 h-3" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={handleDownloadCir}
                  className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <Download className="w-3 h-3" />
                  Export .cir
                </button>
              </div>
            </div>
            <textarea
              value={displayedNetlist}
              onChange={(e) => setCustomNetlistDraft(e.target.value)}
              spellCheck={false}
              className="flex-1 min-h-[140px] w-full p-3 font-mono text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-800 dark:text-cyan-200 focus:outline-none focus:border-sky-500 resize-none"
            />
          </div>
        )}

        {activeTab === 'op' && (
          <div>
            {!simResult ? (
              <p className="text-slate-500 py-4">Run any simulation to compute the DC Operating Point (.op) table.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 font-semibold">
                    Node Voltages (relative to GND)
                  </div>
                  <table className="w-full text-left font-mono-tabular">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {Object.entries(opVoltages).map(([node, val]) => (
                        <tr key={node} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                          <td className="px-3 py-1.5 text-sky-700 dark:text-sky-400">V({node})</td>
                          <td className="px-3 py-1.5 text-right">{formatEngineeringValue(val, 'V', 5)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 font-semibold">
                    Element Branch Currents
                  </div>
                  <table className="w-full text-left font-mono-tabular">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {Object.entries(opCurrents).map(([ref, val]) => (
                        <tr key={ref} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                          <td className="px-3 py-1.5 text-amber-700 dark:text-amber-400">I({ref})</td>
                          <td className="px-3 py-1.5 text-right">{formatEngineeringValue(val, 'A', 5)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'models' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newModelLine}
                onChange={(e) => setNewModelLine(e.target.value)}
                placeholder=".model MyDiode D(IS=1e-14 RS=0.5 N=1.5 BV=100)"
                className="flex-1 px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              />
              <button
                onClick={() => {
                  if (newModelLine.trim()) onAddCustomModelLine(newModelLine.trim());
                }}
                className="flex items-center gap-1 px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Custom .model / .subckt
              </button>
            </div>

            {parsedCustomModels.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded p-2.5 space-y-1.5">
                <div className="font-semibold text-slate-700 dark:text-slate-300">Project Custom Models</div>
                {parsedCustomModels.map((item) => (
                  <div key={item.idx} className="flex items-center justify-between gap-2 font-mono text-[11px] bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded">
                    <span className="truncate">{item.raw}</span>
                    <button
                      onClick={() => onRemoveCustomModelLine(item.idx)}
                      className="text-rose-500 hover:text-rose-400 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Built-In Semiconductor & Device Models ({filteredBuiltinModels.length})
                </span>
                <input
                  type="text"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="Filter models..."
                  className="px-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-xs"
                />
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">Model</th>
                      <th className="px-3 py-1.5">Type</th>
                      <th className="px-3 py-1.5">Description</th>
                      <th className="px-3 py-1.5">Key SPICE Parameters</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[11px]">
                    {filteredBuiltinModels.map((m) => (
                      <tr key={m.name} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                        <td className="px-3 py-1.5 font-mono font-semibold text-sky-700 dark:text-sky-400">{m.name}</td>
                        <td className="px-3 py-1.5 font-mono">{m.type}</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">{m.description}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-500 truncate max-w-xs">
                          {Object.entries(m.params)
                            .slice(0, 5)
                            .map(([k, v]) => `${k}=${v}`)
                            .join(' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'benchmarks' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-slate-600 dark:text-slate-400">
                Executes live MNA SPICE simulations on reference circuits and verifies numerical accuracy against analytical physics equations.
              </p>
              <button
                onClick={() => setBenchmarks(runValidationBenchmarks())}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium shrink-0"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                Run All Validation Tests
              </button>
            </div>

            {benchmarks && (
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                <table className="w-full text-left font-mono-tabular">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">Test Circuit</th>
                      <th className="px-3 py-1.5">Analysis</th>
                      <th className="px-3 py-1.5">Analytical</th>
                      <th className="px-3 py-1.5">Simulated</th>
                      <th className="px-3 py-1.5">Error</th>
                      <th className="px-3 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {benchmarks.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-1.5 font-sans font-medium">{b.name}</td>
                        <td className="px-3 py-1.5">{b.analysis}</td>
                        <td className="px-3 py-1.5">{b.theoretical}</td>
                        <td className="px-3 py-1.5">{b.simulated}</td>
                        <td className="px-3 py-1.5">{b.errorPercent.toFixed(3)}%</td>
                        <td className="px-3 py-1.5">
                          {b.passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                              <XCircle className="w-3.5 h-3.5" /> FAIL
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'reference' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-slate-200 dark:border-slate-800 rounded p-3 space-y-2">
              <h4 className="font-semibold text-slate-900 dark:text-slate-100">Keyboard Shortcuts (LTspice-Aligned)</h4>
              <div className="grid grid-cols-2 gap-y-1 text-[11px] font-mono">
                <span className="text-sky-600 dark:text-sky-400">F2</span><span>Component Library</span>
                <span className="text-sky-600 dark:text-sky-400">F3 / W</span><span>Draw Wire (Space flips bend)</span>
                <span className="text-sky-600 dark:text-sky-400">F4 / L</span><span>Place Net Label</span>
                <span className="text-sky-600 dark:text-sky-400">G</span><span>Place Ground (Node 0)</span>
                <span className="text-sky-600 dark:text-sky-400">F5</span><span>Run SPICE Simulation</span>
                <span className="text-sky-600 dark:text-sky-400">R / Ctrl+R</span><span>Rotate Component 90°</span>
                <span className="text-sky-600 dark:text-sky-400">M / Ctrl+E</span><span>Mirror Component</span>
                <span className="text-sky-600 dark:text-sky-400">Ctrl+D</span><span>Duplicate Selection</span>
                <span className="text-sky-600 dark:text-sky-400">Ctrl+Z / Y</span><span>Undo / Redo</span>
                <span className="text-sky-600 dark:text-sky-400">Del</span><span>Delete Selected</span>
                <span className="text-sky-600 dark:text-sky-400">P</span><span>Voltage / Current Probe</span>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded p-3 space-y-2">
              <h4 className="font-semibold text-slate-900 dark:text-slate-100">SPICE Capability & Compatibility Matrix</h4>
              <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                <li><strong>Full Native Parity:</strong> MNA DC OP (.op), DC Sweep (.dc), AC Small-Signal Bode (.ac dec/oct/lin), Adaptive Transient (.tran with Trapezoidal/Backward Euler & breakpoint alignment), Parameter/Temp Sweeps (.step, .temp).</li>
                <li><strong>Device Physics:</strong> Shockley Diode + Rs + Zener BV + Cj, Ebers-Moll/Gummel-Poon BJT, Level-1 MOSFET with smooth subthreshold + Cgs/Cgd, JFET, GBW Rail-Clamped Op-Amp, Controlled E/G/F/H, Behavioral B-sources, Ideal Transformer, Voltage Switch.</li>
                <li><strong>Partial / Subset:</strong> .subckt expansion & standard .model parameters supported; proprietary LTspice binary .raw/.asc files are exported/imported via VoltForge JSON & standard SPICE .cir netlists (native LTspice binary .raw is not claimed).</li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
