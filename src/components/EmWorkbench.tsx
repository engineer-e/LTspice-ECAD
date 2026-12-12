import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radio, Waves, Zap } from 'lucide-react';
import {
  computeCoupledLineCrosstalk,
  run1DFdtdMaxwell,
  solve2DElectrostatic,
} from '../multiphysics/emEngine';

export const EmWorkbench: React.FC = () => {
  // 2D Electrostatic state
  const [coupledMode, setCoupledMode] = useState(true);
  const [vLeft, setVLeft] = useState(5.0);
  const [vRight, setVRight] = useState(0.0);
  const [traceW, setTraceW] = useState(1.2);
  const [traceSpace, setTraceSpace] = useState(0.8);
  const [epsR, setEpsR] = useState(4.4);

  // 1D FDTD Maxwell state
  const [slabEpsR, setSlabEpsR] = useState(4.0);
  const [fdtdSteps, setFdtdSteps] = useState(150);
  const [pulseMode, setPulseMode] = useState<'gaussian' | 'sine'>('gaussian');

  // Crosstalk state
  const [coupledLenMm, setCoupledLenMm] = useState(40);
  const [riseTimeNs, setRiseTimeNs] = useState(0.35);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const esResult = useMemo(
    () =>
      solve2DElectrostatic({
        nx: 72,
        ny: 48,
        domainWidthMm: 8,
        domainHeightMm: 4,
        traceWidthMm: traceW,
        traceSpacingMm: traceSpace,
        substrateHeightMm: 0.8,
        epsR,
        vLeft,
        vRight,
        coupledMode,
      }),
    [coupledMode, vLeft, vRight, traceW, traceSpace, epsR]
  );

  const fdtdResult = useMemo(
    () =>
      run1DFdtdMaxwell({
        cells: 220,
        domainLengthMm: 60,
        timeSteps: fdtdSteps,
        sourceFreqGHz: 12,
        slabStartFrac: 0.52,
        slabEndFrac: 0.78,
        slabEpsR,
        pulseMode,
      }),
    [slabEpsR, fdtdSteps, pulseMode]
  );

  const xtalk = useMemo(
    () => computeCoupledLineCrosstalk(vLeft, riseTimeNs, coupledLenMm, traceSpace, 0.8, epsR),
    [vLeft, riseTimeNs, coupledLenMm, traceSpace, epsR]
  );

  // Render 2D Electrostatic potential + E-field vectors on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { nx, ny, potential, eX, eY, epsGrid } = esResult;
    const w = canvas.width;
    const h = canvas.height;
    const cw = w / nx;
    const ch = h / ny;

    const vMax = Math.max(1e-3, Math.abs(vLeft), Math.abs(vRight));
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const norm = Math.max(-1, Math.min(1, potential[idx] / vMax));
        let r = 15, g = 23, b = 42;
        if (norm >= 0) {
          r = Math.round(15 + norm * 230);
          g = Math.round(25 + norm * 110);
          b = Math.round(60 + (1 - norm) * 140);
        } else {
          const an = -norm;
          r = Math.round(15 + (1 - an) * 40);
          g = Math.round(60 + an * 140);
          b = Math.round(120 + an * 135);
        }
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(i * cw, (ny - 1 - j) * ch, cw + 0.6, ch + 0.6);

        // Subtle FR-4 substrate boundary outline
        if (j > 0 && epsGrid[idx] !== epsGrid[(j - 1) * nx + i]) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(i * cw, (ny - 1 - j) * ch, cw + 0.5, 1.2);
        }
      }
    }

    // Draw E-field vector arrows every 4 cells
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1;
    for (let j = 3; j < ny - 3; j += 4) {
      for (let i = 3; i < nx - 3; i += 4) {
        const idx = j * nx + i;
        const mag = Math.hypot(eX[idx], eY[idx]);
        if (mag < 20) continue;
        const ux = eX[idx] / mag;
        const uy = -eY[idx] / mag; // Canvas Y inverted
        const cx = (i + 0.5) * cw;
        const cy = (ny - 1 - j + 0.5) * ch;
        const len = Math.min(12, Math.max(4, Math.log10(mag) * 2.2));
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + ux * len, cy + uy * len);
        ctx.stroke();
      }
    }
  }, [esResult, vLeft, vRight]);

  const slabStartX = 0.52 * 600;
  const slabW = (0.78 - 0.52) * 600;

  const ezPath = fdtdResult.ezSnapshot
    .map((val, idx) => {
      const x = (idx / (fdtdResult.ezSnapshot.length - 1)) * 600;
      const y = 90 - Math.max(-1.2, Math.min(1.2, val)) * 65;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const hyPath = fdtdResult.hySnapshot
    .map((val, idx) => {
      const x = (idx / (fdtdResult.hySnapshot.length - 1)) * 600;
      const y = 90 - Math.max(-1.2, Math.min(1.2, val)) * 65;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Controls */}
      <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            2D Laplace/Poisson Field Config
          </div>
          <label className="flex items-center justify-between mb-2 cursor-pointer">
            <span>Differential / Coupled Pair</span>
            <input type="checkbox" checked={coupledMode} onChange={(e) => setCoupledMode(e.target.checked)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">V_aggressor (V)</span>
              <input type="number" step="0.5" value={vLeft} onChange={(e) => setVLeft(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">V_victim (V)</span>
              <input type="number" step="0.5" value={vRight} onChange={(e) => setVRight(Number(e.target.value) || 0)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Width (mm)</span>
              <input type="number" step="0.1" min="0.2" max="3" value={traceW} onChange={(e) => setTraceW(Math.max(0.2, Number(e.target.value) || 1))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Spacing (mm)</span>
              <input type="number" step="0.1" min="0.2" max="3" value={traceSpace} onChange={(e) => setTraceSpace(Math.max(0.2, Number(e.target.value) || 0.8))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1 col-span-2">
              <span className="text-slate-500">Substrate Permittivity εr</span>
              <input type="number" step="0.2" min="1" max="12" value={epsR} onChange={(e) => setEpsR(Math.max(1, Number(e.target.value) || 4.4))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Waves className="w-3.5 h-3.5 text-sky-500" />
            1D Yee FDTD Maxwell Solver
          </div>
          <div className="space-y-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Wave Time Step ({fdtdSteps}Δt)</span>
              <input type="range" min="30" max="240" value={fdtdSteps} onChange={(e) => setFdtdSteps(Number(e.target.value))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Dielectric Slab εr</span>
              <input type="number" step="0.5" min="1" max="16" value={slabEpsR} onChange={(e) => setSlabEpsR(Math.max(1, Number(e.target.value) || 4))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <div className="flex gap-1.5">
              <button onClick={() => setPulseMode('gaussian')} className={`flex-1 py-1 rounded border text-[11px] font-medium ${pulseMode === 'gaussian' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'}`}>Gaussian Pulse</button>
              <button onClick={() => setPulseMode('sine')} className={`flex-1 py-1 rounded border text-[11px] font-medium ${pulseMode === 'sine' ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'}`}>12GHz CW</button>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-rose-500" />
            Coupled Microstrip NEXT/FEXT
          </div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Coupled L (mm)</span>
              <input type="number" step="5" min="1" value={coupledLenMm} onChange={(e) => setCoupledLenMm(Number(e.target.value) || 40)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Edge Rise (ns)</span>
              <input type="number" step="0.05" min="0.05" value={riseTimeNs} onChange={(e) => setRiseTimeNs(Number(e.target.value) || 0.35)} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
          </div>
          <div className="bg-slate-100 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 font-mono space-y-1 text-[11px]">
            <div className="flex justify-between"><span>Backward Kb:</span><span>{(xtalk.kb * 100).toFixed(2)}%</span></div>
            <div className="flex justify-between"><span>NEXT Peak:</span><span className="text-rose-600 dark:text-rose-400 font-semibold">{xtalk.nextPeakMv.toFixed(1)} mV</span></div>
            <div className="flex justify-between"><span>FEXT Peak:</span><span className="text-amber-600 dark:text-amber-400 font-semibold">{xtalk.fextPeakMv.toFixed(1)} mV</span></div>
          </div>
        </div>
      </aside>

      {/* Right Visualizations */}
      <div className="flex-1 p-4 overflow-y-auto grid grid-cols-1 gap-4">
        {/* 2D Electrostatic Field */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold">2D Inhomogeneous Dielectric Laplace Field Solver (Potential V & Vector E)</h3>
              <p className="text-[11px] text-slate-500">
                Microstrip cross-section over GND plane · SOR converged in {esResult.iterations} iterations (residual {esResult.residual.toExponential(1)})
              </p>
            </div>
            <div className="flex gap-4 font-mono text-xs">
              <div>Max |E|: <span className="text-amber-600 dark:text-amber-400 font-semibold">{(esResult.maxEFieldVm / 1000).toFixed(2)} kV/m</span></div>
              <div>C_self: <span className="text-sky-600 dark:text-sky-400 font-semibold">{esResult.capacitanceSelfPfPerM.toFixed(1)} pF/m</span></div>
              <div>C_mutual: <span className="text-rose-600 dark:text-rose-400 font-semibold">{esResult.capacitanceMutualPfPerM.toFixed(1)} pF/m</span></div>
            </div>
          </div>
          <div className="flex items-center justify-center bg-slate-950 rounded p-2">
            <canvas ref={canvasRef} width={640} height={260} className="w-full max-w-[740px] h-[250px] rounded border border-slate-800" />
          </div>
        </section>

        {/* 1D FDTD Maxwell */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <h3 className="text-xs font-semibold">1D Yee-Cell FDTD Maxwell Wave Propagation (Ez & Hy)</h3>
              <p className="text-[11px] text-slate-500">
                Mur 1st-order ABC · Courant S=0.98 (dx={fdtdResult.dxMm.toFixed(3)} mm, dt={fdtdResult.dtPs.toFixed(3)} ps)
              </p>
            </div>
            <div className="flex gap-4 font-mono text-xs">
              <div>Fresnel |Γ|: <span className="text-amber-600 dark:text-amber-400 font-semibold">{fdtdResult.reflectionCoeff.toFixed(3)}</span></div>
              <div>|T| Ratio: <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{fdtdResult.transmissionCoeff.toFixed(3)}</span></div>
            </div>
          </div>
          <svg viewBox="0 0 600 180" className="w-full h-48 bg-slate-950 rounded border border-slate-800">
            <rect x={slabStartX} y={0} width={slabW} height={180} fill="rgba(56,189,248,0.14)" />
            <text x={slabStartX + slabW / 2} y={16} textAnchor="middle" fill="#7dd3fc" fontSize="10" fontFamily="IBM Plex Mono, monospace">
              Dielectric Slab (εr={slabEpsR.toFixed(1)})
            </text>
            <line x1={0} y1={90} x2={600} y2={90} stroke="rgba(148,163,184,0.25)" strokeDasharray="3 3" />
            <path d={hyPath} fill="none" stroke="#f59e0b" strokeWidth="1.3" strokeOpacity="0.85" />
            <path d={ezPath} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
            <text x={12} y={170} fill="#38bdf8" fontSize="10" fontFamily="IBM Plex Mono, monospace">━ Ez(x)</text>
            <text x={72} y={170} fill="#f59e0b" fontSize="10" fontFamily="IBM Plex Mono, monospace">━ η0·Hy(x)</text>
          </svg>
        </section>
      </div>
    </div>
  );
};
