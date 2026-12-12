import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Cpu,
  Download,
  FilePlus2,
  FlaskConical,
  FlipHorizontal2,
  FolderOpen,
  Hand,
  Maximize2,
  Moon,
  MousePointer2,
  PenTool,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Rows2,
  Scissors,
  Atom,
  Binary,
  ClipboardCheck,
  Flame,
  Layers,
  Network,
  Radio,
  Settings,
  ShieldCheck,
  Sliders,
  Sun,
  Tag,
  Terminal,
  Type,
  Undo2,
  Upload,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { COMPONENT_CATALOG, getNextRefDesignator } from './components_lib/catalog';
import { parseSpiceModelCard } from './components_lib/models';
import { AttributeEditorModal } from './components/AttributeEditorModal';
import { BottomEngineeringPanel, EngineeringTab } from './components/BottomEngineeringPanel';
import { ComponentBrowserModal } from './components/ComponentBrowserModal';
import { DigitalWorkbench } from './components/DigitalWorkbench';
import { EmWorkbench } from './components/EmWorkbench';
import { GraphAndResearchWorkbench } from './components/GraphAndResearchWorkbench';
import { PcbWorkbench } from './components/PcbWorkbench';
import { PreferencesModal } from './components/PreferencesModal';
import { RegistryAndValidationWorkbench } from './components/RegistryAndValidationWorkbench';
import { ReliabilityAndOptWorkbench } from './components/ReliabilityAndOptWorkbench';
import { SchematicCanvas } from './components/SchematicCanvas';
import { SimulationCommandModal } from './components/SimulationCommandModal';
import { TcadWorkbench } from './components/TcadWorkbench';
import { ThermalWorkbench } from './components/ThermalWorkbench';
import { TRACE_COLORS, WaveformViewer } from './components/WaveformViewer';
import { analyzeConnectivity, generateSpiceNetlist, normalizeWires } from './connectivity/netlistEngine';
import {
  AppPreferences,
  ComponentKind,
  EditorTool,
  PlacedComponent,
  SchematicDocument,
  SchematicText,
  SimulationConfig,
  SimulationResult,
  SpiceModelCard,
  WaveformTrace,
  WireSegment,
} from './core/types';
import { formatEngineeringValue } from './core/units';
import { CIRCUIT_EXAMPLES } from './examples/circuits';
import { runSpiceSimulation } from './spice/solver';

type StudioDiscipline =
  | 'circuit'
  | 'pcb'
  | 'em'
  | 'thermal'
  | 'tcad'
  | 'digital'
  | 'reliability'
  | 'graph'
  | 'registry';

interface ProjectTab {
  id: string;
  doc: SchematicDocument;
  simConfig: SimulationConfig;
  traces: WaveformTrace[];
  simResult: SimulationResult | null;
  undoStack: SchematicDocument[];
  redoStack: SchematicDocument[];
}

const STORAGE_KEY = 'voltforge_spice_workspace_v1';

const DEFAULT_PREFS: AppPreferences = {
  theme: 'light',
  gridSize: 16,
  showGrid: true,
  showPinDots: true,
  showOpLabels: false,
  reltol: 1e-3,
  abstol: 1e-12,
  vntol: 1e-6,
  gmin: 1e-12,
  maxIterations: 80,
  integrationMethod: 'trapezoidal',
};

function createEmptyDoc(name: string): SchematicDocument {
  return {
    id: `doc_${Date.now()}`,
    name,
    components: [],
    wires: [],
    texts: [],
    customModels: [],
  };
}

function createDefaultSimConfig(): SimulationConfig {
  return {
    analysis: 'tran',
    tranStep: '0',
    tranStop: '10m',
    tranStart: '0',
    tranMaxStep: '',
    tranUic: false,
    acSweep: 'dec',
    acPoints: 50,
    acStartFreq: '10',
    acStopFreq: '1Meg',
    dcSource: 'V1',
    dcStart: '0',
    dcStop: '5',
    dcStep: '0.1',
    stepEnabled: false,
    stepTarget: '',
    stepStart: '1',
    stepStop: '5',
    stepIncrement: '1',
    tempCelsius: 27,
  };
}

function createTabFromExample(exIdx: number): ProjectTab {
  const ex = CIRCUIT_EXAMPLES[exIdx] ?? CIRCUIT_EXAMPLES[0];
  const docCopy: SchematicDocument = JSON.parse(JSON.stringify(ex.document));
  docCopy.id = `doc_${ex.id}_${Date.now()}`;
  const simConfig: SimulationConfig = JSON.parse(JSON.stringify(ex.simConfig));
  const traces: WaveformTrace[] = ex.defaultTraces.map((expr, i) => ({
    id: `tr_${i}_${Date.now()}`,
    expression: expr,
    color: TRACE_COLORS[i % TRACE_COLORS.length],
    paneIndex: 0,
    visible: true,
  }));
  return {
    id: docCopy.id,
    doc: docCopy,
    simConfig,
    traces,
    simResult: null,
    undoStack: [],
    redoStack: [],
  };
}

