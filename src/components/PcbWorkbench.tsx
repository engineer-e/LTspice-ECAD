import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Layers,
  Play,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import {
  ConnectivityResult,
  SchematicDocument,
  SimulationConfig,
  SimulationResult,
} from '../core/types';
import {
  extractPcbParasiticsAndDrc,
  generateParasiticSpiceNetlist,
  PcbBoard,
  syncSchematicToPcb,
} from '../multiphysics/pcbEngine';
import { runSpiceSimulation } from '../spice/solver';

interface PcbWorkbenchProps {
  doc: SchematicDocument;
  connectivity: ConnectivityResult;
  simConfig: SimulationConfig;
  idealSimResult: SimulationResult | null;
}

export const PcbWorkbench: React.FC<PcbWorkbenchProps> = ({
  doc,
  connectivity,
  simConfig,
  idealSimResult,
}) => {
  const [board, setBoard] = useState<PcbBoard>(() => syncSchematicToPcb(doc, connectivity, null));
  const [showTop, setShowTop] = useState(true);
  const [showBottom, setShowBottom] = useState(true);
  const [dragId, setDragId] = useState<string | null>(null);
  const [parasiticSim, setParasiticSim] = useState<SimulationResult | null>(null);
  const [parasiticNetlist, setParasiticNetlist] = useState<string>('');
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Resync footprint net assignments whenever schematic/connectivity changes
  useEffect(() => {
    setBoard((prev) => syncSchematicToPcb(doc, connectivity, prev));
    setParasiticSim(null);
  }, [doc, connectivity]);

  const extraction = useMemo(
    () => extractPcbParasiticsAndDrc(board, connectivity),
    [board, connectivity]
  );

  const handleResetAutoRoute = () => {
    setBoard((prev) => syncSchematicToPcb(doc, connectivity, { ...prev, traces: [], vias: [] }));
    setParasiticSim(null);
  };

  const handleRunParasiticSpice = () => {
    const net = generateParasiticSpiceNetlist(doc, connectivity, simConfig, extraction);
    setParasiticNetlist(net);
    const res = runSpiceSimulation(net, simConfig);
    setParasiticSim(res);
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const xMm = ((e.clientX - rect.left) / rect.width) * board.stackup.boardWidthMm;
    const yMm = ((e.clientY - rect.top) / rect.height) * board.stackup.boardHeightMm;
    const snapX = Math.max(4, Math.min(board.stackup.boardWidthMm - 4, Math.round(xMm * 2) / 2));
    const snapY = Math.max(4, Math.min(board.stackup.boardHeightMm - 4, Math.round(yMm * 2) / 2));

    setBoard((prev) => {
      const updatedFps = prev.footprints.map((fp) =>
        fp.componentId === dragId ? { ...fp, xMm: snapX, yMm: snapY } : fp
      );
      return syncSchematicToPcb(doc, connectivity, { ...prev, footprints: updatedFps, traces: [], vias: [] });
    });
  };

  const opIdeal = idealSimResult?.steps[0]?.opVoltages ?? {};
  const opPara = parasiticSim?.steps[0]?.opVoltages ?? {};
  const comparedNodes = Object.keys(opPara).filter((k) => k !== '0').slice(0, 6);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left: Stackup & Controls */}
      <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-y-auto p-3.5 gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            2-Layer Stackup Parameters
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Dielectric h (mm)</span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="3.2"
                value={board.stackup.dielectricHeightMm}
                onChange={(e) =>
                  setBoard((b) => ({
                    ...b,
                    stackup: { ...b.stackup, dielectricHeightMm: Math.max(0.1, Number(e.target.value) || 0.8) },
                  }))
                }
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Substrate εr</span>
              <input
                type="number"
                step="0.1"
                min="1"
                max="15"
                value={board.stackup.epsilonR}
                onChange={(e) =>
                  setBoard((b) => ({
                    ...b,
                    stackup: { ...b.stackup, epsilonR: Math.max(1, Number(e.target.value) || 4.4) },
                  }))
                }
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Cu Thickness (µm)</span>
              <input
                type="number"
                step="5"
                min="10"
                max="140"
                value={board.stackup.copperThicknessUm}
                onChange={(e) =>
                  setBoard((b) => ({
                    ...b,
                    stackup: { ...b.stackup, copperThicknessUm: Math.max(10, Number(e.target.value) || 35) },
                  }))
                }
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Ambient (°C)</span>
              <input
                type="number"
                step="5"
                value={board.stackup.ambientTempC}
                onChange={(e) =>
                  setBoard((b) => ({
                    ...b,
                    stackup: { ...b.stackup, ambientTempC: Number(e.target.value) || 27 },
                  }))
                }
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            Copper Layer Visibility
          </div>
          <div className="flex flex-col gap-1.5 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-rose-500 inline-block" />
                Top Copper (F.Cu)
              </span>
              <input type="checkbox" checked={showTop} onChange={(e) => setShowTop(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-sm bg-sky-500 inline-block" />
                Bottom Copper (B.Cu)
              </span>
              <input type="checkbox" checked={showBottom} onChange={(e) => setShowBottom(e.target.checked)} />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-col gap-2">
          <button
            onClick={handleResetAutoRoute}
            className="w-full py-1.5 px-3 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Re-Sync & Manhattan Route
          </button>
          <button
            onClick={handleRunParasiticSpice}
            className="w-full py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium flex items-center justify-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            Simulate With PCB Parasitics
          </button>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 text-xs space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Board Extraction Summary
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Routed Nets</span>
            <span className="font-mono font-semibold">
              {extraction.routedNetsCount} / {extraction.totalNetsCount}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Total Copper</span>
            <span className="font-mono font-semibold">{extraction.totalCopperLengthMm.toFixed(1)} mm</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Via Inductance</span>
            <span className="font-mono font-semibold">{extraction.viaInductanceNh.toFixed(2)} nH</span>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex-1 min-h-0 flex flex-col">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            Design Rule Check ({extraction.drcViolations.length})
          </div>
          {extraction.drcViolations.length === 0 ? (
            <div className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 p-2 rounded border border-emerald-200 dark:border-emerald-900">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              0 DRC clearance or width errors.
            </div>
          ) : (
            <div className="space-y-1.5 overflow-y-auto text-[11px]">
              {extraction.drcViolations.map((v) => (
                <div
                  key={v.id}
                  className={`p-2 rounded border ${
                    v.severity === 'error'
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    {v.rule}
                  </div>
                  <div className="mt-0.5 opacity-90">{v.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Center: Interactive 2-Layer PCB Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-9 px-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-medium">
            <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>PCB Layout Canvas ({board.stackup.boardWidthMm} × {board.stackup.boardHeightMm} mm)</span>
          </div>
          <span className="text-slate-500 dark:text-slate-400 text-[11px]">
            Drag footprints to reposition components and re-extract trace R/L/C parasitics
          </span>
        </div>

        <div className="flex-1 p-4 flex items-center justify-center bg-slate-900 overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${board.stackup.boardWidthMm} ${board.stackup.boardHeightMm}`}
            className="w-full h-full max-w-[920px] max-h-[620px] bg-emerald-950/90 border-2 border-emerald-500/70 rounded shadow-lg select-none"
            onMouseMove={handleSvgMouseMove}
            onMouseUp={() => setDragId(null)}
            onMouseLeave={() => setDragId(null)}
          >
            {/* 5mm grid */}
            <defs>
              <pattern id="pcbGrid" width="5" height="5" patternUnits="userSpaceOnUse">
                <path d="M 5 0 L 0 0 0 5" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.18" />
              </pattern>
            </defs>
            <rect width={board.stackup.boardWidthMm} height={board.stackup.boardHeightMm} fill="url(#pcbGrid)" />

            {/* Bottom traces */}
            {showBottom &&
              board.traces
                .filter((t) => t.layer === 'bottom')
                .map((tr) => (
                  <polyline
                    key={tr.id}
                    fill="none"
                    stroke="#38bdf8"
                    strokeOpacity={0.85}
                    strokeWidth={Math.max(0.35, tr.widthMm)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={tr.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
                  />
                ))}

            {/* Top traces */}
            {showTop &&
              board.traces
                .filter((t) => t.layer === 'top')
                .map((tr) => (
                  <polyline
                    key={tr.id}
                    fill="none"
                    stroke="#fb7185"
                    strokeOpacity={0.92}
                    strokeWidth={Math.max(0.35, tr.widthMm)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={tr.points.map((p) => `${p.xMm},${p.yMm}`).join(' ')}
                  />
                ))}

            {/* Vias */}
            {board.vias.map((via) => (
              <g key={via.id}>
                <circle cx={via.xMm} cy={via.yMm} r={via.padMm / 2} fill="#eab308" />
                <circle cx={via.xMm} cy={via.yMm} r={via.drillMm / 2} fill="#0f172a" />
              </g>
            ))}

            {/* Footprints */}
            {board.footprints.map((fp) => (
              <g
                key={fp.componentId}
                transform={`translate(${fp.xMm}, ${fp.yMm})`}
                className="cursor-grab active:cursor-grabbing"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setDragId(fp.componentId);
                }}
              >
                <rect
                  x={-fp.widthMm / 2}
                  y={-fp.heightMm / 2}
                  width={fp.widthMm}
                  height={fp.heightMm}
                  fill="rgba(15,23,42,0.75)"
                  stroke="#e2e8f0"
                  strokeWidth={0.22}
                  rx={0.25}
                />
                {fp.pads.map((pad) => (
                  <g key={pad.pinName}>
                    <rect
                      x={pad.relXMm - 0.45}
                      y={pad.relYMm - 0.35}
                      width={0.9}
                      height={0.7}
                      fill="#f59e0b"
                      rx={0.1}
                    />
                  </g>
                ))}
                <text
                  x={0}
                  y={-fp.heightMm / 2 - 0.6}
                  textAnchor="middle"
                  fontSize="1.7"
                  fill="#f8fafc"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {fp.ref} ({fp.packageName})
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* Bottom Parasitic Table + Ideal vs Parasitic Comparison */}
        <div className="h-56 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex overflow-hidden">
          <div className="flex-1 overflow-auto p-3 border-r border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              Extracted Trace Parasitics (Hammerstad-Jensen Microstrip)
            </div>
            <table className="w-full text-xs font-mono">
              <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left py-1">Net</th>
                  <th className="text-left py-1">Layer</th>
                  <th className="text-right py-1">Len (mm)</th>
                  <th className="text-right py-1">Z0 (Ω)</th>
                  <th className="text-right py-1">R_dc (mΩ)</th>
                  <th className="text-right py-1">L (nH)</th>
                  <th className="text-right py-1">C (pF)</th>
                  <th className="text-right py-1">tpd (ps)</th>
                </tr>
              </thead>
              <tbody>
                {extraction.traceParasitics.map((tp) => (
                  <tr key={tp.traceId} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-1 font-semibold">{tp.netName}</td>
                    <td className="py-1">{tp.layer}</td>
                    <td className="py-1 text-right">{tp.lengthMm.toFixed(1)}</td>
                    <td className="py-1 text-right text-sky-600 dark:text-sky-400">{tp.z0Ohm.toFixed(1)}</td>
                    <td className="py-1 text-right">{(tp.rDcOhm * 1000).toFixed(1)}</td>
                    <td className="py-1 text-right">{tp.lTotalNh.toFixed(2)}</td>
                    <td className="py-1 text-right">{tp.cTotalPf.toFixed(2)}</td>
                    <td className="py-1 text-right">{tp.delayPs.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="w-80 shrink-0 p-3 overflow-auto bg-slate-50 dark:bg-slate-950/40">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Parasitic Back-Annotation Impact
            </div>
            {!parasiticSim ? (
              <p className="text-xs text-slate-500">
                Click <strong>Simulate With PCB Parasitics</strong> to inject extracted shunt C / trace parasitics into SPICE and compare against ideal schematic nodes.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  Converged in {parasiticSim.elapsedMs.toFixed(1)} ms ({parasiticSim.stats.timepoints} pts)
                </div>
                <table className="w-full font-mono text-[11px]">
                  <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left py-1">Node</th>
                      <th className="text-right py-1">Ideal</th>
                      <th className="text-right py-1">Post-PCB</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparedNodes.map((n) => (
                      <tr key={n} className="border-b border-slate-200/50 dark:border-slate-800/50">
                        <td className="py-1">V({n})</td>
                        <td className="py-1 text-right">{(opIdeal[n] ?? 0).toFixed(4)}V</td>
                        <td className="py-1 text-right text-sky-600 dark:text-sky-400">{(opPara[n] ?? 0).toFixed(4)}V</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <pre className="text-[10px] p-1.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-20">
                  {parasiticNetlist.split('\n').filter((l) => l.includes('PCB')).join('\n')}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
