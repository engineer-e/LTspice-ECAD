import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Plus,
  Ruler,
  Trash2,
} from 'lucide-react';
import { formatEngineeringValue } from '../core/units';
import { SimulationResult, WaveformTrace } from '../core/types';
import {
  computeMeasurements,
  evaluateTraceExpression,
  interpolateYAtX,
} from '../waveform/expressions';

interface WaveformViewerProps {
  simResult: SimulationResult | null;
  traces: WaveformTrace[];
  onAddTrace: (expression: string, paneIndex?: number) => void;
  onRemoveTrace: (id: string) => void;
  onToggleTrace: (id: string) => void;
  onMoveTracePane: (id: string, paneIndex: number) => void;
  onClearTraces: () => void;
}

export const TRACE_COLORS = [
  '#38bdf8', // sky
  '#fbbf24', // amber
  '#34d399', // emerald
  '#f472b6', // pink
  '#a78bfa', // violet
  '#fb7185', // rose
  '#2dd4bf', // teal
  '#f97316', // orange
];

export const WaveformViewer: React.FC<WaveformViewerProps> = ({
  simResult,
  traces,
  onAddTrace,
  onRemoveTrace,
  onToggleTrace,
  onMoveTracePane,
  onClearTraces,
}) => {
  const [paneCount, setPaneCount] = useState(1);
  const [logX, setLogX] = useState(false);
  const [cursorsEnabled, setCursorsEnabled] = useState(true);
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [addTraceOpen, setAddTraceOpen] = useState(false);
  const [exprInput, setExprInput] = useState('');
  const [targetPane, setTargetPane] = useState(0);
  const [selectedMeasureTraceId, setSelectedMeasureTraceId] = useState<string | null>(null);

  // Zoom domain override: null = auto fit
  const [xZoom, setXZoom] = useState<[number, number] | null>(null);
  const [yZooms, setYZooms] = useState<Record<number, [number, number]>>({});

  // Cursor normalized positions [0..1] within current x-domain (or absolute X values)
  const [cursor1Frac, setCursor1Frac] = useState(0.25);
  const [cursor2Frac, setCursor2Frac] = useState(0.65);
  const [draggingCursor, setDraggingCursor] = useState<1 | 2 | null>(null);

  // Drag-box zoom
  const [zoomBox, setZoomBox] = useState<{
    paneIdx: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const paneRefs = useRef<Record<number, SVGSVGElement | null>>({});

  const isAc = simResult?.analysis === 'ac';
  const effectiveLogX = isAc ? true : logX;

  // Global X domain across simulation steps
  const globalXBounds = useMemo<[number, number]>(() => {
    if (!simResult || simResult.steps.length === 0) return [0, 1];
    const xs = simResult.steps[0].xValues;
    if (xs.length === 0) return [0, 1];
    const minX = xs[0];
    const maxX = xs[xs.length - 1];
    if (minX === maxX) return [minX - 0.5, maxX + 0.5];
    return [minX, maxX];
  }, [simResult]);

  const activeXRange: [number, number] = xZoom ?? globalXBounds;

  // Evaluate all visible traces across all steps
  const evaluatedTraces = useMemo(() => {
    if (!simResult || simResult.steps.length === 0) return new Map<string, ReturnType<typeof evaluateTraceExpression>[]>();
    const map = new Map<string, ReturnType<typeof evaluateTraceExpression>[]>();
    for (const tr of traces) {
      const stepSeries = simResult.steps.map((step) => evaluateTraceExpression(tr.expression, step, simResult));
      map.set(tr.id, stepSeries);
    }
    return map;
  }, [simResult, traces]);

  // Helper: map X to SVG pixel [padL .. width - padR]
  const PAD_L = 58;
  const PAD_R = isAc ? 52 : 18;
  const PAD_T = 16;
  const PAD_B = 26;
  const SVG_W = 860;
  const SVG_H = paneCount > 1 ? 195 : 270;
  const plotW = SVG_W - PAD_L - PAD_R;
  const plotH = SVG_H - PAD_T - PAD_B;

  const mapXToPx = (xVal: number): number => {
    const [x0, x1] = activeXRange;
    if (effectiveLogX && x0 > 0 && x1 > 0) {
      const l0 = Math.log10(x0);
      const l1 = Math.log10(x1);
      const lv = Math.log10(Math.max(1e-18, xVal));
      const t = l1 === l0 ? 0.5 : (lv - l0) / (l1 - l0);
      return PAD_L + t * plotW;
    }
    const t = x1 === x0 ? 0.5 : (xVal - x0) / (x1 - x0);
    return PAD_L + t * plotW;
  };

  const mapPxToX = (px: number): number => {
    const t = Math.max(0, Math.min(1, (px - PAD_L) / plotW));
    const [x0, x1] = activeXRange;
    if (effectiveLogX && x0 > 0 && x1 > 0) {
      const l0 = Math.log10(x0);
      const l1 = Math.log10(x1);
      return Math.pow(10, l0 + t * (l1 - l0));
    }
    return x0 + t * (x1 - x0);
  };

  const getCursorXValue = (frac: number): number => {
    const [x0, x1] = activeXRange;
    if (effectiveLogX && x0 > 0 && x1 > 0) {
      const l0 = Math.log10(x0);
      const l1 = Math.log10(x1);
      return Math.pow(10, l0 + frac * (l1 - l0));
    }
    return x0 + frac * (x1 - x0);
  };

  const cursor1X = getCursorXValue(cursor1Frac);
  const cursor2X = getCursorXValue(cursor2Frac);

  const primaryCursorTrace = useMemo(() => {
    const vis = traces.filter((t) => t.visible);
    if (selectedMeasureTraceId) {
      const found = vis.find((t) => t.id === selectedMeasureTraceId);
      if (found) return found;
    }
    return vis[0] ?? null;
  }, [traces, selectedMeasureTraceId]);

  const cursorReadout = useMemo(() => {
    if (!primaryCursorTrace || !simResult) return null;
    const seriesList = evaluatedTraces.get(primaryCursorTrace.id);
    if (!seriesList || seriesList.length === 0) return null;
    const s = seriesList[0];
    const y1 = interpolateYAtX(s.x, s.y, cursor1X);
    const y2 = interpolateYAtX(s.x, s.y, cursor2X);
    const dx = cursor2X - cursor1X;
    const dy = y2 - y1;
    return {
      expr: primaryCursorTrace.expression,
      unit: s.unit,
      x1: cursor1X,
      y1,
      x2: cursor2X,
      y2,
      dx,
      dy,
      invDx: Math.abs(dx) > 1e-18 ? 1 / Math.abs(dx) : null,
      slope: Math.abs(dx) > 1e-18 ? dy / dx : null,
    };
  }, [primaryCursorTrace, simResult, evaluatedTraces, cursor1X, cursor2X]);

  const handleExportCsv = () => {
    if (!simResult || simResult.steps.length === 0) return;
    const step = simResult.steps[0];
    const visTraces = traces.filter((t) => t.visible);
    const header = [
      `${simResult.xLabel}(${simResult.xUnit})`,
      ...visTraces.map((t) => t.expression),
    ];
    const evals = visTraces.map((t) => evaluatedTraces.get(t.id)?.[0]);
    const rows = [header.join(',')];
    for (let i = 0; i < step.xValues.length; i++) {
      const cols = [
        String(step.xValues[i]),
        ...evals.map((ev) => String(ev?.y[i] ?? 0)),
      ];
      rows.push(cols.join(','));
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voltforge_waveforms_${simResult.analysis}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetZoom = () => {
    setXZoom(null);
    setYZooms({});
  };

  if (!simResult) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-[#0B0F17] text-slate-400 px-6 text-center">
        <Activity className="w-8 h-8 mb-2.5 text-slate-600" />
        <p className="text-sm font-medium text-slate-300">No Simulation Waveforms Loaded</p>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          Run a simulation (F5 or Run button), then click any net or component on the schematic with the Probe tool—or add a trace expression directly.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#0B0F17] text-slate-200 select-none overflow-hidden">
      {/* Waveform Top Toolbar */}
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-[#111827] border-b border-slate-800 text-xs shrink-0 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setAddTraceOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Trace
          </button>
          <button
            onClick={() => setPaneCount((p) => Math.min(4, p + 1))}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 transition-colors whitespace-nowrap"
          >
            + Plot Pane
          </button>
          {paneCount > 1 && (
            <button
              onClick={() => setPaneCount((p) => Math.max(1, p - 1))}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 transition-colors whitespace-nowrap"
            >
              - Pane
            </button>
          )}
          <button
            onClick={resetZoom}
            className="flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 transition-colors whitespace-nowrap"
            title="Zoom to fit all data"
          >
            <Maximize2 className="w-3 h-3" />
            Zoom Fit
          </button>
          {!isAc && (
            <button
              onClick={() => setLogX((v) => !v)}
              className={`px-2 py-1 rounded border transition-colors whitespace-nowrap ${
                logX
                  ? 'bg-sky-900/60 border-sky-600 text-sky-300'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Log X
            </button>
          )}
          <button
            onClick={() => setCursorsEnabled((c) => !c)}
            className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors whitespace-nowrap ${
              cursorsEnabled
                ? 'bg-amber-950/60 border-amber-600/70 text-amber-300'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Crosshair className="w-3 h-3" />
            Cursors
          </button>
          <button
            onClick={() => setShowMeasurements((m) => !m)}
            className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors whitespace-nowrap ${
              showMeasurements
                ? 'bg-emerald-950/60 border-emerald-600/70 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Ruler className="w-3 h-3" />
            Measurements
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {traces.length > 0 && (
            <button
              onClick={onClearTraces}
              className="flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-300 rounded border border-slate-700 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          )}
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 transition-colors whitespace-nowrap"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
        </div>
      </div>

      {/* Main Plot + Trace Legend Split */}
      <div className="flex-1 min-h-0 flex">
        {/* Left/Center Stacked Oscilloscope Panes */}
        <div className="flex-1 min-w-0 flex flex-col overflow-y-auto">
          {Array.from({ length: paneCount }).map((_, paneIdx) => {
            const paneTraces = traces.filter((t) => Math.min(paneCount - 1, t.paneIndex) === paneIdx);
            const visiblePaneTraces = paneTraces.filter((t) => t.visible);

            // Compute Y bounds for this pane
            let yMin = Infinity;
            let yMax = -Infinity;
            for (const tr of visiblePaneTraces) {
              const stepArr = evaluatedTraces.get(tr.id) ?? [];
              for (const s of stepArr) {
                for (let i = 0; i < s.x.length; i++) {
                  if (s.x[i] < activeXRange[0] || s.x[i] > activeXRange[1]) continue;
                  const val = s.y[i];
                  if (Number.isFinite(val)) {
                    if (val < yMin) yMin = val;
                    if (val > yMax) yMax = val;
                  }
                }
              }
            }
            if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
              yMin = -5;
              yMax = 5;
            } else if (Math.abs(yMax - yMin) < 1e-9) {
              const pad = Math.max(0.5, Math.abs(yMin) * 0.2);
              yMin -= pad;
              yMax += pad;
            } else {
              const pad = (yMax - yMin) * 0.08;
              yMin -= pad;
              yMax += pad;
            }

            const activeYRange = yZooms[paneIdx] ?? [yMin, yMax];
            const [y0, y1] = activeYRange;

            const mapYToPx = (val: number): number => {
              const frac = y1 === y0 ? 0.5 : (val - y0) / (y1 - y0);
              return PAD_T + plotH - frac * plotH;
            };

            const mapPhaseToPx = (deg: number): number => {
              const frac = (deg + 180) / 360;
              return PAD_T + plotH - frac * plotH;
            };

            const xTicks = 6;
            const yTicks = 5;

            const c1Px = mapXToPx(cursor1X);
            const c2Px = mapXToPx(cursor2X);

            const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
              const svg = paneRefs.current[paneIdx];
              if (!svg) return;
              const rect = svg.getBoundingClientRect();
              const sx = ((e.clientX - rect.left) / rect.width) * SVG_W;
              const sy = ((e.clientY - rect.top) / rect.height) * SVG_H;

              if (cursorsEnabled) {
                if (Math.abs(sx - c1Px) < 8) {
                  setDraggingCursor(1);
                  return;
                }
                if (Math.abs(sx - c2Px) < 8) {
                  setDraggingCursor(2);
                  return;
                }
              }
              if (sx >= PAD_L && sx <= PAD_L + plotW && sy >= PAD_T && sy <= PAD_T + plotH) {
                setZoomBox({ paneIdx, x1: sx, y1: sy, x2: sx, y2: sy });
              }
            };

            const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
              const svg = paneRefs.current[paneIdx];
              if (!svg) return;
              const rect = svg.getBoundingClientRect();
              const sx = ((e.clientX - rect.left) / rect.width) * SVG_W;
              const sy = ((e.clientY - rect.top) / rect.height) * SVG_H;

              if (draggingCursor) {
                const frac = Math.max(0, Math.min(1, (sx - PAD_L) / plotW));
                if (draggingCursor === 1) setCursor1Frac(frac);
                else setCursor2Frac(frac);
                return;
              }
              if (zoomBox && zoomBox.paneIdx === paneIdx) {
                setZoomBox({ ...zoomBox, x2: sx, y2: sy });
              }
            };

            const handleSvgMouseUp = () => {
              if (draggingCursor) {
                setDraggingCursor(null);
              }
              if (zoomBox && zoomBox.paneIdx === paneIdx) {
                const dx = Math.abs(zoomBox.x2 - zoomBox.x1);
                const dy = Math.abs(zoomBox.y2 - zoomBox.y1);
                if (dx > 12 && dy > 10) {
                  const nx1 = mapPxToX(Math.min(zoomBox.x1, zoomBox.x2));
                  const nx2 = mapPxToX(Math.max(zoomBox.x1, zoomBox.x2));
                  const yTop = Math.min(zoomBox.y1, zoomBox.y2);
                  const yBot = Math.max(zoomBox.y1, zoomBox.y2);
                  const nyMax = y0 + (1 - (yTop - PAD_T) / plotH) * (y1 - y0);
                  const nyMin = y0 + (1 - (yBot - PAD_T) / plotH) * (y1 - y0);
                  setXZoom([nx1, nx2]);
                  setYZooms((prev) => ({ ...prev, [paneIdx]: [nyMin, nyMax] }));
                }
                setZoomBox(null);
              }
            };

            return (
              <div
                key={paneIdx}
                className="relative flex-1 min-h-[170px] border-b border-slate-800/90 last:border-b-0"
              >
                <svg
                  ref={(el) => {
                    paneRefs.current[paneIdx] = el;
                  }}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  preserveAspectRatio="none"
                  className="w-full h-full block cursor-crosshair"
                  onMouseDown={handleSvgMouseDown}
                  onMouseMove={handleSvgMouseMove}
                  onMouseUp={handleSvgMouseUp}
                  onMouseLeave={handleSvgMouseUp}
                  onDoubleClick={resetZoom}
                >
                  <defs>
                    <clipPath id={`clip-pane-${paneIdx}`}>
                      <rect x={PAD_L} y={PAD_T} width={plotW} height={plotH} />
                    </clipPath>
                  </defs>

                  {/* Grid lines */}
                  {Array.from({ length: yTicks + 1 }).map((_, i) => {
                    const frac = i / yTicks;
                    const py = PAD_T + plotH - frac * plotH;
                    const val = y0 + frac * (y1 - y0);
                    return (
                      <g key={`yg_${i}`}>
                        <line
                          x1={PAD_L}
                          y1={py}
                          x2={PAD_L + plotW}
                          y2={py}
                          stroke="#1e293b"
                          strokeDasharray="2 3"
                          strokeWidth={0.8}
                        />
                        <text
                          x={PAD_L - 6}
                          y={py + 3}
                          textAnchor="end"
                          fontSize={9.5}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#94a3b8"
                        >
                          {formatEngineeringValue(val, '', 3)}
                        </text>
                        {isAc && (
                          <text
                            x={PAD_L + plotW + 6}
                            y={py + 3}
                            textAnchor="start"
                            fontSize={9}
                            fontFamily="IBM Plex Mono, monospace"
                            fill="#64748b"
                          >
                            {Math.round(-180 + frac * 360)}°
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Zero axis line */}
                  {y0 < 0 && y1 > 0 && (
                    <line
                      x1={PAD_L}
                      y1={mapYToPx(0)}
                      x2={PAD_L + plotW}
                      y2={mapYToPx(0)}
                      stroke="#334155"
                      strokeWidth={1}
                    />
                  )}

                  {Array.from({ length: xTicks + 1 }).map((_, i) => {
                    const frac = i / xTicks;
                    const px = PAD_L + frac * plotW;
                    const val = getCursorXValue(frac);
                    return (
                      <g key={`xg_${i}`}>
                        <line
                          x1={px}
                          y1={PAD_T}
                          x2={px}
                          y2={PAD_T + plotH}
                          stroke="#1e293b"
                          strokeDasharray="2 3"
                          strokeWidth={0.8}
                        />
                        <text
                          x={px}
                          y={PAD_T + plotH + 14}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontFamily="IBM Plex Mono, monospace"
                          fill="#94a3b8"
                        >
                          {formatEngineeringValue(val, simResult.xUnit, 3)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Plot border */}
                  <rect
                    x={PAD_L}
                    y={PAD_T}
                    width={plotW}
                    height={plotH}
                    fill="none"
                    stroke="#334155"
                    strokeWidth={1}
                  />

                  {/* Waveforms */}
                  <g clipPath={`url(#clip-pane-${paneIdx})`}>
                    {visiblePaneTraces.map((tr) => {
                      const stepList = evaluatedTraces.get(tr.id) ?? [];
                      return stepList.map((series, sIdx) => {
                        if (series.x.length === 0) return null;
                        // Decimate only if > 2500 points for smooth SVG rendering
                        const stride = Math.max(1, Math.floor(series.x.length / 2000));
                        let dMag = '';
                        let dPhase = '';
                        for (let i = 0; i < series.x.length; i += stride) {
                          const px = mapXToPx(series.x[i]);
                          const py = mapYToPx(series.y[i]);
                          dMag += `${i === 0 ? 'M' : 'L'}${px.toFixed(2)},${py.toFixed(2)}`;
                          if (series.phaseDeg) {
                            const pp = mapPhaseToPx(series.phaseDeg[i]);
                            dPhase += `${i === 0 ? 'M' : 'L'}${px.toFixed(2)},${pp.toFixed(2)}`;
                          }
                        }
                        const opacity = sIdx === 0 ? 1 : Math.max(0.35, 0.85 - sIdx * 0.12);
                        return (
                          <g key={`${tr.id}_s${sIdx}`} opacity={opacity}>
                            <path
                              d={dMag}
                              fill="none"
                              stroke={tr.color}
                              strokeWidth={1.7}
                              strokeDasharray={sIdx > 0 ? '4 2' : undefined}
                            />
                            {dPhase && (
                              <path
                                d={dPhase}
                                fill="none"
                                stroke={tr.color}
                                strokeWidth={1.2}
                                strokeDasharray="3 3"
                                opacity={0.65}
                              />
                            )}
                          </g>
                        );
                      });
                    })}
                  </g>

                  {/* Dual Cursors */}
                  {cursorsEnabled && (
                    <g>
                      <line
                        x1={c1Px}
                        y1={PAD_T}
                        x2={c1Px}
                        y2={PAD_T + plotH}
                        stroke="#fbbf24"
                        strokeWidth={1.1}
                        strokeDasharray="4 2"
                      />
                      <rect x={c1Px - 7} y={PAD_T} width={14} height={13} rx={2} fill="#fbbf24" />
                      <text x={c1Px} y={PAD_T + 10} textAnchor="middle" fontSize={9} fontWeight="bold" fill="#0f172a">
                        1
                      </text>

                      <line
                        x1={c2Px}
                        y1={PAD_T}
                        x2={c2Px}
                        y2={PAD_T + plotH}
                        stroke="#38bdf8"
                        strokeWidth={1.1}
                        strokeDasharray="4 2"
                      />
                      <rect x={c2Px - 7} y={PAD_T} width={14} height={13} rx={2} fill="#38bdf8" />
                      <text x={c2Px} y={PAD_T + 10} textAnchor="middle" fontSize={9} fontWeight="bold" fill="#0f172a">
                        2
                      </text>
                    </g>
                  )}

                  {/* Zoom Rectangle */}
                  {zoomBox && zoomBox.paneIdx === paneIdx && (
                    <rect
                      x={Math.min(zoomBox.x1, zoomBox.x2)}
                      y={Math.min(zoomBox.y1, zoomBox.y2)}
                      width={Math.abs(zoomBox.x2 - zoomBox.x1)}
                      height={Math.abs(zoomBox.y2 - zoomBox.y1)}
                      fill="rgba(56, 189, 248, 0.14)"
                      stroke="#38bdf8"
                      strokeWidth={1}
                    />
                  )}
                </svg>

                {/* Pane Top-Left Trace Chips */}
                <div className="pointer-events-none absolute top-1.5 left-16 flex flex-wrap items-center gap-2">
                  {paneTraces.length === 0 ? (
                    <span className="text-[11px] font-mono text-slate-500">
                      Pane {paneIdx + 1}: click Add Trace or Probe schematic
                    </span>
                  ) : (
                    paneTraces.map((tr) => (
                      <span
                        key={tr.id}
                        className={`text-[11px] font-mono font-medium px-1.5 py-0.5 rounded bg-slate-900/80 ${
                          tr.visible ? '' : 'opacity-40 line-through'
                        }`}
                        style={{ color: tr.color }}
                      >
                        {tr.expression}
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Sidebar: Active Traces & Cursor/Measurement HUD */}
        <div className="w-72 shrink-0 border-l border-slate-800 bg-[#0F1522] flex flex-col overflow-hidden">
          {/* Trace List */}
          <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Active Traces ({traces.length})</span>
            <span className="text-[11px] font-mono text-slate-400">{simResult.analysis.toUpperCase()}</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
            {traces.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                No traces plotted yet. Click <span className="text-sky-400">Add Trace</span> or click a net on the schematic.
              </div>
            ) : (
              traces.map((tr) => (
                <div
                  key={tr.id}
                  onClick={() => setSelectedMeasureTraceId(tr.id)}
                  className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    primaryCursorTrace?.id === tr.id ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: tr.color }} />
                    <span className="text-xs font-mono text-slate-100 truncate">{tr.expression}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {paneCount > 1 && (
                      <select
                        value={Math.min(paneCount - 1, tr.paneIndex)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onMoveTracePane(tr.id, Number(e.target.value))}
                        className="bg-slate-900 border border-slate-700 rounded text-[10px] px-1 py-0.5 text-slate-300"
                        title="Target plot pane"
                      >
                        {Array.from({ length: paneCount }).map((_, idx) => (
                          <option key={idx} value={idx}>
                            P{idx + 1}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleTrace(tr.id);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-100"
                      title={tr.visible ? 'Hide trace' : 'Show trace'}
                    >
                      {tr.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveTrace(tr.id);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-400"
                      title="Remove trace"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Cursor Readout */}
          {cursorsEnabled && cursorReadout && (
            <div className="border-t border-slate-800 px-3 py-2.5 bg-[#0C111C] text-[11px] font-mono-tabular space-y-1">
              <div className="flex items-center justify-between text-slate-300 font-semibold mb-1">
                <span>Cursors · {cursorReadout.expr}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-400">C1: {formatEngineeringValue(cursorReadout.x1, simResult.xUnit, 4)}</span>
                <span className="text-slate-200">{formatEngineeringValue(cursorReadout.y1, cursorReadout.unit, 4)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sky-400">C2: {formatEngineeringValue(cursorReadout.x2, simResult.xUnit, 4)}</span>
                <span className="text-slate-200">{formatEngineeringValue(cursorReadout.y2, cursorReadout.unit, 4)}</span>
              </div>
              <div className="pt-1 border-t border-slate-800/80 grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-400">
                <span>ΔX: {formatEngineeringValue(cursorReadout.dx, simResult.xUnit, 3)}</span>
                <span>ΔY: {formatEngineeringValue(cursorReadout.dy, cursorReadout.unit, 3)}</span>
                {cursorReadout.invDx !== null && simResult.analysis === 'tran' && (
                  <span>1/ΔT: {formatEngineeringValue(cursorReadout.invDx, 'Hz', 3)}</span>
                )}
                {cursorReadout.slope !== null && (
                  <span>Slope: {formatEngineeringValue(cursorReadout.slope, '', 3)}</span>
                )}
              </div>
            </div>
          )}

          {/* Measurements Summary */}
          {showMeasurements && primaryCursorTrace && evaluatedTraces.get(primaryCursorTrace.id)?.[0] && (
            <div className="border-t border-slate-800 px-3 py-2.5 bg-[#0A0E17] text-[11px] font-mono-tabular">
              {(() => {
                const series = evaluatedTraces.get(primaryCursorTrace.id)![0];
                const m = computeMeasurements(series);
                return (
                  <div className="space-y-1">
                    <div className="text-emerald-400 font-semibold mb-1">
                      Measurements · {primaryCursorTrace.expression}
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-300">
                      <span>Max: {formatEngineeringValue(m.max, series.unit, 4)}</span>
                      <span>Min: {formatEngineeringValue(m.min, series.unit, 4)}</span>
                      <span>P-P: {formatEngineeringValue(m.pp, series.unit, 4)}</span>
                      <span>Avg: {formatEngineeringValue(m.avg, series.unit, 4)}</span>
                      <span>RMS: {formatEngineeringValue(m.rms, series.unit, 4)}</span>
                      {m.freqHz !== null && <span>Freq: {formatEngineeringValue(m.freqHz, 'Hz', 4)}</span>}
                      {m.riseTimeS !== null && <span>Rise: {formatEngineeringValue(m.riseTimeS, 's', 3)}</span>}
                      {m.fallTimeS !== null && <span>Fall: {formatEngineeringValue(m.fallTimeS, 's', 3)}</span>}
                      {m.bw3dbHz !== null && <span>-3dB: {formatEngineeringValue(m.bw3dbHz, 'Hz', 4)}</span>}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Add Trace Modal */}
      {addTraceOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-lg shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Add Trace Expression</h3>
              <button onClick={() => setAddTraceOpen(false)} className="text-slate-400 hover:text-slate-200 text-xs">
                Close
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Expression (e.g., V(out), V(in)-V(out), V(out)*I(R1), d(V(out)), db(V(out)))
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={exprInput}
                    onChange={(e) => setExprInput(e.target.value)}
                    placeholder="V(out)"
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-3 py-1.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-sky-500"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && exprInput.trim()) {
                        onAddTrace(exprInput.trim(), targetPane);
                        setExprInput('');
                        setAddTraceOpen(false);
                      }
                    }}
                  />
                  {paneCount > 1 && (
                    <select
                      value={targetPane}
                      onChange={(e) => setTargetPane(Number(e.target.value))}
                      className="bg-slate-950 border border-slate-700 rounded px-2 text-xs text-slate-200"
                    >
                      {Array.from({ length: paneCount }).map((_, idx) => (
                        <option key={idx} value={idx}>
                          Pane {idx + 1}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400 mb-1.5">Available Node Voltages & Branch Currents</div>
                <div className="max-h-44 overflow-y-auto grid grid-cols-3 gap-1.5 p-2 bg-slate-950 border border-slate-800 rounded">
                  {simResult.availableVoltages.map((n) => (
                    <button
                      key={`v_${n}`}
                      onClick={() => {
                        onAddTrace(`V(${n})`, targetPane);
                        setAddTraceOpen(false);
                      }}
                      className="text-left px-2 py-1 rounded bg-slate-900 hover:bg-sky-950/60 border border-slate-800 hover:border-sky-600/50 text-xs font-mono text-sky-300 truncate"
                    >
                      V({n})
                    </button>
                  ))}
                  {simResult.availableCurrents.map((r) => (
                    <button
                      key={`i_${r}`}
                      onClick={() => {
                        onAddTrace(`I(${r})`, targetPane);
                        setAddTraceOpen(false);
                      }}
                      className="text-left px-2 py-1 rounded bg-slate-900 hover:bg-amber-950/60 border border-slate-800 hover:border-amber-600/50 text-xs font-mono text-amber-300 truncate"
                    >
                      I({r})
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex justify-end gap-2">
              <button
                onClick={() => setAddTraceOpen(false)}
                className="px-3 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (exprInput.trim()) {
                    onAddTrace(exprInput.trim(), targetPane);
                    setExprInput('');
                    setAddTraceOpen(false);
                  }
                }}
                className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium"
              >
                Plot Trace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
