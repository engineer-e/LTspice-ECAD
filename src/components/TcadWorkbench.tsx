import React, { useMemo, useState } from 'react';
import { Atom, Copy, Check } from 'lucide-react';
import {
  SEMICONDUCTOR_MATERIALS,
  SemiconductorMaterialId,
  solve1DPnJunctionTcad,
  solveMosfetTcad,
} from '../multiphysics/tcadEngine';

interface TcadWorkbenchProps {
  onImportModelCard?: (modelLine: string) => void;
}

export const TcadWorkbench: React.FC<TcadWorkbenchProps> = ({ onImportModelCard }) => {
  const [deviceMode, setDeviceMode] = useState<'pn' | 'mosfet'>('pn');
  const [material, setMaterial] = useState<SemiconductorMaterialId>('Si');
  const [naExp, setNaExp] = useState(16);
  const [ndExp, setNdExp] = useState(17);
  const [tempK, setTempK] = useState(300);
  const [vBias, setVBias] = useState(0);
  const [profile, setProfile] = useState<'abrupt' | 'graded'>('abrupt');

  // MOSFET params
  const [lengthUm, setLengthUm] = useState(0.5);
  const [widthUm, setWidthUm] = useState(10);
  const [toxNm, setToxNm] = useState(12);
  const [copied, setCopied] = useState(false);

  const pnResult = useMemo(
    () =>
      solve1DPnJunctionTcad({
        material,
        naCm3: Math.pow(10, naExp),
        ndCm3: Math.pow(10, ndExp),
        tempK,
        vBiasV: vBias,
        areaUm2: 1000,
        profile,
        tauNs: 50,
      }),
    [material, naExp, ndExp, tempK, vBias, profile]
  );

  const mosResult = useMemo(
    () =>
      solveMosfetTcad({
        material,
        channelLengthUm: lengthUm,
        widthUm,
        toxNm,
        naSubCm3: Math.pow(10, naExp),
        tempK,
      }),
    [material, lengthUm, widthUm, toxNm, naExp, tempK]
  );

  const activeSpiceModel = deviceMode === 'pn' ? pnResult.extractedSpiceModel : mosResult.extractedSpiceModel;

  const handleCopyModel = () => {
    navigator.clipboard?.writeText(activeSpiceModel).catch(() => {});
    onImportModelCard?.(activeSpiceModel);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // SVG plot helpers for PN bands / E-field / carriers
  const buildPath = (xs: number[], ys: number[], yMin: number, yMax: number, w = 440, h = 150) => {
    const xMin = xs[0];
    const xMax = xs[xs.length - 1];
    const xSpan = Math.max(1e-9, xMax - xMin);
    const ySpan = Math.max(1e-9, yMax - yMin);
    return xs
      .map((x, i) => {
        const px = 28 + ((x - xMin) / xSpan) * (w - 40);
        const py = h - 18 - ((ys[i] - yMin) / ySpan) * (h - 32);
        return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${Math.max(8, Math.min(h - 14, py)).toFixed(1)}`;
      })
      .join(' ');
  };

  const ecMin = Math.min(...pnResult.evEv) - 0.2;
  const ecMax = Math.max(...pnResult.ecEv) + 0.2;
  const ecPath = buildPath(pnResult.xUm, pnResult.ecEv, ecMin, ecMax);
  const evPath = buildPath(pnResult.xUm, pnResult.evEv, ecMin, ecMax);

  const eMin = Math.min(...pnResult.eFieldKVPerCm, -1);
  const eMax = Math.max(...pnResult.eFieldKVPerCm, 1);
  const ePath = buildPath(pnResult.xUm, pnResult.eFieldKVPerCm, eMin, eMax);

  const logN = pnResult.electronConcCm3.map((v) => Math.log10(Math.max(1, v)));
  const logP = pnResult.holeConcCm3.map((v) => Math.log10(Math.max(1, v)));
  const nPath = buildPath(pnResult.xUm, logN, 4, 19);
  const pPath = buildPath(pnResult.xUm, logP, 4, 19);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside className="w-72 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 overflow-y-auto space-y-4 text-xs">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5">
            <Atom className="w-3.5 h-3.5 text-violet-500" />
            TCAD Device & Material
          </div>
          <div className="flex gap-1.5 mb-3">
            <button onClick={() => setDeviceMode('pn')} className={`flex-1 py-1.5 rounded border font-medium ${deviceMode === 'pn' ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'}`}>1D PN Junction</button>
            <button onClick={() => setDeviceMode('mosfet')} className={`flex-1 py-1.5 rounded border font-medium ${deviceMode === 'mosfet' ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'}`}>MOSFET Physics</button>
          </div>
          <label className="flex flex-col gap-1 mb-2">
            <span className="text-slate-500">Semiconductor Material</span>
            <select
              value={material}
              onChange={(e) => setMaterial(e.target.value as SemiconductorMaterialId)}
              className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-medium"
            >
              {Object.values(SEMICONDUCTOR_MATERIALS).map((m) => (
                <option key={m.id} value={m.id}>{m.name} (Eg={m.eg300Ev}eV)</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">Lattice Temperature: <span className="font-mono">{tempK} K ({(tempK - 273.15).toFixed(0)}°C)</span></span>
            <input type="range" min="200" max="500" step="5" value={tempK} onChange={(e) => setTempK(Number(e.target.value))} />
          </label>
        </div>

        {deviceMode === 'pn' ? (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">P-Side Na: <span className="font-mono">1e{naExp} cm⁻³</span></span>
              <input type="range" min="14" max="18" step="0.5" value={naExp} onChange={(e) => setNaExp(Number(e.target.value))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">N-Side Nd: <span className="font-mono">1e{ndExp} cm⁻³</span></span>
              <input type="range" min="14" max="18" step="0.5" value={ndExp} onChange={(e) => setNdExp(Number(e.target.value))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Applied Bias V_a: <span className="font-mono">{vBias.toFixed(2)} V</span></span>
              <input type="range" min="-8" max="0.6" step="0.05" value={vBias} onChange={(e) => setVBias(Number(e.target.value))} />
            </label>
            <div className="flex gap-1.5">
              <button onClick={() => setProfile('abrupt')} className={`flex-1 py-1 rounded border text-[11px] ${profile === 'abrupt' ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`}>Abrupt Step</button>
              <button onClick={() => setProfile('graded')} className={`flex-1 py-1 rounded border text-[11px] ${profile === 'graded' ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`}>Linear/Tanh</button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
              <div className="flex justify-between"><span>Eg(T):</span><span>{pnResult.egEv.toFixed(3)} eV</span></div>
              <div className="flex justify-between"><span>ni(T):</span><span>{pnResult.niCm3.toExponential(2)} cm⁻³</span></div>
              <div className="flex justify-between"><span>V_bi:</span><span className="text-violet-600 dark:text-violet-400 font-semibold">{pnResult.vbiV.toFixed(4)} V</span></div>
              <div className="flex justify-between"><span>W_dep:</span><span>{pnResult.depletionWidthUm.toFixed(3)} µm</span></div>
              <div className="flex justify-between"><span>|E|_max:</span><span>{pnResult.maxEFieldKVPerCm.toFixed(1)} kV/cm</span></div>
              <div className="flex justify-between"><span>BV_avalanche:</span><span>{pnResult.breakdownVoltageV.toFixed(1)} V</span></div>
            </div>
          </div>
        ) : (
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Channel Length L (µm)</span>
              <input type="number" step="0.1" min="0.1" value={lengthUm} onChange={(e) => setLengthUm(Math.max(0.1, Number(e.target.value) || 0.5))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Channel Width W (µm)</span>
              <input type="number" step="1" min="0.5" value={widthUm} onChange={(e) => setWidthUm(Math.max(0.5, Number(e.target.value) || 10))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500">Gate Oxide Tox (nm)</span>
              <input type="number" step="1" min="2" value={toxNm} onChange={(e) => setToxNm(Math.max(2, Number(e.target.value) || 12))} className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono" />
            </label>
            <div className="bg-slate-100 dark:bg-slate-950 p-2.5 rounded border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1">
              <div className="flex justify-between"><span>V_th:</span><span className="text-violet-600 dark:text-violet-400 font-semibold">{mosResult.vthV.toFixed(3)} V</span></div>
              <div className="flex justify-between"><span>C_ox:</span><span>{mosResult.coxUfPerCm2.toFixed(3)} µF/cm²</span></div>
              <div className="flex justify-between"><span>KP (μn·Cox):</span><span>{mosResult.kpUAperV2.toFixed(1)} µA/V²</span></div>
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Extracted SPICE .model Card
          </div>
          <pre className="text-[10px] font-mono p-2 rounded bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 whitespace-pre-wrap break-all">
            {activeSpiceModel}
          </pre>
          <button
            onClick={handleCopyModel}
            className="w-full py-1.5 px-2.5 rounded bg-violet-600 hover:bg-violet-700 text-white font-medium flex items-center justify-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Added to Active Sheet & Copied' : 'Export .model to Active Sheet'}
          </button>
        </div>
      </aside>

      <div className="flex-1 p-4 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-4">
        {deviceMode === 'pn' ? (
          <>
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
              <h3 className="text-xs font-semibold mb-1">1D Energy Band Diagram Ec(x) & Ev(x) [eV]</h3>
              <p className="text-[11px] text-slate-500 mb-2">Solved via Newton-Raphson nonlinear Poisson-Boltzmann ({pnResult.convergenceIterations} iters)</p>
              <svg viewBox="0 0 440 150" className="w-full h-44 bg-slate-950 rounded border border-slate-800">
                <path d={ecPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
                <path d={evPath} fill="none" stroke="#f472b6" strokeWidth="2" />
                <text x="12" y="18" fill="#38bdf8" fontSize="10" fontFamily="IBM Plex Mono">Ec(x)</text>
                <text x="58" y="18" fill="#f472b6" fontSize="10" fontFamily="IBM Plex Mono">Ev(x)</text>
              </svg>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
              <h3 className="text-xs font-semibold mb-1">Electric Field E(x) [kV/cm]</h3>
              <p className="text-[11px] text-slate-500 mb-2">Space-charge depletion peak at x = 0 µm metallurgical junction</p>
              <svg viewBox="0 0 440 150" className="w-full h-44 bg-slate-950 rounded border border-slate-800">
                <line x1="28" y1="132" x2="428" y2="132" stroke="rgba(148,163,184,0.3)" />
                <path d={ePath} fill="none" stroke="#f59e0b" strokeWidth="2" />
              </svg>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
              <h3 className="text-xs font-semibold mb-1">Log10 Carrier Density n(x) & p(x) [cm⁻³]</h3>
              <p className="text-[11px] text-slate-500 mb-2">Majority & minority carrier profiles across depletion region</p>
              <svg viewBox="0 0 440 150" className="w-full h-44 bg-slate-950 rounded border border-slate-800">
                <path d={nPath} fill="none" stroke="#34d399" strokeWidth="2" />
                <path d={pPath} fill="none" stroke="#fb7185" strokeWidth="2" />
                <text x="12" y="18" fill="#34d399" fontSize="10" fontFamily="IBM Plex Mono">log10(n)</text>
                <text x="80" y="18" fill="#fb7185" fontSize="10" fontFamily="IBM Plex Mono">log10(p)</text>
              </svg>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
              <h3 className="text-xs font-semibold mb-1">Depletion Capacitance C(Vr) & Diode I-V</h3>
              <p className="text-[11px] text-slate-500 mb-2">Extracted C0 = {pnResult.cvCurve[0]?.cPf.toFixed(2)} pF</p>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono max-h-40 overflow-y-auto">
                <div>
                  <div className="text-slate-500 mb-1">Reverse C-V</div>
                  {pnResult.cvCurve.filter((_, i) => i % 3 === 0).map((pt) => (
                    <div key={pt.vr} className="flex justify-between border-b border-slate-100 dark:border-slate-800/60 py-0.5">
                      <span>Vr={pt.vr.toFixed(1)}V</span><span>{pt.cPf.toFixed(2)} pF</span>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="text-slate-500 mb-1">Forward I-V</div>
                  {pnResult.ivCurve.filter((pt) => pt.v >= 0 && pt.v <= 1.05).filter((_, i) => i % 3 === 0).map((pt) => (
                    <div key={pt.v} className="flex justify-between border-b border-slate-100 dark:border-slate-800/60 py-0.5">
                      <span>Va={pt.v.toFixed(2)}V</span><span>{pt.iMa.toFixed(2)} mA</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        ) : (
          <>
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 lg:col-span-2">
              <h3 className="text-xs font-semibold mb-1">MOSFET Output Characteristic Families Id vs Vds (Velocity-Saturated)</h3>
              <p className="text-[11px] text-slate-500 mb-2">Vgs stepped 1.0 V to 3.0 V in 0.5 V increments (W/L = {widthUm}/{lengthUm} µm)</p>
              <svg viewBox="0 0 600 220" className="w-full h-56 bg-slate-950 rounded border border-slate-800">
                {(() => {
                  const maxId = Math.max(1e-3, ...mosResult.idVdsFamilies.flatMap((f) => f.points.map((p) => p.idMa)));
                  const colors = ['#64748b', '#38bdf8', '#34d399', '#f59e0b', '#fb7185'];
                  return mosResult.idVdsFamilies.map((fam, fi) => {
                    const d = fam.points
                      .map((p, idx) => {
                        const x = 40 + (p.vds / 3.5) * 530;
                        const y = 195 - (p.idMa / maxId) * 165;
                        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <g key={fam.vgs}>
                        <path d={d} fill="none" stroke={colors[fi % colors.length]} strokeWidth="2" />
                        <text x={45 + fi * 95} y={18} fill={colors[fi % colors.length]} fontSize="10" fontFamily="IBM Plex Mono">
                          Vgs={fam.vgs.toFixed(1)}V
                        </text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
