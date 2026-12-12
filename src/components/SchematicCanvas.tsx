import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COMPONENT_CATALOG, getComponentPinsWorld, transformPinOffset } from '../components_lib/catalog';
import { formatEngineeringValue } from '../core/units';
import {
  ComponentKind,
  ConnectivityResult,
  EditorTool,
  GridPoint,
  PlacedComponent,
  SchematicDocument,
  SchematicText,
  SimulationResult,
  WireSegment,
} from '../core/types';
import { ComponentSymbolSvg } from './ComponentSymbolSvg';

const GRID = 16;

interface SchematicCanvasProps {
  doc: SchematicDocument;
  connectivity: ConnectivityResult;
  simResult: SimulationResult | null;
  activeTool: EditorTool;
  placingKind: ComponentKind | null;
  placingRotation: 0 | 90 | 180 | 270;
  placingMirrored: boolean;
  selectedIds: string[];
  highlightedNet: string | null;
  showGrid: boolean;
  showPinDots: boolean;
  showOpLabels: boolean;
  onSelectIds: (ids: string[]) => void;
  onPlaceComponent: (x: number, y: number) => void;
  onAddWireSegments: (segs: Array<Omit<WireSegment, 'id'>>) => void;
  onMoveSelection: (dx: number, dy: number) => void;
  onDeleteIds: (ids: string[]) => void;
  onEditComponent: (comp: PlacedComponent) => void;
  onEditText: (text: SchematicText) => void;
  onAddText: (x: number, y: number, type: 'directive' | 'comment') => void;
  onProbeNet: (netName: string, differentialRef?: string) => void;
  onProbeCurrent: (compRef: string) => void;
  onCancelTool: () => void;
  onRotateAction: () => void;
  onMirrorAction: () => void;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  pan: { x: number; y: number };
  setPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
}