export default function App() {
  const [prefs, setPrefs] = useState<AppPreferences>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_prefs`);
      if (saved) return { ...DEFAULT_PREFS, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return DEFAULT_PREFS;
  });

  const [tabs, setTabs] = useState<ProjectTab[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{ id: string; doc: SchematicDocument; simConfig: SimulationConfig; traces: WaveformTrace[] }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((t) => ({
            ...t,
            simResult: null,
            undoStack: [],
            redoStack: [],
          }));
        }
      }
    } catch {
      // ignore
    }
    return [createTabFromExample(0)];
  });

  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0]?.id ?? '');

  // Editor state
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [placingKind, setPlacingKind] = useState<ComponentKind | null>(null);
  const [placingRotation, setPlacingRotation] = useState<0 | 90 | 180 | 270>(0);
  const [placingMirrored, setPlacingMirrored] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [highlightedNet, setHighlightedNet] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1.1);
  const [pan, setPan] = useState({ x: 40, y: 40 });

  // Layout & Panels
  const [discipline, setDiscipline] = useState<StudioDiscipline>('circuit');
  const [layoutMode, setLayoutMode] = useState<'split-h' | 'split-v' | 'schematic' | 'waveform'>('split-v');
  const [showInspector, setShowInspector] = useState(true);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<EngineeringTab>('log');
  const [bottomHeight, setBottomHeight] = useState(215);

  // Modals
  const [compBrowserOpen, setCompBrowserOpen] = useState(false);
  const [editingComp, setEditingComp] = useState<PlacedComponent | null>(null);
  const [simCmdOpen, setSimCmdOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [examplesMenuOpen, setExamplesMenuOpen] = useState(false);
  const [textModal, setTextModal] = useState<{
    mode: 'new' | 'edit';
    id?: string;
    x: number;
    y: number;
    type: 'directive' | 'comment';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Apply dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(`${STORAGE_KEY}_prefs`, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  // Persist workspace tabs
  useEffect(() => {
    try {
      const compact = tabs.map((t) => ({
        id: t.id,
        doc: t.doc,
        simConfig: t.simConfig,
        traces: t.traces,
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }, [tabs]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const updateActiveTab = useCallback(
    (updater: (tab: ProjectTab) => ProjectTab) => {
      setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? updater(t) : t)));
    },
    [activeTab?.id]
  );

  const commitDocChange = useCallback(
    (mutator: (doc: SchematicDocument) => SchematicDocument) => {
      updateActiveTab((tab) => ({
        ...tab,
        undoStack: [...tab.undoStack.slice(-30), tab.doc],
        redoStack: [],
        doc: mutator(tab.doc),
      }));
    },
    [updateActiveTab]
  );

  // Live connectivity & netlist
  const connectivity = useMemo(
    () => analyzeConnectivity(activeTab.doc),
    [activeTab.doc]
  );

  const netlist = useMemo(
    () => generateSpiceNetlist(activeTab.doc, connectivity, activeTab.simConfig),
    [activeTab.doc, connectivity, activeTab.simConfig]
  );

  const customModelsMap = useMemo(() => {
    const map: Record<string, SpiceModelCard> = {};
    for (const line of activeTab.doc.customModels) {
      const card = parseSpiceModelCard(line);
      if (card) {
        map[card.name] = card;
        map[card.name.toUpperCase()] = card;
      }
    }
    return map;
  }, [activeTab.doc.customModels]);

  // Run SPICE Simulation
  const runSimulation = useCallback(
    (overrideNetlist?: string, configOverride?: SimulationConfig) => {
      const cfg = configOverride ?? activeTab.simConfig;
      const netStr = overrideNetlist ?? generateSpiceNetlist(activeTab.doc, connectivity, cfg);

      const res = runSpiceSimulation(netStr, cfg, customModelsMap, {
        reltol: prefs.reltol,
        abstol: prefs.abstol,
        vntol: prefs.vntol,
        gmin: prefs.gmin,
        maxIterations: prefs.maxIterations,
        integrationMethod: prefs.integrationMethod,
      });

      updateActiveTab((tab) => {
        // Keep existing traces if valid, else auto-add V(out) or first non-ground net
        let nextTraces = tab.traces;
        if (nextTraces.length === 0 && res.availableVoltages.length > 0) {
          const preferred =
            res.availableVoltages.find((v) => v.toLowerCase() === 'out') ??
            res.availableVoltages.find((v) => v.toLowerCase() === 'dc_out') ??
            res.availableVoltages[0];
          nextTraces = [
            {
              id: `tr_auto_${Date.now()}`,
              expression: `V(${preferred})`,
              color: TRACE_COLORS[0],
              paneIndex: 0,
              visible: true,
            },
          ];
        }
        return {
          ...tab,
          simConfig: cfg,
          simResult: res,
          traces: nextTraces,
        };
      });

      if (res.analysis === 'op') {
        setBottomOpen(true);
        setBottomTab('op');
      } else if (!res.success) {
        setBottomOpen(true);
        setBottomTab('log');
      }
    },
    [activeTab, connectivity, customModelsMap, prefs, updateActiveTab]
  );

  // Run initial simulation once on mount if simResult is null
  const didInitialRun = useRef(false);
  useEffect(() => {
    if (!didInitialRun.current && activeTab && !activeTab.simResult && activeTab.doc.components.length > 0) {
      didInitialRun.current = true;
      runSimulation();
    }
  }, [activeTab, runSimulation]);

  // Undo / Redo
  const handleUndo = useCallback(() => {
    updateActiveTab((tab) => {
      if (tab.undoStack.length === 0) return tab;
      const prevDoc = tab.undoStack[tab.undoStack.length - 1];
      return {
        ...tab,
        doc: prevDoc,
        undoStack: tab.undoStack.slice(0, -1),
        redoStack: [...tab.redoStack, tab.doc],
      };
    });
    setSelectedIds([]);
  }, [updateActiveTab]);

  const handleRedo = useCallback(() => {
    updateActiveTab((tab) => {
      if (tab.redoStack.length === 0) return tab;
      const nextDoc = tab.redoStack[tab.redoStack.length - 1];
      return {
        ...tab,
        doc: nextDoc,
        undoStack: [...tab.undoStack, tab.doc],
        redoStack: tab.redoStack.slice(0, -1),
      };
    });
    setSelectedIds([]);
  }, [updateActiveTab]);

  // Component & Wire mutations
  const handlePlaceComponent = useCallback(
    (x: number, y: number) => {
      if (!placingKind) return;
      const def = COMPONENT_CATALOG[placingKind];
      commitDocChange((doc) => {
        const ref = getNextRefDesignator(placingKind, doc.components);
        const newComp: PlacedComponent = {
          id: `comp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: placingKind,
          ref,
          value: def.defaultValue,
          model: def.defaultModel,
          x,
          y,
          rotation: placingRotation,
          mirrored: placingMirrored,
          labelName: placingKind === 'LABEL' ? 'net1' : undefined,
        };
        return {
          ...doc,
          components: [...doc.components, newComp],
          wires: normalizeWires(doc.wires, [...doc.components, newComp]),
        };
      });
    },
    [placingKind, placingRotation, placingMirrored, commitDocChange]
  );

  const handleAddWireSegments = useCallback(
    (segs: Array<Omit<WireSegment, 'id'>>) => {
      commitDocChange((doc) => {
        const created = segs.map((s, idx) => ({
          ...s,
          id: `w_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        }));
        return {
          ...doc,
          wires: normalizeWires([...doc.wires, ...created], doc.components),
        };
      });
    },
    [commitDocChange]
  );

  const handleMoveSelection = useCallback(
    (dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return;
      const selSet = new Set(selectedIds);
      updateActiveTab((tab) => ({
        ...tab,
        doc: {
          ...tab.doc,
          components: tab.doc.components.map((c) =>
            selSet.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c
          ),
          wires: tab.doc.wires.map((w) =>
            selSet.has(w.id) ? { ...w, x1: w.x1 + dx, y1: w.y1 + dy, x2: w.x2 + dx, y2: w.y2 + dy } : w
          ),
          texts: tab.doc.texts.map((t) =>
            selSet.has(t.id) ? { ...t, x: t.x + dx, y: t.y + dy } : t
          ),
        },
      }));
    },
    [selectedIds, updateActiveTab]
  );

  const handleDeleteIds = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const delSet = new Set(ids);
      commitDocChange((doc) => ({
        ...doc,
        components: doc.components.filter((c) => !delSet.has(c.id)),
        wires: doc.wires.filter((w) => !delSet.has(w.id)),
        texts: doc.texts.filter((t) => !delSet.has(t.id)),
      }));
      setSelectedIds((prev) => prev.filter((id) => !delSet.has(id)));
    },
    [commitDocChange]
  );

  const handleRotateAction = useCallback(() => {
    if (activeTool === 'place') {
      setPlacingRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270));
      return;
    }
    if (selectedIds.length > 0) {
      const selSet = new Set(selectedIds);
      commitDocChange((doc) => ({
        ...doc,
        components: doc.components.map((c) =>
          selSet.has(c.id)
            ? { ...c, rotation: (((c.rotation + 90) % 360) as 0 | 90 | 180 | 270) }
            : c
        ),
      }));
    }
  }, [activeTool, selectedIds, commitDocChange]);

  const handleMirrorAction = useCallback(() => {
    if (activeTool === 'place') {
      setPlacingMirrored((m) => !m);
      return;
    }
    if (selectedIds.length > 0) {
      const selSet = new Set(selectedIds);
      commitDocChange((doc) => ({
        ...doc,
        components: doc.components.map((c) =>
          selSet.has(c.id) ? { ...c, mirrored: !c.mirrored } : c
        ),
      }));
    }
  }, [activeTool, selectedIds, commitDocChange]);

  const handleDuplicateSelection = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const newIds: string[] = [];
    commitDocChange((doc) => {
      const nextComps = [...doc.components];
      for (const c of doc.components) {
        if (selSet.has(c.id)) {
          const id = `comp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const ref = getNextRefDesignator(c.kind, nextComps);
          nextComps.push({ ...c, id, ref, x: c.x + 4, y: c.y + 4 });
          newIds.push(id);
        }
      }
      return { ...doc, components: nextComps };
    });
    if (newIds.length > 0) setSelectedIds(newIds);
  }, [selectedIds, commitDocChange]);

  // Trace actions
  const handleAddTrace = useCallback(
    (expression: string, paneIndex = 0) => {
      updateActiveTab((tab) => {
        if (tab.traces.some((t) => t.expression.toLowerCase() === expression.toLowerCase())) {
          return {
            ...tab,
            traces: tab.traces.map((t) =>
              t.expression.toLowerCase() === expression.toLowerCase() ? { ...t, visible: true } : t
            ),
          };
        }
        const next: WaveformTrace = {
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          expression,
          color: TRACE_COLORS[tab.traces.length % TRACE_COLORS.length],
          paneIndex,
          visible: true,
        };
        return { ...tab, traces: [...tab.traces, next] };
      });
    },
    [updateActiveTab]
  );

  const handleProbeNet = useCallback(
    (netName: string) => {
      handleAddTrace(`V(${netName})`, 0);
      if (layoutMode === 'schematic') setLayoutMode('split-v');
    },
    [handleAddTrace, layoutMode]
  );

  const handleProbeCurrent = useCallback(
    (compRef: string) => {
      handleAddTrace(`I(${compRef})`, 0);
      if (layoutMode === 'schematic') setLayoutMode('split-v');
    },
    [handleAddTrace, layoutMode]
  );

  const startQuickPlace = useCallback((kind: ComponentKind) => {
    setPlacingKind(kind);
    setPlacingRotation(0);
    setPlacingMirrored(false);
    setActiveTool('place');
  }, []);

  // Global keyboard shortcuts (LTspice-aligned)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        setCompBrowserOpen(true);
      } else if (e.key === 'F3' || ((e.key === 'w' || e.key === 'W') && !e.ctrlKey)) {
        e.preventDefault();
        setActiveTool('wire');
      } else if (e.key === 'F4' || ((e.key === 'l' || e.key === 'L') && !e.ctrlKey)) {
        e.preventDefault();
        startQuickPlace('LABEL');
      } else if (e.key === 'F5') {
        e.preventDefault();
        runSimulation();
      } else if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey) {
        e.preventDefault();
        startQuickPlace('GND');
      } else if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey) {
        e.preventDefault();
        setActiveTool('probe');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteIds(selectedIds);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds, handleDeleteIds, handleUndo, handleRedo, handleDuplicateSelection, runSimulation, startQuickPlace]);

  // Project Management: New / Open Example / Save JSON / Import JSON
  const handleNewTab = () => {
    const newDoc = createEmptyDoc(`Schematic_${tabs.length + 1}.asc`);
    const newTab: ProjectTab = {
      id: newDoc.id,
      doc: newDoc,
      simConfig: createDefaultSimConfig(),
      traces: [],
      simResult: null,
      undoStack: [],
      redoStack: [],
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setSelectedIds([]);
  };

  const handleOpenExample = (exIdx: number) => {
    const newTab = createTabFromExample(exIdx);
    const res = runSpiceSimulation(
      generateSpiceNetlist(newTab.doc, analyzeConnectivity(newTab.doc), newTab.simConfig),
      newTab.simConfig,
      {},
      {
        reltol: prefs.reltol,
        abstol: prefs.abstol,
        vntol: prefs.vntol,
        gmin: prefs.gmin,
        maxIterations: prefs.maxIterations,
        integrationMethod: prefs.integrationMethod,
      }
    );
    newTab.simResult = res;
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setExamplesMenuOpen(false);
    setPan({ x: 40, y: 40 });
    setZoom(1.1);
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeTabId === id) {
      setActiveTabId(next[Math.max(0, idx - 1)].id);
    }
  };

  const handleExportProjectJson = () => {
    const payload = JSON.stringify(
      {
        format: 'VoltForge_SPICE_Project_v1',
        doc: activeTab.doc,
        simConfig: activeTab.simConfig,
        traces: activeTab.traces,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTab.doc.name.replace(/\.[^.]+$/, '')}.vfspice.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportProjectJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (data?.doc?.components && data?.simConfig) {
          const id = `doc_imp_${Date.now()}`;
          const newTab: ProjectTab = {
            id,
            doc: { ...data.doc, id },
            simConfig: data.simConfig,
            traces: data.traces ?? [],
            simResult: null,
            undoStack: [],
            redoStack: [],
          };
          setTabs((prev) => [...prev, newTab]);
          setActiveTabId(id);
        }
      } catch {
        // ignore invalid file
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const zoomFitSchematic = () => {
    if (activeTab.doc.components.length === 0) {
      setZoom(1.1);
      setPan({ x: 40, y: 40 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of activeTab.doc.components) {
      minX = Math.min(minX, c.x - 4);
      maxX = Math.max(maxX, c.x + 4);
      minY = Math.min(minY, c.y - 4);
      maxY = Math.max(maxY, c.y + 4);
    }
    const widthPx = Math.max(160, (maxX - minX) * 16);
    const heightPx = Math.max(160, (maxY - minY) * 16);
    const fitZoom = Math.max(0.5, Math.min(1.6, Math.min(680 / widthPx, 360 / heightPx)));
    setZoom(fitZoom);
    setPan({
      x: 40 - minX * 16 * fitZoom,
      y: 30 - minY * 16 * fitZoom,
    });
  };

  const errorCount = connectivity.diagnostics.filter((d) => d.severity === 'error').length +
    (activeTab.simResult?.diagnostics.filter((d) => d.severity === 'error').length ?? 0);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-100 dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100">
      {/* Top Application Bar (3-zone EDA header) */}
      <header className="h-11 px-4 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <Zap className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          <span className="text-sm font-bold tracking-tight whitespace-nowrap">VoltForge SPICE</span>
        </div>

        <nav className="flex items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-300 overflow-x-auto">
          <div className="relative">
            <button
              onClick={() => setExamplesMenuOpen((v) => !v)}
              className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Example Circuits
              <ChevronDown className="w-3 h-3" />
            </button>
            {examplesMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setExamplesMenuOpen(false)} />
                <div className="absolute left-0 top-7 z-50 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-xl py-1 max-h-96 overflow-y-auto">
                  {CIRCUIT_EXAMPLES.map((ex, idx) => (
                    <button
                      key={ex.id}
                      onClick={() => handleOpenExample(idx)}
                      className="w-full text-left px-3 py-2 hover:bg-sky-50 dark:hover:bg-sky-950/50 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{ex.name}</span>
                        <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400">{ex.simConfig.analysis.toUpperCase()}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{ex.description}</p>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            onClick={() => setCompBrowserOpen(true)}
            className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            Component Library
          </button>
          <button
            onClick={() => setSimCmdOpen(true)}
            className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            Simulation Cmd
          </button>
          <button
            onClick={() => setDiscipline('registry')}
            className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Validation & Registry
          </button>
          <button
            onClick={() => setPrefsOpen(true)}
            className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
          >
            Preferences
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setPrefs((p) => ({ ...p, theme: p.theme === 'light' ? 'dark' : 'light' }))}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Toggle Light / Dark Theme"
          >
            {prefs.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <button
            onClick={() => runSimulation()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            title="Run SPICE Simulation (F5)"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Run Simulation
          </button>
        </div>
      </header>

      {/* Multi-Physics Engineering Discipline Switcher */}
      <div className="h-9 px-3 bg-slate-100 dark:bg-[#0C101A] border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto shrink-0">
        {(
          [
            { id: 'circuit', label: 'Circuit & SPICE', icon: Zap },
            { id: 'pcb', label: 'PCB & SI/PI', icon: Layers },
            { id: 'em', label: 'EM Fields', icon: Radio },
            { id: 'thermal', label: 'Thermal PDE', icon: Flame },
            { id: 'tcad', label: 'TCAD Physics', icon: Atom },
            { id: 'digital', label: 'Digital & Mixed', icon: Binary },
            { id: 'reliability', label: 'Reliability & Opt', icon: ShieldCheck },
            { id: 'graph', label: 'Graph & R&D', icon: Network },
            { id: 'registry', label: 'Registry & Validation', icon: ClipboardCheck },
          ] as Array<{ id: StudioDiscipline; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((item) => {
          const Icon = item.icon;
          const active = discipline === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setDiscipline(item.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* EDA Main Icon Toolbar (Circuit Schematic & Waveform Mode) */}
      {discipline === 'circuit' && (
      <div className="px-3 py-1 bg-slate-50 dark:bg-[#0F1522] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 overflow-x-auto shrink-0">
        <div className="flex items-center gap-1">
          {/* File ops */}
          <button onClick={handleNewTab} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="New Schematic">
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button onClick={() => fileInputRef.current?.click()} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Import Project (.json)">
            <Upload className="w-4 h-4" />
          </button>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportProjectJson} />
          <button onClick={handleExportProjectJson} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Export Project (.vfspice.json)">
            <Download className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />

          {/* Undo/Redo */}
          <button
            onClick={handleUndo}
            disabled={activeTab.undoStack.length === 0}
            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-35"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleRedo}
            disabled={activeTab.redoStack.length === 0}
            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-35"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />

          {/* Zoom */}
          <button onClick={() => setZoom((z) => Math.min(3.5, z * 1.15))} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Zoom In">
            <ZoomIn className="w-4 h-4" />
          </button>
          <button onClick={() => setZoom((z) => Math.max(0.3, z / 1.15))} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Zoom Out">
            <ZoomOut className="w-4 h-4" />
          </button>
          <button onClick={zoomFitSchematic} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Zoom to Fit">
            <Maximize2 className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />

          {/* Core Tools */}
          <button
            onClick={() => {
              setActiveTool('select');
              setPlacingKind(null);
            }}
            className={`p-1.5 rounded ${activeTool === 'select' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Select & Move"
          >
            <MousePointer2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setActiveTool('pan');
              setPlacingKind(null);
            }}
            className={`p-1.5 rounded ${activeTool === 'pan' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Pan Canvas"
          >
            <Hand className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setActiveTool('wire');
              setPlacingKind(null);
            }}
            className={`p-1.5 rounded ${activeTool === 'wire' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Draw Wire (F3)"
          >
            <PenTool className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setActiveTool('probe');
              setPlacingKind(null);
            }}
            className={`p-1.5 rounded ${activeTool === 'probe' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Voltage / Current Probe (P)"
          >
            <Activity className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setActiveTool('delete');
              setPlacingKind(null);
            }}
            className={`p-1.5 rounded ${activeTool === 'delete' ? 'bg-rose-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Delete Tool (Del)"
          >
            <Scissors className="w-4 h-4" />
          </button>

          <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />

          {/* Quick LTspice Component Palette */}
          {(
            [
              ['GND', 'GND', 'Ground (G)'],
              ['LABEL', 'NET', 'Net Label (F4)'],
              ['R', 'R', 'Resistor'],
              ['C', 'C', 'Capacitor'],
              ['L', 'L', 'Inductor'],
              ['D', 'D', 'Diode'],
              ['V', 'V', 'Voltage Source'],
            ] as Array<[ComponentKind, string, string]>
          ).map(([kind, short, tip]) => (
            <button
              key={kind}
              onClick={() => startQuickPlace(kind)}
              className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors ${
                activeTool === 'place' && placingKind === kind
                  ? 'bg-sky-600 text-white'
                  : 'hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
              title={tip}
            >
              {short}
            </button>
          ))}
          <button
            onClick={() => setCompBrowserOpen(true)}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700"
            title="All Components (F2)"
          >
            <Cpu className="w-3.5 h-3.5" />
            Parts
          </button>

          <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1" />

          {/* Rotate / Mirror / Duplicate / Text */}
          <button onClick={handleRotateAction} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Rotate 90° (R)">
            <RotateCw className="w-4 h-4" />
          </button>
          <button onClick={handleMirrorAction} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Mirror Horizontal (M)">
            <FlipHorizontal2 className="w-4 h-4" />
          </button>
          <button onClick={handleDuplicateSelection} className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800" title="Duplicate (Ctrl+D)">
            <Copy className="w-4 h-4" />
          </button>
          <button
            onClick={() => setActiveTool('directive')}
            className={`p-1.5 rounded ${activeTool === 'directive' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Place SPICE Directive (.op)"
          >
            <Terminal className="w-4 h-4" />
          </button>
          <button
            onClick={() => setActiveTool('comment')}
            className={`p-1.5 rounded ${activeTool === 'comment' ? 'bg-sky-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Place Text Annotation"
          >
            <Type className="w-4 h-4" />
          </button>
        </div>

        {/* Right Toolbar: Layout Switcher + Theme */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-slate-200/70 dark:bg-slate-800 rounded p-0.5">
            <button
              onClick={() => setLayoutMode('split-v')}
              className={`p-1 rounded ${layoutMode === 'split-v' ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-500'}`}
              title="Stacked Split (Waveform Top + Schematic Bottom)"
            >
              <Rows2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setLayoutMode('split-h')}
              className={`p-1 rounded ${layoutMode === 'split-h' ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-500'}`}
              title="Side-by-Side Split"
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setLayoutMode('schematic')}
              className={`px-2 py-0.5 text-[11px] rounded ${layoutMode === 'schematic' ? 'bg-white dark:bg-slate-700 font-medium shadow-xs' : 'text-slate-500'}`}
            >
              Schematic
            </button>
            <button
              onClick={() => setLayoutMode('waveform')}
              className={`px-2 py-0.5 text-[11px] rounded ${layoutMode === 'waveform' ? 'bg-white dark:bg-slate-700 font-medium shadow-xs' : 'text-slate-500'}`}
            >
              Waves
            </button>
          </div>

          <button
            onClick={() => setShowInspector((s) => !s)}
            className={`p-1.5 rounded ${showInspector ? 'bg-slate-200 dark:bg-slate-800' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}
            title="Toggle Circuit Inspector"
          >
            <Sliders className="w-4 h-4" />
          </button>
          <button
            onClick={() => setPrefs((p) => ({ ...p, theme: p.theme === 'light' ? 'dark' : 'light' }))}
            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800"
            title="Toggle Light / Dark Theme"
          >
            {prefs.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setPrefsOpen(true)}
            className="p-1.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800"
            title="Solver & Display Preferences"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
      )}

      {/* Multi-Document Project Tab Strip */}
      <div className="px-3 bg-slate-100 dark:bg-[#0B0E17] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1 pt-1">
          {tabs.map((tab) => {
            const active = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                  setSelectedIds([]);
                }}
                className={`group flex items-center gap-2 px-3 py-1 rounded-t border-t border-x text-xs cursor-pointer transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                }`}
              >
                <span className="truncate max-w-[160px] font-mono text-[11px]">{tab.doc.name}</span>
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tab.id);
                    }}
                    className="text-slate-400 hover:text-rose-500 text-xs leading-none"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          <button
            onClick={handleNewTab}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            title="New Schematic Sheet"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0 py-1">
          <button
            onClick={() => setSimCmdOpen(true)}
            className="hover:text-sky-600 dark:hover:text-sky-400"
          >
            Analysis: .{activeTab.simConfig.analysis}
          </button>
          <span aria-hidden="true">·</span>
          <span>{connectivity.nets.length} nets</span>
          <span aria-hidden="true">·</span>
          <span>{activeTab.doc.components.filter((c) => c.kind !== 'GND' && c.kind !== 'LABEL').length} parts</span>
          {errorCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                onClick={() => {
                  setBottomOpen(true);
                  setBottomTab('log');
                }}
                className="text-rose-600 dark:text-rose-400 font-semibold"
              >
                {errorCount} error{errorCount > 1 ? 's' : ''}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Primary Workspace Area */}
      {discipline === 'circuit' ? (
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Main Center Split (Schematic + Waveform) */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div
            className={`flex-1 min-h-0 flex ${
              layoutMode === 'split-h' ? 'flex-row' : 'flex-col'
            } overflow-hidden`}
          >
            {layoutMode !== 'waveform' && (
              <div
                className={`${
                  layoutMode === 'schematic'
                    ? 'flex-1'
                    : layoutMode === 'split-h'
                    ? 'w-1/2 border-r border-slate-200 dark:border-slate-800'
                    : 'h-[52%] border-b border-slate-200 dark:border-slate-800'
                } min-h-0 min-w-0 relative`}
              >
                <SchematicCanvas
                  doc={activeTab.doc}
                  connectivity={connectivity}
                  simResult={activeTab.simResult}
                  activeTool={activeTool}
                  placingKind={placingKind}
                  placingRotation={placingRotation}
                  placingMirrored={placingMirrored}
                  selectedIds={selectedIds}
                  highlightedNet={highlightedNet}
                  showGrid={prefs.showGrid}
                  showPinDots={prefs.showPinDots}
                  showOpLabels={prefs.showOpLabels}
                  onSelectIds={setSelectedIds}
                  onPlaceComponent={handlePlaceComponent}
                  onAddWireSegments={handleAddWireSegments}
                  onMoveSelection={handleMoveSelection}
                  onDeleteIds={handleDeleteIds}
                  onEditComponent={(comp) => setEditingComp(comp)}
                  onEditText={(t) =>
                    setTextModal({ mode: 'edit', id: t.id, x: t.x, y: t.y, type: t.type, text: t.text })
                  }
                  onAddText={(x, y, type) =>
                    setTextModal({
                      mode: 'new',
                      x,
                      y,
                      type,
                      text: type === 'directive' ? '.param Rval=1k' : '* Note',
                    })
                  }
                  onProbeNet={handleProbeNet}
                  onProbeCurrent={handleProbeCurrent}
                  onCancelTool={() => {
                    setActiveTool('select');
                    setPlacingKind(null);
                  }}
                  onRotateAction={handleRotateAction}
                  onMirrorAction={handleMirrorAction}
                  zoom={zoom}
                  setZoom={setZoom}
                  pan={pan}
                  setPan={setPan}
                />
              </div>
            )}

            {layoutMode !== 'schematic' && (
              <div className="flex-1 min-h-0 min-w-0">
                <WaveformViewer
                  simResult={activeTab.simResult}
                  traces={activeTab.traces}
                  onAddTrace={handleAddTrace}
                  onRemoveTrace={(id) =>
                    updateActiveTab((tab) => ({
                      ...tab,
                      traces: tab.traces.filter((t) => t.id !== id),
                    }))
                  }
                  onToggleTrace={(id) =>
                    updateActiveTab((tab) => ({
                      ...tab,
                      traces: tab.traces.map((t) => (t.id === id ? { ...t, visible: !t.visible } : t)),
                    }))
                  }
                  onMoveTracePane={(id, paneIndex) =>
                    updateActiveTab((tab) => ({
                      ...tab,
                      traces: tab.traces.map((t) => (t.id === id ? { ...t, paneIndex } : t)),
                    }))
                  }
                  onClearTraces={() => updateActiveTab((tab) => ({ ...tab, traces: [] }))}
                />
              </div>
            )}
          </div>

          {/* Bottom Dockable Engineering Panel */}
          <div className="border-t border-slate-200 dark:border-slate-800 shrink-0 flex flex-col">
            <div className="h-7 px-3 bg-slate-100 dark:bg-[#111827] flex items-center justify-between text-xs border-b border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setBottomOpen((o) => !o)}
                className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                {bottomOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                Engineering Console & Diagnostics
              </button>
              {bottomOpen && (
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <button
                    onClick={() => setBottomHeight((h) => (h < 300 ? 340 : 215))}
                    className="hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {bottomHeight < 300 ? 'Expand' : 'Compact'}
                  </button>
                </div>
              )}
            </div>
            {bottomOpen && (
              <div style={{ height: bottomHeight }} className="min-h-0">
                <BottomEngineeringPanel
                  activeTab={bottomTab}
                  onChangeTab={setBottomTab}
                  netlist={netlist}
                  connectivity={connectivity}
                  simResult={activeTab.simResult}
                  customModelLines={activeTab.doc.customModels}
                  onAddCustomModelLine={(line) =>
                    commitDocChange((doc) => ({
                      ...doc,
                      customModels: [...doc.customModels, line],
                    }))
                  }
                  onRemoveCustomModelLine={(idx) =>
                    commitDocChange((doc) => ({
                      ...doc,
                      customModels: doc.customModels.filter((_, i) => i !== idx),
                    }))
                  }
                  onRunCustomNetlist={(raw) => runSimulation(raw)}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right Dockable Inspector Sidebar */}
        {showInspector && (
          <aside className="w-64 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col overflow-hidden text-xs">
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-800 dark:text-slate-200">
              Circuit Inspector
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {/* Electrical Nets */}
              <div className="p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <span>Electrical Nets ({connectivity.nets.length})</span>
                  {highlightedNet && (
                    <button onClick={() => setHighlightedNet(null)} className="text-sky-600 normal-case font-normal">
                      Clear
                    </button>
                  )}
                </div>
                <div className="space-y-1 max-h-44 overflow-y-auto">
                  {connectivity.nets.map((net) => {
                    const opV = activeTab.simResult?.steps[0]?.opVoltages[net.name];
                    const isHi = highlightedNet === net.name;
                    return (
                      <div
                        key={net.name}
                        onMouseEnter={() => setHighlightedNet(net.name)}
                        onMouseLeave={() => setHighlightedNet(null)}
                        onClick={() => {
                          if (!net.isGround && activeTab.simResult) {
                            handleProbeNet(net.name);
                          }
                        }}
                        className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer font-mono-tabular ${
                          isHi
                            ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                        title={net.isGround ? 'Reference Node 0' : 'Click to plot V(' + net.name + ')'}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Tag className="w-3 h-3 text-slate-400 shrink-0" />
                          {net.name}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {net.isGround
                            ? '0 V'
                            : opV !== undefined
                            ? formatEngineeringValue(opV, 'V', 3)
                            : `${net.pins.length}p`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Placed Components */}
              <div className="p-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Components ({activeTab.doc.components.filter((c) => c.kind !== 'GND' && c.kind !== 'LABEL').length})
                </div>
                <div className="space-y-1">
                  {activeTab.doc.components
                    .filter((c) => c.kind !== 'GND' && c.kind !== 'LABEL')
                    .map((c) => {
                      const isSel = selectedIds.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          onClick={() => setSelectedIds([c.id])}
                          onDoubleClick={() => setEditingComp(c)}
                          className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer font-mono ${
                            isSel
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <span className="font-semibold">{c.ref}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[125px]">
                            {c.model || c.value}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>
      ) : discipline === 'pcb' ? (
        <PcbWorkbench
          doc={activeTab.doc}
          connectivity={connectivity}
          simConfig={activeTab.simConfig}
          idealSimResult={activeTab.simResult}
        />
      ) : discipline === 'em' ? (
        <EmWorkbench />
      ) : discipline === 'thermal' ? (
        <ThermalWorkbench
          doc={activeTab.doc}
          connectivity={connectivity}
          simConfig={activeTab.simConfig}
          simResult={activeTab.simResult}
        />
      ) : discipline === 'tcad' ? (
        <TcadWorkbench
          onImportModelCard={(modelLine) =>
            commitDocChange((doc) => ({
              ...doc,
              customModels: doc.customModels.includes(modelLine) ? doc.customModels : [...doc.customModels, modelLine],
            }))
          }
        />
      ) : discipline === 'digital' ? (
        <DigitalWorkbench />
      ) : discipline === 'reliability' ? (
        <ReliabilityAndOptWorkbench
          doc={activeTab.doc}
          connectivity={connectivity}
          simConfig={activeTab.simConfig}
          onCreateSchematicTab={(newDoc, newSimCfg) => {
            const newId = `tab_${Date.now()}`;
            const conn = analyzeConnectivity(newDoc);
            const net = generateSpiceNetlist(newDoc, conn, newSimCfg);
            const simRes = runSpiceSimulation(net, newSimCfg);
            const newTab: ProjectTab = {
              id: newId,
              doc: newDoc,
              simConfig: newSimCfg,
              traces: [{ id: 'tr_synth_out', expression: 'V(out)', color: TRACE_COLORS[0], paneIndex: 0, visible: true }],
              simResult: simRes,
              undoStack: [],
              redoStack: [],
            };
            setTabs((prev) => [...prev, newTab]);
            setActiveTabId(newId);
            setDiscipline('circuit');
          }}
          onUpdateActiveDoc={(updatedDoc) => {
            commitDocChange(() => updatedDoc);
            const conn = analyzeConnectivity(updatedDoc);
            const net = generateSpiceNetlist(updatedDoc, conn, activeTab.simConfig);
            const simRes = runSpiceSimulation(net, activeTab.simConfig);
            updateActiveTab((tab) => ({ ...tab, simResult: simRes }));
            setDiscipline('circuit');
          }}
        />
      ) : discipline === 'graph' ? (
        <GraphAndResearchWorkbench
          doc={activeTab.doc}
          connectivity={connectivity}
          simConfig={activeTab.simConfig}
          simResult={activeTab.simResult}
        />
      ) : (
        <RegistryAndValidationWorkbench />
      )}

      {/* Modals */}
      <ComponentBrowserModal
        open={compBrowserOpen}
        onClose={() => setCompBrowserOpen(false)}
        onSelectKind={(kind) => startQuickPlace(kind)}
      />

      <AttributeEditorModal
        component={editingComp}
        customModels={customModelsMap}
        onClose={() => setEditingComp(null)}
        onSave={(updated) => {
          commitDocChange((doc) => ({
            ...doc,
            components: doc.components.map((c) => (c.id === updated.id ? updated : c)),
          }));
        }}
      />

      <SimulationCommandModal
        open={simCmdOpen}
        config={activeTab.simConfig}
        onClose={() => setSimCmdOpen(false)}
        onSaveAndRun={(cfg, runNow) => {
          updateActiveTab((tab) => ({ ...tab, simConfig: cfg }));
          if (runNow) {
            runSimulation(undefined, cfg);
          }
        }}
      />

      <PreferencesModal
        open={prefsOpen}
        prefs={prefs}
        onChange={setPrefs}
        onClose={() => setPrefsOpen(false)}
      />

      {/* Directive / Comment Editor Modal */}
      {textModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold">
              {textModal.type === 'directive' ? 'Edit SPICE Directive' : 'Edit Text Annotation'}
            </div>
            <div className="p-4">
              <textarea
                autoFocus
                rows={3}
                value={textModal.text}
                onChange={(e) => setTextModal({ ...textModal, text: e.target.value })}
                className="w-full p-2.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button onClick={() => setTextModal(null)} className="px-3 py-1.5 text-slate-500">
                Cancel
              </button>
              <button
                onClick={() => {
                  const clean = textModal.text.trim();
                  if (clean) {
                    if (textModal.mode === 'new') {
                      commitDocChange((doc) => ({
                        ...doc,
                        texts: [
                          ...doc.texts,
                          {
                            id: `txt_${Date.now()}`,
                            x: textModal.x,
                            y: textModal.y,
                            type: textModal.type,
                            text: clean,
                          },
                        ],
                      }));
                    } else if (textModal.id) {
                      commitDocChange((doc) => ({
                        ...doc,
                        texts: doc.texts.map((t) => (t.id === textModal.id ? { ...t, text: clean } : t)),
                      }));
                    }
                  }
                  setTextModal(null);
                  setActiveTool('select');
                }}
                className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
