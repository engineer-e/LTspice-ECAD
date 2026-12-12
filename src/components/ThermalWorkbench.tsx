import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Play, RefreshCw } from 'lucide-react';
import {
  ConnectivityResult,
  SchematicDocument,
  SimulationConfig,
  SimulationResult,
} from '../core/types';
import { syncSchematicToPcb } from '../multiphysics/pcbEngine';
import {
  DEFAULT_THERMAL_CONFIG,
  extractComponentPowersW,
  runElectrothermalCoupledLoop,
  solve2DThermalField,
  ThermalConfig,
} from '../multiphysics/thermalEngine';

interface ThermalWorkbenchProps {
  doc: SchematicDocument;
  connectivity: ConnectivityResult;
  simConfig: SimulationConfig;
  simResult: SimulationResult | null;
}

export const ThermalWorkbench: React.FC<ThermalWorkbenchProps> = ({
  doc,
  connectivity,
  simConfig,
  simResult,
}) => {
  const [cfg, setCfg] = useState<ThermalConfig>({ ...DEFAULT_THERMAL_CONFIG });
  const [coupledHistory, setCoupledHistory] = useState<
    Array<{ iter: number; simTempC: number; maxJunctionC: number; totalPowerMw: number }>
  >([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const board = useMemo(() => syncSchematicToPcb(doc, connectivity, null), [doc, connectivity]);
  const powersW = useMemo(
    () => extractComponentPowersW(doc, connectivity, simResult),
    [doc, connectivity, simResult]
  );

  const thermalRes = useMemo(
    () => solve2DThermalField(board, powersW, cfg),
    [board, powersW, cfg]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { nx, ny, tempGridC, minTempC, maxTempC } = thermalRes;
    const w = canvas.width;
    const h = canvas.height;
    const cw = w / nx;
    const ch = h / ny;
    const span = Math.max(0.5, maxTempC - minTempC);

    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const t = tempGridC[j * nx + i];
        const norm = Math.max(0, Math.min(1, (t - minTempC) / span));
        // Inferno-like scientific colormap
        let r = 20, g = 25, b = 70;
        if (norm < 0.35) {
          const u = norm / 0.35;
          r = Math.round(20 + u * 120);
          g = Math.round(25 + u * 15);
          b = Math.round(70 + u * 90);
        } else if (norm < 0.7) {
          const u = (norm - 0.35) / 0.35;
          r = Math.round(140 + u * 105);
          g = Math.round(40 + u * 75);
          b = Math.round(160 - u * 130);
        } else {
          const u = (norm - 0.7) / 0.3;
          r = 250;
          g = Math.round(115 + u * 135);
          b = Math.round(30 + u * 150);
        }
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(i * cw, j * ch, cw + 0.8, ch + 0.8);
      }
    }

    // Overlay component footprints & labels
    for (const fp of board.footprints) {
      const cx = (fp.xMm / board.stackup.boardWidthMm) * w;
      const cy = (fp.yMm / board.stackup.boardHeightMm) * h;
      const fw = (fp.widthMm / board.stackup.boardWidthMm) * w;
      const fh = (fp.heightMm / board.stackup.boardHeightMm) * h;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - fw / 2, cy - fh / 2, fw, fh);
      ctx.fillStyle = '#ffffff';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(fp.ref, cx - fw / 2, cy - fh / 2 - 4);
    }
  }, [thermalRes, board]);

  const handleRunElectrothermal = () => {
    const res = runElectrothermalCoupledLoop(doc, connectivity, simConfig, board, cfg);
    setCoupledHistory(res.history);
  };

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-orange-500" />
            Boundary & Material Conditions
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">T_ambient (°C)</span>
              <input
                type="number"
                value={cfg.ambientTempC}
                onChange={(e) => setCfg((c) => ({ ...c, ambientTempC: Number(e.target.value) || 27 }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Convection h (W/m²K)</span>
              <input
                type="number"
                min="2"
                max="150"
                value={cfg.convectionWPerM2K}
                onChange={(e) => setCfg((c) => ({ ...c, convectionWPerM2K: Math.max(2, Number(e.target.value) || 12) }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">k_eff (W/m·K)</span>
              <input
                type="number"
                step="0.5"
                min="0.3"
                value={cfg.boardKThermalWPerMK}
                onChange={(e) => setCfg((c) => ({ ...c, boardKThermalWPerMK: Math.max(0.3, Number(e.target.value) || 3.5) }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Emissivity ε</span>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={cfg.emissivity}
                onChange={(e) => setCfg((c) => ({ ...c, emissivity: Math.min(1, Math.max(0, Number(e.target.value) || 0.85)) }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5 font-mono">
          <div className="text-[11px] font-sans font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Thermal Field Summary
          </div>
          <div className="flex justify-between"><span className="text-slate-500">Total Power:</span><span className="font-semibold">{thermalRes.totalPowerMw.toFixed(2)} mW</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Peak Board T:</span><span className="text-orange-600 dark:text-orange-400 font-semibold">{thermalRes.maxTempC.toFixed(2)} °C</span></div>
          <div className="flex justify-between"><span className="text-slate-500">Mean Board T:</span><span>{thermalRes.avgTempC.toFixed(2)} °C</span></div>
          <div className="flex justify-between"><span className="text-slate-500">PDE Iterations:</span><span>{thermalRes.iterations}</span></div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
          <button
            onClick={handleRunElectrothermal}
            className="w-full py-1.5 px-3 rounded bg-orange-600 hover:bg-orange-700 text-white font-medium flex items-center justify-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            Run Electrothermal Feedback Loop
          </button>
          <p className="text-[11px] text-slate-500">
            Iteratively feeds SPICE power dissipation → 2D thermal PDE → updated silicon junction temperature back into SPICE `.temp`.
          </p>
          {coupledHistory.length > 0 && (
            <div className="bg-slate-100 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800 p-2 font-mono text-[11px] space-y-1">
              <div className="font-sans font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <RefreshCw className="w-3 h-3" />
                SPICE ↔ Thermal Convergence
              </div>
              {coupledHistory.map((h) => (
                <div key={h.iter} className="flex justify-between">
                  <span>Iter {h.iter} ({h.simTempC.toFixed(1)}°C)</span>
                  <span>Tj={h.maxJunctionC.toFixed(2)}°C</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 p-4 gap-4 overflow-y-auto">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-xs font-semibold">2D Steady-State PCB Temperature Field (Conduction + Convection + Radiation PDE)</h3>
              <p className="text-[11px] text-slate-500">
                Heat sources automatically extracted from active schematic SPICE simulation ({simResult ? 'Live SPICE P=V·I' : 'Run SPICE simulation to populate heat sources'})
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span>{thermalRes.minTempC.toFixed(1)}°C</span>
              <div className="w-28 h-2.5 rounded bg-gradient-to-r from-indigo-900 via-rose-600 to-amber-300" />
              <span>{thermalRes.maxTempC.toFixed(1)}°C</span>
            </div>
          </div>
          <div className="flex justify-center bg-slate-950 rounded p-2">
            <canvas ref={canvasRef} width={640} height={320} className="w-full max-w-[760px] h-[300px] rounded border border-slate-800" />
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
          <h3 className="text-xs font-semibold mb-2">Component Junction Temperature & Thermo-Mechanical Strain (FR-4 CTE = 16 ppm/K)</h3>
          <table className="w-full text-xs font-mono">
            <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left py-1">Component</th>
                <th className="text-right py-1">Power (mW)</th>
                <th className="text-right py-1">Rθjc (°C/W)</th>
                <th className="text-right py-1">T_board (°C)</th>
                <th className="text-right py-1">T_junction (°C)</th>
                <th className="text-right py-1">CTE Strain (ppm)</th>
              </tr>
            </thead>
            <tbody>
              {thermalRes.components.map((c) => (
                <tr key={c.ref} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="py-1 font-semibold">{c.ref}</td>
                  <td className="py-1 text-right">{c.powerMw.toFixed(3)}</td>
                  <td className="py-1 text-right">{c.rThetaJaCPerW}</td>
                  <td className="py-1 text-right">{c.boardTempC.toFixed(2)}</td>
                  <td className={`py-1 text-right font-semibold ${c.junctionTempC > 100 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {c.junctionTempC.toFixed(2)}
                  </td>
                  <td className="py-1 text-right">{c.thermalStrainPpm.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
};