export const SchematicCanvas: React.FC<SchematicCanvasProps> = ({
  doc,
  connectivity,
  simResult,
  activeTool,
  placingKind,
  placingRotation,
  placingMirrored,
  selectedIds,
  highlightedNet,
  showGrid,
  showPinDots,
  showOpLabels,
  onSelectIds,
  onPlaceComponent,
  onAddWireSegments,
  onMoveSelection,
  onDeleteIds,
  onEditComponent,
  onEditText,
  onAddText,
  onProbeNet,
  onProbeCurrent,
  onCancelTool,
  onRotateAction,
  onMirrorAction,
  zoom,
  setZoom,
  pan,
  setPan,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mouseGrid, setMouseGrid] = useState<GridPoint>({ x: 0, y: 0 });
  const [wireStart, setWireStart] = useState<GridPoint | null>(null);
  const [wireFlipL, setWireFlipL] = useState(false);

  const [isPanning, setIsPanning] = useState(false);
  const panAnchor = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [dragState, setDragState] = useState<{
    startGrid: GridPoint;
    lastDx: number;
    lastDy: number;
  } | null>(null);

  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const [hoveredNet, setHoveredNet] = useState<string | null>(null);
  const [hoveredCompId, setHoveredCompId] = useState<string | null>(null);

  const screenToGrid = useCallback(
    (clientX: number, clientY: number): { gx: number; gy: number; wx: number; wy: number } => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { gx: 0, gy: 0, wx: 0, wy: 0 };
      const wx = (clientX - rect.left - pan.x) / zoom;
      const wy = (clientY - rect.top - pan.y) / zoom;
      return {
        gx: Math.round(wx / GRID),
        gy: Math.round(wy / GRID),
        wx,
        wy,
      };
    },
    [pan, zoom]
  );

  // Build quick lookup from grid coordinate -> net name for probing & hover highlight
  const pointToNet = useMemo(() => {
    const map = new Map<string, string>();
    for (const net of connectivity.nets) {
      for (const p of net.pins) {
        map.set(`${p.x},${p.y}`, net.name);
      }
      for (const j of net.junctions) {
        map.set(`${j.x},${j.y}`, net.name);
      }
    }
    return map;
  }, [connectivity]);

  const findNetAtPoint = useCallback(
    (gx: number, gy: number, wx: number, wy: number): string | null => {
      const exact = pointToNet.get(`${gx},${gy}`);
      if (exact) return exact;
      // Check wire proximity (within 8 world px)
      const tol = 8 / GRID;
      for (const w of doc.wires) {
        const minX = Math.min(w.x1, w.x2) - tol;
        const maxX = Math.max(w.x1, w.x2) + tol;
        const minY = Math.min(w.y1, w.y2) - tol;
        const maxY = Math.max(w.y1, w.y2) + tol;
        const gxF = wx / GRID;
        const gyF = wy / GRID;
        if (gxF >= minX && gxF <= maxX && gyF >= minY && gyF <= maxY) {
          // Distance to segment
          const dx = w.x2 - w.x1;
          const dy = w.y2 - w.y1;
          const lenSq = dx * dx + dy * dy;
          if (lenSq > 0) {
            const t = Math.max(0, Math.min(1, ((gxF - w.x1) * dx + (gyF - w.y1) * dy) / lenSq));
            const px = w.x1 + t * dx;
            const py = w.y1 + t * dy;
            if (Math.hypot(gxF - px, gyF - py) <= tol) {
              return connectivity.wireNetMap[w.id] ?? null;
            }
          }
        }
      }
      return null;
    },
    [pointToNet, doc.wires, connectivity.wireNetMap]
  );

  const findComponentAt = useCallback(
    (wx: number, wy: number): PlacedComponent | null => {
      const gxF = wx / GRID;
      const gyF = wy / GRID;
      for (let i = doc.components.length - 1; i >= 0; i--) {
        const c = doc.components[i];
        const hitRadius = c.kind === 'OPAMP' || c.kind === 'COMP' ? 2.4 : c.kind === 'GND' ? 1.5 : 1.75;
        if (Math.abs(gxF - c.x) <= hitRadius && Math.abs(gyF - c.y) <= hitRadius) {
          return c;
        }
      }
      return null;
    },
    [doc.components]
  );

  const findWireAt = useCallback(
    (wx: number, wy: number): WireSegment | null => {
      const gxF = wx / GRID;
      const gyF = wy / GRID;
      const tol = 0.45;
      for (const w of doc.wires) {
        const dx = w.x2 - w.x1;
        const dy = w.y2 - w.y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) continue;
        const t = Math.max(0, Math.min(1, ((gxF - w.x1) * dx + (gyF - w.y1) * dy) / lenSq));
        const px = w.x1 + t * dx;
        const py = w.y1 + t * dy;
        if (Math.hypot(gxF - px, gyF - py) <= tol) {
          return w;
        }
      }
      return null;
    },
    [doc.wires]
  );

  const findTextAt = useCallback(
    (wx: number, wy: number): SchematicText | null => {
      const gxF = wx / GRID;
      const gyF = wy / GRID;
      for (let i = doc.texts.length - 1; i >= 0; i--) {
        const t = doc.texts[i];
        const widthGrid = Math.max(4, t.text.length * 0.48);
        if (gxF >= t.x - 0.5 && gxF <= t.x + widthGrid && gyF >= t.y - 1.2 && gyF <= t.y + 0.6) {
          return t;
        }
      }
      return null;
    },
    [doc.texts]
  );

  // Keyboard shortcuts while canvas is active
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'Escape') {
        if (wireStart) {
          setWireStart(null);
        } else {
          onCancelTool();
        }
      } else if (e.key === ' ' && wireStart) {
        e.preventDefault();
        setWireFlipL((f) => !f);
      } else if ((e.key === 'r' || e.key === 'R') && (e.ctrlKey || e.metaKey || activeTool === 'place' || selectedIds.length > 0)) {
        e.preventDefault();
        onRotateAction();
      } else if ((e.key === 'e' || e.key === 'E') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        onMirrorAction();
      } else if ((e.key === 'm' || e.key === 'M') && (activeTool === 'place' || selectedIds.length > 0)) {
        e.preventDefault();
        onMirrorAction();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wireStart, activeTool, selectedIds.length, onCancelTool, onRotateAction, onMirrorAction]);

  // Clear wireStart if tool switches away from wire
  useEffect(() => {
    if (activeTool !== 'wire') setWireStart(null);
  }, [activeTool]);

  const computeWireSegments = useCallback(
    (start: GridPoint, end: GridPoint, flip: boolean): Array<Omit<WireSegment, 'id'>> => {
      if (start.x === end.x && start.y === end.y) return [];
      if (start.x === end.x || start.y === end.y) {
        return [{ x1: start.x, y1: start.y, x2: end.x, y2: end.y }];
      }
      const corner = flip ? { x: start.x, y: end.y } : { x: end.x, y: start.y };
      return [
        { x1: start.x, y1: start.y, x2: corner.x, y2: corner.y },
        { x1: corner.x, y1: corner.y, x2: end.x, y2: end.y },
      ];
    },
    []
  );

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.max(0.3, Math.min(3.5, zoom * factor));
    const ratio = nextZoom / zoom;
    setPan({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // Middle mouse or Pan tool or Alt+Drag -> Pan
    if (e.button === 1 || activeTool === 'pan' || (e.button === 0 && e.altKey && activeTool !== 'probe')) {
      e.preventDefault();
      setIsPanning(true);
      panAnchor.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      return;
    }

    // Right click cancels wire/place tool or opens context edit
    if (e.button === 2) {
      e.preventDefault();
      if (wireStart) {
        setWireStart(null);
      } else if (activeTool === 'place' || activeTool === 'wire') {
        onCancelTool();
      } else {
        const { wx, wy } = screenToGrid(e.clientX, e.clientY);
        const comp = findComponentAt(wx, wy);
        if (comp) {
          onSelectIds([comp.id]);
          onEditComponent(comp);
        }
      }
      return;
    }

    if (e.button !== 0) return;

    const { gx, gy, wx, wy } = screenToGrid(e.clientX, e.clientY);

    if (activeTool === 'place' && placingKind) {
      onPlaceComponent(gx, gy);
      return;
    }

    if (activeTool === 'directive' || activeTool === 'comment') {
      onAddText(gx, gy, activeTool);
      return;
    }

    if (activeTool === 'wire') {
      if (!wireStart) {
        setWireStart({ x: gx, y: gy });
      } else {
        const segs = computeWireSegments(wireStart, { x: gx, y: gy }, wireFlipL);
        if (segs.length > 0) {
          onAddWireSegments(segs);
        }
        // Check if destination is a pin or existing wire; if so, finish chain like LTspice, else continue
        const hitPin = doc.components.some((c) => getComponentPinsWorld(c).some((p) => p.x === gx && p.y === gy));
        const hitWire = doc.wires.some(
          (w) => (w.x1 === gx && w.y1 === gy) || (w.x2 === gx && w.y2 === gy)
        );
        if (hitPin || hitWire) {
          setWireStart(null);
        } else {
          setWireStart({ x: gx, y: gy });
        }
      }
      return;
    }

    if (activeTool === 'probe') {
      const comp = findComponentAt(wx, wy);
      if (comp && comp.kind !== 'GND' && comp.kind !== 'LABEL') {
        onProbeCurrent(comp.ref);
        return;
      }
      const net = findNetAtPoint(gx, gy, wx, wy);
      if (net && net !== '0') {
        onProbeNet(net);
      }
      return;
    }

    if (activeTool === 'delete') {
      const comp = findComponentAt(wx, wy);
      if (comp) {
        onDeleteIds([comp.id]);
        return;
      }
      const txt = findTextAt(wx, wy);
      if (txt) {
        onDeleteIds([txt.id]);
        return;
      }
      const w = findWireAt(wx, wy);
      if (w) {
        onDeleteIds([w.id]);
      }
      return;
    }

    // Select / Move tool
    const comp = findComponentAt(wx, wy);
    if (comp) {
      let nextSel = selectedIds;
      if (e.shiftKey) {
        nextSel = selectedIds.includes(comp.id)
          ? selectedIds.filter((id) => id !== comp.id)
          : [...selectedIds, comp.id];
        onSelectIds(nextSel);
      } else if (!selectedIds.includes(comp.id)) {
        nextSel = [comp.id];
        onSelectIds(nextSel);
      }
      setDragState({ startGrid: { x: gx, y: gy }, lastDx: 0, lastDy: 0 });
      return;
    }

    const txt = findTextAt(wx, wy);
    if (txt) {
      const nextSel = e.shiftKey
        ? selectedIds.includes(txt.id)
          ? selectedIds.filter((id) => id !== txt.id)
          : [...selectedIds, txt.id]
        : [txt.id];
      onSelectIds(nextSel);
      setDragState({ startGrid: { x: gx, y: gy }, lastDx: 0, lastDy: 0 });
      return;
    }

    const w = findWireAt(wx, wy);
    if (w) {
      const nextSel = e.shiftKey
        ? selectedIds.includes(w.id)
          ? selectedIds.filter((id) => id !== w.id)
          : [...selectedIds, w.id]
        : [w.id];
      onSelectIds(nextSel);
      return;
    }

    // Empty canvas -> start marquee selection
    if (!e.shiftKey) onSelectIds([]);
    setMarquee({ x1: wx, y1: wy, x2: wx, y2: wy });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning && panAnchor.current) {
      setPan({
        x: panAnchor.current.panX + (e.clientX - panAnchor.current.x),
        y: panAnchor.current.panY + (e.clientY - panAnchor.current.y),
      });
      return;
    }

    const { gx, gy, wx, wy } = screenToGrid(e.clientX, e.clientY);
    setMouseGrid({ x: gx, y: gy });

    if (dragState && selectedIds.length > 0) {
      const dx = gx - dragState.startGrid.x;
      const dy = gy - dragState.startGrid.y;
      if (dx !== dragState.lastDx || dy !== dragState.lastDy) {
        onMoveSelection(dx - dragState.lastDx, dy - dragState.lastDy);
        setDragState({ ...dragState, lastDx: dx, lastDy: dy });
      }
      return;
    }

    if (marquee) {
      setMarquee({ ...marquee, x2: wx, y2: wy });
      return;
    }

    const comp = findComponentAt(wx, wy);
    setHoveredCompId(comp?.id ?? null);
    const net = findNetAtPoint(gx, gy, wx, wy);
    setHoveredNet(net);
  };

  const handleMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
      panAnchor.current = null;
    }
    if (dragState) {
      setDragState(null);
    }
    if (marquee) {
      const minX = Math.min(marquee.x1, marquee.x2) / GRID;
      const maxX = Math.max(marquee.x1, marquee.x2) / GRID;
      const minY = Math.min(marquee.y1, marquee.y2) / GRID;
      const maxY = Math.max(marquee.y1, marquee.y2) / GRID;
      if (maxX - minX > 0.3 || maxY - minY > 0.3) {
        const hitIds: string[] = [];
        for (const c of doc.components) {
          if (c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY) hitIds.push(c.id);
        }
        for (const w of doc.wires) {
          if (w.x1 >= minX && w.x1 <= maxX && w.y1 >= minY && w.y1 <= maxY && w.x2 >= minX && w.x2 <= maxX && w.y2 >= minY && w.y2 <= maxY) {
            hitIds.push(w.id);
          }
        }
        for (const t of doc.texts) {
          if (t.x >= minX && t.x <= maxX && t.y >= minY && t.y <= maxY) hitIds.push(t.id);
        }
        onSelectIds(hitIds);
      }
      setMarquee(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const { wx, wy } = screenToGrid(e.clientX, e.clientY);
    const comp = findComponentAt(wx, wy);
    if (comp) {
      onEditComponent(comp);
      return;
    }
    const txt = findTextAt(wx, wy);
    if (txt) {
      onEditText(txt);
    }
  };

  const activeNetHighlight = highlightedNet || (activeTool === 'probe' || activeTool === 'select' ? hoveredNet : null);

  const wirePreviewSegs = useMemo(() => {
    if (activeTool !== 'wire' || !wireStart) return [];
    return computeWireSegments(wireStart, mouseGrid, wireFlipL);
  }, [activeTool, wireStart, mouseGrid, wireFlipL, computeWireSegments]);

  const opVoltages = simResult?.steps[0]?.opVoltages ?? {};
  const hoveredComp = useMemo(
    () => (hoveredCompId ? doc.components.find((c) => c.id === hoveredCompId) ?? null : null),
    [hoveredCompId, doc.components]
  );

  const cursorClass =
    isPanning || activeTool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'wire' || activeTool === 'place' || activeTool === 'probe'
      ? 'cursor-crosshair'
      : activeTool === 'delete'
      ? 'cursor-not-allowed'
      : 'cursor-default';

  const patternId = 'voltforge-grid-pattern';
  const majorPatternId = 'voltforge-major-grid';

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none bg-[#FFFFFF] dark:bg-[#0D111A] ${cursorClass}`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="w-full h-full block">
        <defs>
          <pattern
            id={patternId}
            width={GRID * zoom}
            height={GRID * zoom}
            patternUnits="userSpaceOnUse"
            x={pan.x % (GRID * zoom)}
            y={pan.y % (GRID * zoom)}
          >
            <circle cx={0.75} cy={0.75} r={0.9} className="fill-slate-300 dark:fill-slate-700/70" />
          </pattern>
          <pattern
            id={majorPatternId}
            width={GRID * 5 * zoom}
            height={GRID * 5 * zoom}
            patternUnits="userSpaceOnUse"
            x={pan.x % (GRID * 5 * zoom)}
            y={pan.y % (GRID * 5 * zoom)}
          >
            <path
              d={`M ${GRID * 5 * zoom} 0 L 0 0 0 ${GRID * 5 * zoom}`}
              fill="none"
              className="stroke-slate-200/70 dark:stroke-slate-800/60"
              strokeWidth={0.75}
            />
          </pattern>
        </defs>

        {showGrid && (
          <>
            <rect width="100%" height="100%" fill={`url(#${majorPatternId})`} />
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </>
        )}

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Origin subtle crosshair */}
          <g className="stroke-slate-300 dark:stroke-slate-700" strokeWidth={0.8} opacity={0.6}>
            <line x1={-12} y1={0} x2={12} y2={0} />
            <line x1={0} y1={-12} x2={0} y2={12} />
          </g>

          {/* Wires */}
          {doc.wires.map((w) => {
            const isSel = selectedIds.includes(w.id);
            const netName = connectivity.wireNetMap[w.id];
            const isNetHi = activeNetHighlight && netName === activeNetHighlight;
            return (
              <line
                key={w.id}
                x1={w.x1 * GRID}
                y1={w.y1 * GRID}
                x2={w.x2 * GRID}
                y2={w.y2 * GRID}
                stroke={
                  isSel
                    ? '#f59e0b'
                    : isNetHi
                    ? '#0284c7'
                    : undefined
                }
                className={
                  !isSel && !isNetHi
                    ? 'stroke-emerald-700 dark:stroke-emerald-400'
                    : undefined
                }
                strokeWidth={isSel || isNetHi ? 2.8 : 2.0}
                strokeLinecap="round"
              />
            );
          })}

          {/* Wire Preview */}
          {wirePreviewSegs.map((s, idx) => (
            <line
              key={idx}
              x1={s.x1 * GRID}
              y1={s.y1 * GRID}
              x2={s.x2 * GRID}
              y2={s.y2 * GRID}
              stroke="#0ea5e9"
              strokeWidth={2}
              strokeDasharray="5 3"
              strokeLinecap="round"
            />
          ))}

          {/* Electrical Junction Dots */}
          {connectivity.junctions.map((j, idx) => (
            <circle
              key={idx}
              cx={j.x * GRID}
              cy={j.y * GRID}
              r={3.5}
              className="fill-emerald-700 dark:fill-emerald-400"
            />
          ))}

          {/* Placed Components */}
          {doc.components.map((c) => {
            const isSel = selectedIds.includes(c.id);
            const isHovered = hoveredCompId === c.id;
            const transformStr = `translate(${c.x * GRID}, ${c.y * GRID}) rotate(${c.rotation}) scale(${c.mirrored ? -1 : 1}, 1)`;
            const pins = getComponentPinsWorld(c);
            const showLabels = c.kind !== 'GND' && c.kind !== 'LABEL';

            // Smart text label placement relative to rotation
            const textOffsetX = c.rotation === 90 || c.rotation === 270 ? -18 : 22;
            const textOffsetY = c.rotation === 90 || c.rotation === 270 ? -20 : -6;

            return (
              <g key={c.id}>
                {isSel && (
                  <rect
                    x={c.x * GRID - 34}
                    y={c.y * GRID - 34}
                    width={68}
                    height={68}
                    rx={4}
                    fill="rgba(245, 158, 11, 0.08)"
                    stroke="#f59e0b"
                    strokeWidth={1.2}
                    strokeDasharray="4 2"
                  />
                )}
                {isHovered && activeTool === 'probe' && (
                  <circle
                    cx={c.x * GRID}
                    cy={c.y * GRID}
                    r={24}
                    fill="rgba(2, 132, 199, 0.09)"
                    stroke="#0284c7"
                    strokeWidth={1.2}
                  />
                )}

                <g
                  transform={transformStr}
                  className={
                    isSel
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }
                >
                  <ComponentSymbolSvg
                    kind={c.kind}
                    labelName={c.labelName || c.value}
                    strokeColor="currentColor"
                    accentColor="#0284c7"
                  />
                </g>

                {showLabels && (
                  <g className="pointer-events-none">
                    <text
                      x={c.x * GRID + textOffsetX}
                      y={c.y * GRID + textOffsetY}
                      fontSize={11}
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                      className={isSel ? 'fill-amber-600 dark:fill-amber-400' : 'fill-sky-800 dark:fill-sky-300'}
                    >
                      {c.ref}
                    </text>
                    <text
                      x={c.x * GRID + textOffsetX}
                      y={c.y * GRID + textOffsetY + 13}
                      fontSize={10.5}
                      fontFamily="IBM Plex Mono, monospace"
                      className="fill-slate-600 dark:fill-slate-300"
                    >
                      {c.model || c.value}
                    </text>
                  </g>
                )}

                {/* Pin Dots */}
                {showPinDots &&
                  pins.map((p) => {
                    const pNet = connectivity.pinNetMap[`${c.id}:${p.pinName}`];
                    const isPinHi = activeNetHighlight && pNet === activeNetHighlight;
                    return (
                      <circle
                        key={p.pinName}
                        cx={p.x * GRID}
                        cy={p.y * GRID}
                        r={isPinHi ? 4 : 2.2}
                        className={
                          isPinHi
                            ? 'fill-sky-500'
                            : 'fill-slate-400/70 dark:fill-slate-500/70'
                        }
                      />
                    );
                  })}
              </g>
            );
          })}

          {/* Live DC Operating Point Node Voltage Annotations */}
          {showOpLabels &&
            simResult &&
            connectivity.nets
              .filter((n) => !n.isGround && n.pins.length > 0 && n.name in opVoltages)
              .map((net) => {
                const anchor = net.pins[0];
                const v = opVoltages[net.name];
                return (
                  <g key={`op_${net.name}`} transform={`translate(${anchor.x * GRID + 6}, ${anchor.y * GRID - 8})`}>
                    <rect
                      x={0}
                      y={-11}
                      width={74}
                      height={15}
                      rx={2}
                      className="fill-amber-50/95 dark:fill-amber-950/90 stroke-amber-400/70 dark:stroke-amber-700"
                      strokeWidth={0.8}
                    />
                    <text
                      x={4}
                      y={0}
                      fontSize={9.5}
                      fontFamily="IBM Plex Mono, monospace"
                      className="fill-amber-900 dark:fill-amber-200"
                    >
                      {formatEngineeringValue(v, 'V', 3)}
                    </text>
                  </g>
                );
              })}

          {/* Schematic Text / Directives */}
          {doc.texts.map((t) => {
            const isSel = selectedIds.includes(t.id);
            const lines = t.text.split('\n');
            return (
              <g key={t.id} transform={`translate(${t.x * GRID}, ${t.y * GRID})`}>
                {isSel && (
                  <rect
                    x={-4}
                    y={-14}
                    width={Math.max(80, Math.max(...lines.map((l) => l.length)) * 7.5 + 10)}
                    height={lines.length * 15 + 6}
                    rx={3}
                    fill="rgba(245, 158, 11, 0.08)"
                    stroke="#f59e0b"
                    strokeWidth={1}
                    strokeDasharray="3 2"
                  />
                )}
                {lines.map((line, i) => (
                  <text
                    key={i}
                    x={0}
                    y={i * 15}
                    fontSize={12}
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight={t.type === 'directive' ? '600' : '400'}
                    className={
                      t.type === 'directive'
                        ? 'fill-slate-900 dark:fill-cyan-300'
                        : 'fill-blue-700 dark:fill-sky-400 italic'
                    }
                  >
                    {line}
                  </text>
                ))}
              </g>
            );
          })}

          {/* Ghost Placement Component */}
          {activeTool === 'place' && placingKind && (
            <g
              transform={`translate(${mouseGrid.x * GRID}, ${mouseGrid.y * GRID}) rotate(${placingRotation}) scale(${placingMirrored ? -1 : 1}, 1)`}
              opacity={0.72}
              className="text-sky-600 dark:text-sky-400 pointer-events-none"
            >
              <ComponentSymbolSvg kind={placingKind} strokeColor="currentColor" accentColor="#0284c7" />
              {COMPONENT_CATALOG[placingKind].pins.map((p) => {
                const off = transformPinOffset(p.dx, p.dy, placingRotation, placingMirrored);
                return (
                  <circle
                    key={p.name}
                    cx={p.dx * GRID}
                    cy={p.dy * GRID}
                    r={2.5}
                    fill="#0284c7"
                    data-world={`${mouseGrid.x + off.x},${mouseGrid.y + off.y}`}
                  />
                );
              })}
            </g>
          )}

          {/* Magnetic cursor snap dot during Wire tool */}
          {activeTool === 'wire' && (
            <g transform={`translate(${mouseGrid.x * GRID}, ${mouseGrid.y * GRID})`} className="pointer-events-none">
              <circle cx={0} cy={0} r={4.5} fill="none" stroke="#0ea5e9" strokeWidth={1.3} />
              <circle cx={0} cy={0} r={1.8} fill="#0ea5e9" />
            </g>
          )}

          {/* Marquee Selection Box */}
          {marquee && (
            <rect
              x={Math.min(marquee.x1, marquee.x2)}
              y={Math.min(marquee.y1, marquee.y2)}
              width={Math.abs(marquee.x2 - marquee.x1)}
              height={Math.abs(marquee.y2 - marquee.y1)}
              fill="rgba(14, 165, 233, 0.1)"
              stroke="#0ea5e9"
              strokeWidth={1 / zoom}
              strokeDasharray={`${4 / zoom} ${2 / zoom}`}
            />
          )}
        </g>
      </svg>

      {/* Bottom-left coordinate & probe HUD */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-3 px-2.5 py-1 bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
        <span>
          X:{mouseGrid.x} Y:{mouseGrid.y}
        </span>
        <span className="text-slate-300 dark:text-slate-700">|</span>
        <span>{Math.round(zoom * 100)}%</span>
        {hoveredNet && (
          <>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-sky-700 dark:text-sky-400 font-medium">
              Net: {hoveredNet}
              {hoveredNet in opVoltages ? ` (${formatEngineeringValue(opVoltages[hoveredNet], 'V', 4)})` : ''}
            </span>
          </>
        )}
        {hoveredComp && hoveredComp.kind !== 'GND' && hoveredComp.kind !== 'LABEL' && (
          <>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-amber-700 dark:text-amber-400 font-medium">
              {hoveredComp.ref}: {hoveredComp.model || hoveredComp.value}
              {simResult?.steps[0]?.opCurrents[hoveredComp.ref] !== undefined
                ? ` (I=${formatEngineeringValue(simResult.steps[0].opCurrents[hoveredComp.ref], 'A', 3)})`
                : ''}
            </span>
          </>
        )}
      </div>

      {/* Placement / Wire helper hint */}
      {(activeTool === 'wire' || activeTool === 'place') && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 px-2.5 py-1 bg-slate-900/85 dark:bg-slate-800/95 text-slate-100 rounded text-[11px] font-mono">
          {activeTool === 'wire'
            ? wireStart
              ? 'Click to place corner/end · Space: flip L-bend · Esc/Right-click: finish'
              : 'Click any pin or grid point to start wire · Esc: exit'
            : `Placing ${placingKind} · R: rotate · M: mirror · Click to place · Esc: exit`}
        </div>
      )}
    </div>
  );
};
