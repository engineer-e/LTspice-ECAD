import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  Network,
  Play,
  XCircle,
} from 'lucide-react';
import {
  ConnectivityResult,
  SchematicDocument,
  SimulationConfig,
  SimulationResult,
} from '../core/types';
import {
  buildUniversalEngineeringGraph,
  EngineeringNode,
  exportGraphSpreadsheetCsv,
} from '../multiphysics/graphEngine';
import {
  exportResearchCampaignMarkdown,
  parseScientificDocument,
  ResearchCampaign,
  runAutomatedResearchCampaign,
  SAMPLE_SCIENTIFIC_NOTEBOOK,
} from '../multiphysics/researchEngine';
import { SemiconductorMaterialId } from '../multiphysics/tcadEngine';

interface GraphAndResearchWorkbenchProps {
  doc: SchematicDocument;
  connectivity: ConnectivityResult;
  simConfig: SimulationConfig;
  simResult: SimulationResult | null;
}

export const GraphAndResearchWorkbench: React.FC<GraphAndResearchWorkbenchProps> = ({
  doc,
  connectivity,
  simConfig,
  simResult,
}) => {
  const [subTab, setSubTab] = useState<'graph' | 'research'>('graph');
  const [notebookText, setNotebookText] = useState(SAMPLE_SCIENTIFIC_NOTEBOOK);
  const [customExprName, setCustomExprName] = useState('P_react_est');
  const [customExpr, setCustomExpr] = useState('2 * pi * 1000 * 1e-3');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Research campaign state
  const [campTitle, setCampTitle] = useState('Bandgap & Electrothermal Margin Characterization');
  const [sweepDomain, setSweepDomain] = useState<ResearchCampaign['sweepDomain']>('temp_sweep');
  const [material, setMaterial] = useState<SemiconductorMaterialId>('Si');
  const [campaigns, setCampaigns] = useState<ResearchCampaign[]>([]);

  const knowledge = useMemo(() => parseScientificDocument(notebookText), [notebookText]);

  const graph = useMemo(
    () =>
      buildUniversalEngineeringGraph(doc, connectivity, simResult, knowledge.equations, {
        name: customExprName,
        expr: customExpr,
      }),
    [doc, connectivity, simResult, knowledge.equations, customExprName, customExpr]
  );

  // Compute SVG layout positions per layer
  const nodePositions = useMemo(() => {
    const byLayer = new Map<number, EngineeringNode[]>();
    for (const n of graph.nodes) {
      if (!byLayer.has(n.layer)) byLayer.set(n.layer, []);
      byLayer.get(n.layer)!.push(n);
    }
    const pos = new Map<string, { x: number; y: number; node: EngineeringNode }>();
    const layerXs = [85, 235, 395, 555, 710];
    for (const [layer, list] of byLayer.entries()) {
      const x = layerXs[layer] ?? 400;
      const spacing = Math.min(54, 340 / Math.max(1, list.length));
      const startY = 190 - ((list.length - 1) * spacing) / 2;
      list.forEach((node, idx) => {
        pos.set(node.id, { x, y: startY + idx * spacing, node });
      });
    }
    return pos;
  }, [graph]);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? graph.nodes[0] ?? null,
    [graph, selectedNodeId]
  );

  const handleDownloadCsv = () => {
    const csv = exportGraphSpreadsheetCsv(graph);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name.replace(/\s+/g, '_')}_engineering_graph.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunCampaign = () => {
    const hypLine =
      notebookText.split(/\r?\n/).find((l) => l.toLowerCase().startsWith('hypothesis:')) ??
      'Automated multi-physics parameter sweep verification.';
    const camp = runAutomatedResearchCampaign(doc, simConfig, campTitle, hypLine, sweepDomain, material);
    setCampaigns((prev) => [camp, ...prev]);
  };

  const handleDownloadReport = (camp: ResearchCampaign) => {
    const md = exportResearchCampaignMarkdown(camp, knowledge);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${camp.id}_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const kindColor = (kind: EngineeringNode['kind']) => {
    switch (kind) {
      case 'model':
        return '#a855f7';
      case 'equation':
        return '#ec4899';
      case 'component':
        return '#38bdf8';
      case 'net':
        return '#10b981';
      case 'solver':
        return '#f59e0b';
      case 'result':
        return '#6366f1';
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="h-10 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3 text-xs">
        <button
          onClick={() => setSubTab('graph')}
          className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 ${subTab === 'graph' ? 'bg-sky-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
        >
          <Network className="w-3.5 h-3.5" />
          Phase 16: Universal Engineering Graph
        </button>
        <button
          onClick={() => setSubTab('research')}
          className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 ${subTab === 'research' ? 'bg-sky-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          Phase 15: Scientific Parser & Autonomous Experiment Lab
        </button>
      </div>

      {subTab === 'graph' ? (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 p-4 flex flex-col gap-3 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 text-xs">
              <div className="flex items-center gap-4 font-mono">
                <span>Nodes: <strong>{graph.nodes.length}</strong></span>
                <span>Edges: <strong>{graph.edges.length}</strong></span>
                <span>DAG Acyclic: <strong className={graph.hasCycle ? 'text-rose-500' : 'text-emerald-500'}>{graph.hasCycle ? 'NO' : 'YES'}</strong></span>
                <span>Components: <strong>{graph.connectedComponents}</strong></span>
              </div>
              <button
                onClick={handleDownloadCsv}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 font-medium"
              >
                <Download className="w-3.5 h-3.5" /> Export Spreadsheet (CSV)
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded p-2 flex-1 min-h-[360px]">
              <svg viewBox="0 0 800 380" className="w-full h-full">
                {['Models / Eq', 'Components', 'Electrical Nets', 'Physics Solvers', 'Outputs'].map((title, i) => (
                  <text key={title} x={[85, 235, 395, 555, 710][i]} y={18} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="IBM Plex Sans">
                    {title}
                  </text>
                ))}
                {graph.edges.map((e) => {
                  const s = nodePositions.get(e.source);
                  const t = nodePositions.get(e.target);
                  if (!s || !t) return null;
                  return (
                    <line
                      key={e.id}
                      x1={s.x + 48}
                      y1={s.y}
                      x2={t.x - 48}
                      y2={t.y}
                      stroke="rgba(148,163,184,0.3)"
                      strokeWidth="1.2"
                    />
                  );
                })}
                {Array.from(nodePositions.values()).map(({ x, y, node }) => {
                  const active = selectedNode?.id === node.id;
                  const c = kindColor(node.kind);
                  return (
                    <g key={node.id} onClick={() => setSelectedNodeId(node.id)} className="cursor-pointer">
                      <rect
                        x={x - 54}
                        y={y - 16}
                        width={108}
                        height={32}
                        rx={4}
                        fill="#0f172a"
                        stroke={active ? '#ffffff' : c}
                        strokeWidth={active ? 2 : 1.2}
                      />
                      <text x={x} y={y - 2} textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontFamily="IBM Plex Sans" fontWeight="600">
                        {node.label.slice(0, 17)}
                      </text>
                      <text x={x} y={y + 10} textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="IBM Plex Mono">
                        {node.valueDisplay.slice(0, 18)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          <aside className="w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Dynamic Math Expression Node
              </div>
              <div className="space-y-2">
                <input value={customExprName} onChange={(e) => setCustomExprName(e.target.value)} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" placeholder="Node Name" />
                <input value={customExpr} onChange={(e) => setCustomExpr(e.target.value)} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" placeholder="e.g. V(out)*2 + pi" />
              </div>
            </div>

            {selectedNode && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Node Inspector</div>
                <div className="font-semibold">{selectedNode.label}</div>
                <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400">{selectedNode.valueDisplay}</div>
                <div className="bg-slate-100 dark:bg-slate-950 p-2 rounded border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
                  {Object.entries(selectedNode.metadata).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <span className="text-slate-500">{k}:</span>
                      <span className="truncate">{String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Topological Evaluation Order ({graph.topologicalOrder.length})
              </div>
              <div className="max-h-44 overflow-y-auto font-mono text-[10px] space-y-0.5 text-slate-500">
                {graph.topologicalOrder.map((id, i) => (
                  <div key={id}>{i + 1}. {id}</div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <aside className="w-96 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-3 text-xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Scientific Literature & Equation Parser (Deterministic AST)
            </div>
            <textarea
              value={notebookText}
              onChange={(e) => setNotebookText(e.target.value)}
              rows={11}
              className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px]"
            />
            <div className="bg-slate-100 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold">Extracted Knowledge ({knowledge.equations.length} eqs, {knowledge.references.length} refs)</div>
              <div className="text-[11px] text-slate-500">Domains: {knowledge.detectedDomains.join(', ') || 'General'}</div>
              {knowledge.equations.map((eq) => (
                <div key={eq.id} className="font-mono text-[10px] truncate text-sky-700 dark:text-sky-300">{eq.raw}</div>
              ))}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Automated Experiment Matrix Planner
              </div>
              <input value={campTitle} onChange={(e) => setCampTitle(e.target.value)} className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950" />
              <div className="grid grid-cols-2 gap-2">
                <select value={sweepDomain} onChange={(e) => setSweepDomain(e.target.value as ResearchCampaign['sweepDomain'])} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  <option value="temp_sweep">Temp Sweep (0–135°C)</option>
                  <option value="tcad_doping">TCAD Doping Sweep</option>
                  <option value="bias_voltage">TCAD Bias Sweep</option>
                </select>
                <select value={material} onChange={(e) => setMaterial(e.target.value as SemiconductorMaterialId)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  <option value="Si">Silicon (Si)</option>
                  <option value="GaAs">GaAs</option>
                  <option value="4H-SiC">4H-SiC</option>
                  <option value="GaN">GaN</option>
                </select>
              </div>
              <button onClick={handleRunCampaign} className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium flex items-center justify-center gap-1.5">
                <Play className="w-3.5 h-3.5" /> Execute Coupled SPICE + Thermal + TCAD Sweep
              </button>
            </div>
          </aside>

          <div className="flex-1 p-4 overflow-y-auto space-y-4">
            {campaigns.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center border border-dashed border-slate-300 dark:border-slate-800 rounded text-xs text-slate-500">
                <FlaskConical className="w-8 h-8 mb-2 opacity-40" />
                Run an automated multi-physics experiment matrix to generate verifiable trial tables and human-gated research reports.
              </div>
            ) : (
              campaigns.map((camp) => (
                <section key={camp.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-sm">{camp.title}</h3>
                      <p className="text-[11px] text-slate-500">{camp.hypothesis}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                        camp.approvalStatus === 'APPROVED'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : camp.approvalStatus === 'REJECTED'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-700 dark:text-amber-300'
                      }`}>
                        {camp.approvalStatus}
                      </span>
                      <button
                        onClick={() =>
                          setCampaigns((prev) =>
                            prev.map((c) => (c.id === camp.id ? { ...c, approvalStatus: 'APPROVED' } : c))
                          )
                        }
                        className="px-2 py-1 rounded border border-emerald-500 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={() =>
                          setCampaigns((prev) =>
                            prev.map((c) => (c.id === camp.id ? { ...c, approvalStatus: 'REJECTED' } : c))
                          )
                        }
                        className="px-2 py-1 rounded border border-rose-500 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button
                        onClick={() => handleDownloadReport(camp)}
                        className="px-2.5 py-1 rounded bg-slate-800 dark:bg-slate-700 text-white flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Report (.md)
                      </button>
                    </div>
                  </div>

                  <table className="w-full font-mono text-xs">
                    <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left py-1">#</th>
                        <th className="text-left py-1">Sweep Point</th>
                        <th className="text-right py-1">SPICE Output</th>
                        <th className="text-right py-1">Max Tj (°C)</th>
                        <th className="text-right py-1">TCAD Vbi (V)</th>
                        <th className="text-right py-1">W_dep (µm)</th>
                        <th className="text-right py-1">Margin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {camp.trials.map((t) => (
                        <tr key={t.trialId} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-1">{t.trialId}</td>
                          <td className="py-1 font-semibold">{t.label}</td>
                          <td className="py-1 text-right">{t.spiceVoutV.toFixed(4)} V</td>
                          <td className={`py-1 text-right ${t.maxJunctionTempC > 125 ? 'text-rose-500 font-semibold' : ''}`}>{t.maxJunctionTempC.toFixed(2)}</td>
                          <td className="py-1 text-right">{t.tcadVbiV.toFixed(4)}</td>
                          <td className="py-1 text-right">{t.tcadDepletionUm.toFixed(3)}</td>
                          <td className={`py-1 text-right font-semibold ${t.status === 'PASS' ? 'text-emerald-600' : 'text-rose-500'}`}>{t.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]">
                    <strong>Conclusion:</strong> {camp.conclusion}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
