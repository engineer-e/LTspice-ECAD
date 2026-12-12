import { COMPONENT_CATALOG, getComponentPinsWorld } from '../components_lib/catalog';
import { BUILTIN_SPICE_MODELS } from '../components_lib/models';
import {
  ConnectivityResult,
  DiagnosticMessage,
  GridPoint,
  NetInfo,
  PlacedComponent,
  SchematicDocument,
  SimulationConfig,
  SourceWaveformConfig,
  WireSegment,
} from '../core/types';

const ptKey = (x: number, y: number) => `${x},${y}`;

function isPointStrictlyOnSegment(px: number, py: number, w: WireSegment): boolean {
  if (w.x1 === w.x2 && px === w.x1) {
    const minY = Math.min(w.y1, w.y2);
    const maxY = Math.max(w.y1, w.y2);
    return py > minY && py < maxY;
  }
  if (w.y1 === w.y2 && py === w.y1) {
    const minX = Math.min(w.x1, w.x2);
    const maxX = Math.max(w.x1, w.x2);
    return px > minX && px < maxX;
  }
  // General collinear check for non-orthogonal wires if any
  const cross = (px - w.x1) * (w.y2 - w.y1) - (py - w.y1) * (w.x2 - w.x1);
  if (cross !== 0) return false;
  const dot = (px - w.x1) * (w.x2 - w.x1) + (py - w.y1) * (w.y2 - w.y1);
  const lenSq = (w.x2 - w.x1) ** 2 + (w.y2 - w.y1) ** 2;
  return dot > 0 && dot < lenSq;
}

/**
 * Splits wires at T-junctions / pin contacts and merges collinear overlapping segments.
 */
export function normalizeWires(wires: WireSegment[], components: PlacedComponent[]): WireSegment[] {
  // Remove zero-length wires
  let current = wires.filter((w) => w.x1 !== w.x2 || w.y1 !== w.y2);

  // Collect all split candidate points (wire endpoints + pin coordinates)
  const splitPoints: GridPoint[] = [];
  const seenPts = new Set<string>();
  const addPt = (x: number, y: number) => {
    const k = ptKey(x, y);
    if (!seenPts.has(k)) {
      seenPts.add(k);
      splitPoints.push({ x, y });
    }
  };

  for (const w of current) {
    addPt(w.x1, w.y1);
    addPt(w.x2, w.y2);
  }
  for (const c of components) {
    for (const pin of getComponentPinsWorld(c)) {
      addPt(pin.x, pin.y);
    }
  }

  // Split each wire at any point strictly inside it
  const splitResult: WireSegment[] = [];
  let seq = 1;
  for (const w of current) {
    const hits = splitPoints.filter((p) => isPointStrictlyOnSegment(p.x, p.y, w));
    if (hits.length === 0) {
      splitResult.push(w);
    } else {
      // Sort hits along segment from (x1, y1) to (x2, y2)
      const dx = w.x2 - w.x1;
      const dy = w.y2 - w.y1;
      hits.sort((a, b) => {
        const ta = (a.x - w.x1) * dx + (a.y - w.y1) * dy;
        const tb = (b.x - w.x1) * dx + (b.y - w.y1) * dy;
        return ta - tb;
      });
      const chain: GridPoint[] = [{ x: w.x1, y: w.y1 }, ...hits, { x: w.x2, y: w.y2 }];
      for (let i = 0; i < chain.length - 1; i++) {
        const p = chain[i];
        const q = chain[i + 1];
        if (p.x !== q.x || p.y !== q.y) {
          splitResult.push({
            id: `${w.id}_s${seq++}`,
            x1: p.x,
            y1: p.y,
            x2: q.x,
            y2: q.y,
          });
        }
      }
    }
  }

  // Deduplicate identical undirected segments
  const uniqueMap = new Map<string, WireSegment>();
  for (const w of splitResult) {
    const k1 = ptKey(w.x1, w.y1);
    const k2 = ptKey(w.x2, w.y2);
    const canon = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    if (!uniqueMap.has(canon)) {
      uniqueMap.set(canon, w);
    }
  }

  return Array.from(uniqueMap.values());
}

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      return x;
    }
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }
}

export function analyzeConnectivity(doc: SchematicDocument): ConnectivityResult {
  const uf = new UnionFind();
  const diagnostics: DiagnosticMessage[] = [];

  const normalizedWires = normalizeWires(doc.wires, doc.components);
  const wireDeg = new Map<string, number>();
  const pinAtPt = new Map<string, Array<{ componentId: string; ref: string; pinName: string; x: number; y: number }>>();
  const allPoints = new Set<string>();

  for (const w of normalizedWires) {
    const k1 = ptKey(w.x1, w.y1);
    const k2 = ptKey(w.x2, w.y2);
    allPoints.add(k1);
    allPoints.add(k2);
    uf.union(k1, k2);
    wireDeg.set(k1, (wireDeg.get(k1) ?? 0) + 1);
    wireDeg.set(k2, (wireDeg.get(k2) ?? 0) + 1);
  }

  const groundRoots = new Set<string>();
  const labelRoots = new Map<string, string[]>(); // labelName -> pointKeys

  for (const comp of doc.components) {
    const pins = getComponentPinsWorld(comp);
    for (const pin of pins) {
      const k = ptKey(pin.x, pin.y);
      allPoints.add(k);
      uf.find(k);

      // Connect pin to any wire segment it lies on
      for (const w of normalizedWires) {
        if (isPointStrictlyOnSegment(pin.x, pin.y, w)) {
          uf.union(k, ptKey(w.x1, w.y1));
        }
      }

      if (comp.kind === 'GND') {
        groundRoots.add(k);
      } else if (comp.kind === 'LABEL') {
        const lbl = (comp.labelName || comp.value || 'NET').trim();
        if (!labelRoots.has(lbl)) labelRoots.set(lbl, []);
        labelRoots.get(lbl)!.push(k);
      } else {
        if (!pinAtPt.has(k)) pinAtPt.set(k, []);
        pinAtPt.get(k)!.push({
          componentId: comp.id,
          ref: comp.ref,
          pinName: pin.pinName,
          x: pin.x,
          y: pin.y,
        });
      }
    }
  }

  // Union all identically named global net labels (and GND if label is "0" or "GND")
  for (const [lbl, pts] of labelRoots.entries()) {
    for (let i = 1; i < pts.length; i++) {
      uf.union(pts[0], pts[i]);
    }
    if (lbl === '0' || lbl.toUpperCase() === 'GND') {
      groundRoots.add(pts[0]);
    }
  }

  // Union all ground symbols together
  const groundPtList = Array.from(groundRoots);
  for (let i = 1; i < groundPtList.length; i++) {
    uf.union(groundPtList[0], groundPtList[i]);
  }
  const groundRoot = groundPtList.length > 0 ? uf.find(groundPtList[0]) : null;

  // Determine junction dots
  const junctions: GridPoint[] = [];
  for (const k of allPoints) {
    const deg = wireDeg.get(k) ?? 0;
    const pinsHere = pinAtPt.get(k)?.length ?? 0;
    if (deg >= 3 || (deg >= 2 && pinsHere >= 1)) {
      const [xs, ys] = k.split(',');
      junctions.push({ x: Number(xs), y: Number(ys) });
    }
  }

  // Group everything by root
  const rootGroups = new Map<
    string,
    {
      pins: Array<{ componentId: string; ref: string; pinName: string; x: number; y: number }>;
      wireIds: string[];
      labels: string[];
      junctions: GridPoint[];
    }
  >();

  const ensureGroup = (r: string) => {
    if (!rootGroups.has(r)) {
      rootGroups.set(r, { pins: [], wireIds: [], labels: [], junctions: [] });
    }
    return rootGroups.get(r)!;
  };

  for (const [, pins] of pinAtPt.entries()) {
    for (const p of pins) {
      const r = uf.find(ptKey(p.x, p.y));
      ensureGroup(r).pins.push(p);
    }
  }

  const wireNetRoot = new Map<string, string>();
  for (const w of normalizedWires) {
    const r = uf.find(ptKey(w.x1, w.y1));
    ensureGroup(r).wireIds.push(w.id);
    wireNetRoot.set(w.id, r);
  }

  for (const [lbl, pts] of labelRoots.entries()) {
    const r = uf.find(pts[0]);
    const g = ensureGroup(r);
    if (!g.labels.includes(lbl)) g.labels.push(lbl);
  }

  for (const j of junctions) {
    const r = uf.find(ptKey(j.x, j.y));
    ensureGroup(r).junctions.push(j);
  }

  // Assign net names and numbers
  const nets: NetInfo[] = [];
  const rootToName = new Map<string, string>();
  const usedNames = new Set<string>(['0']);
  let autoIdx = 1;

  // Ground first
  if (groundRoot && rootGroups.has(groundRoot)) {
    rootToName.set(groundRoot, '0');
    const g = rootGroups.get(groundRoot)!;
    nets.push({
      name: '0',
      nodeNumber: 0,
      isGround: true,
      pins: g.pins,
      wireIds: g.wireIds,
      junctions: g.junctions,
    });
  }

  // Labeled nets next
  const remainingRoots = Array.from(rootGroups.keys()).filter((r) => r !== groundRoot);
  for (const r of remainingRoots) {
    const g = rootGroups.get(r)!;
    if (g.labels.length > 0) {
      let chosen = g.labels[0].replace(/\s+/g, '_');
      if (g.labels.length > 1) {
        diagnostics.push({
          id: `diag_multilabel_${r}`,
          severity: 'warning',
          source: 'connectivity',
          message: `Multiple net labels (${g.labels.join(', ')}) shorted together; using "${chosen}".`,
        });
      }
      if (usedNames.has(chosen)) {
        chosen = `${chosen}_${autoIdx++}`;
      }
      usedNames.add(chosen);
      rootToName.set(r, chosen);
      nets.push({
        name: chosen,
        nodeNumber: autoIdx++,
        isGround: false,
        pins: g.pins,
        wireIds: g.wireIds,
        junctions: g.junctions,
      });
    }
  }

  // Auto-named nets
  for (const r of remainingRoots) {
    if (rootToName.has(r)) continue;
    const g = rootGroups.get(r)!;
    // Skip empty wire-less single points
    if (g.pins.length === 0 && g.wireIds.length === 0) continue;
    let name = `N${String(autoIdx).padStart(3, '0')}`;
    while (usedNames.has(name)) {
      autoIdx++;
      name = `N${String(autoIdx).padStart(3, '0')}`;
    }
    usedNames.add(name);
    rootToName.set(r, name);
    nets.push({
      name,
      nodeNumber: autoIdx++,
      isGround: false,
      pins: g.pins,
      wireIds: g.wireIds,
      junctions: g.junctions,
    });
  }

  const pinNetMap: Record<string, string> = {};
  for (const net of nets) {
    for (const p of net.pins) {
      pinNetMap[`${p.componentId}:${p.pinName}`] = net.name;
    }
  }

  const wireNetMap: Record<string, string> = {};
  for (const [wid, r] of wireNetRoot.entries()) {
    if (rootToName.has(r)) {
      wireNetMap[wid] = rootToName.get(r)!;
    }
  }

  // Connectivity & design rule diagnostics
  if (!groundRoot) {
    diagnostics.push({
      id: 'diag_no_gnd',
      severity: 'error',
      source: 'connectivity',
      message: 'No Ground (node 0) symbol found in schematic. Add a GND symbol before simulating.',
    });
  }

  // Check duplicate component refs
  const refCounts = new Map<string, number>();
  for (const c of doc.components) {
    if (c.kind === 'GND' || c.kind === 'LABEL') continue;
    refCounts.set(c.ref, (refCounts.get(c.ref) ?? 0) + 1);
  }
  for (const [ref, count] of refCounts.entries()) {
    if (count > 1) {
      diagnostics.push({
        id: `diag_dupref_${ref}`,
        severity: 'error',
        source: 'connectivity',
        ref,
        message: `Duplicate reference designator "${ref}" (${count} instances). Rename components uniquely.`,
      });
    }
  }

  // Floating nodes
  for (const net of nets) {
    if (!net.isGround && net.pins.length === 1) {
      const p = net.pins[0];
      diagnostics.push({
        id: `diag_float_${net.name}`,
        severity: 'warning',
        source: 'connectivity',
        ref: p.ref,
        message: `Floating node "${net.name}" connected only to ${p.ref}:${p.pinName}.`,
      });
    }
  }

  // Shorted voltage sources / two-terminal self-shorts
  const vSourcePairs = new Map<string, string>();
  for (const c of doc.components) {
    if (c.kind === 'GND' || c.kind === 'LABEL') continue;
    const def = COMPONENT_CATALOG[c.kind];
    if (def.pins.length === 2) {
      const n1 = pinNetMap[`${c.id}:${def.pins[0].name}`];
      const n2 = pinNetMap[`${c.id}:${def.pins[1].name}`];
      if (n1 && n2 && n1 === n2) {
        diagnostics.push({
          id: `diag_short_${c.id}`,
          severity: c.kind === 'V' ? 'error' : 'warning',
          source: 'connectivity',
          ref: c.ref,
          message:
            c.kind === 'V'
              ? `Voltage source ${c.ref} is shorted across node "${n1}"!`
              : `Both terminals of ${c.ref} are shorted to node "${n1}".`,
        });
      }
      if (c.kind === 'V' && n1 && n2 && n1 !== n2) {
        const pairKey = n1 < n2 ? `${n1}|${n2}` : `${n2}|${n1}`;
        if (vSourcePairs.has(pairKey)) {
          diagnostics.push({
            id: `diag_vloop_${c.id}`,
            severity: 'error',
            source: 'connectivity',
            ref: c.ref,
            message: `Voltage source loop: ${c.ref} is in parallel with ${vSourcePairs.get(pairKey)} across (${n1}, ${n2}).`,
          });
        } else {
          vSourcePairs.set(pairKey, c.ref);
        }
      }
    }
  }

  return {
    nets,
    junctions,
    pinNetMap,
    wireNetMap,
    diagnostics,
  };
}

export function formatSourceValue(cfg?: SourceWaveformConfig, fallbackValue = '5'): string {
  if (!cfg) return fallbackValue;
  const acPart = cfg.acMag ? ` AC ${cfg.acMag}${cfg.acPhase ? ' ' + cfg.acPhase : ''}` : '';
  switch (cfg.mode) {
    case 'DC':
      return `${cfg.dcValue || '0'}${acPart}`;
    case 'SINE':
      return `SINE(${cfg.sineOffset || '0'} ${cfg.sineAmp || '5'} ${cfg.sineFreq || '1k'} ${cfg.sineDelay || '0'} ${cfg.sineTheta || '0'} ${cfg.sinePhi || '0'})${acPart}`;
    case 'PULSE':
      return `PULSE(${cfg.pulseV1 || '0'} ${cfg.pulseV2 || '5'} ${cfg.pulseTd || '0'} ${cfg.pulseTr || '1u'} ${cfg.pulseTf || '1u'} ${cfg.pulseTon || '500u'} ${cfg.pulseTperiod || '1m'})${acPart}`;
    case 'EXP':
      return `EXP(${cfg.expV1 || '0'} ${cfg.expV2 || '5'} ${cfg.expTd1 || '0'} ${cfg.expTau1 || '1m'} ${cfg.expTd2 || '5m'} ${cfg.expTau2 || '1m'})${acPart}`;
    case 'PWL':
      return `PWL(${cfg.pwlPoints || '0 0 1m 5'})${acPart}`;
  }
}

export function buildSimulationDirectiveString(cfg: SimulationConfig): string {
  const lines: string[] = [];
  if (cfg.analysis === 'op') {
    lines.push('.op');
  } else if (cfg.analysis === 'dc') {
    let dc = `.dc ${cfg.dcSource || 'V1'} ${cfg.dcStart || '0'} ${cfg.dcStop || '5'} ${cfg.dcStep || '0.1'}`;
    if (cfg.dcSource2) {
      dc += ` ${cfg.dcSource2} ${cfg.dcStart2 || '0'} ${cfg.dcStop2 || '5'} ${cfg.dcStep2 || '1'}`;
    }
    lines.push(dc);
  } else if (cfg.analysis === 'ac') {
    lines.push(`.ac ${cfg.acSweep} ${cfg.acPoints || 50} ${cfg.acStartFreq || '1'} ${cfg.acStopFreq || '1Meg'}`);
  } else if (cfg.analysis === 'tran') {
    const parts = ['.tran', cfg.tranStep || '0', cfg.tranStop || '10m'];
    if (cfg.tranStart && cfg.tranStart !== '0') {
      parts.push(cfg.tranStart);
      if (cfg.tranMaxStep) parts.push(cfg.tranMaxStep);
    } else if (cfg.tranMaxStep) {
      parts.push('0', cfg.tranMaxStep);
    }
    if (cfg.tranUic) parts.push('uic');
    lines.push(parts.join(' '));
  }

  if (cfg.tempCelsius !== 27) {
    lines.push(`.temp ${cfg.tempCelsius}`);
  }

  if (cfg.stepEnabled && cfg.stepTarget) {
    lines.push(`.step ${cfg.stepTarget} ${cfg.stepStart} ${cfg.stepStop} ${cfg.stepIncrement}`);
  }

  return lines.join('\n');
}

export function generateSpiceNetlist(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simConfig: SimulationConfig
): string {
  const lines: string[] = [];
  lines.push(`* VoltForge SPICE Netlist — ${doc.name}`);
  lines.push(`* Generated automatically from schematic connectivity graph`);
  lines.push('');

  const usedModels = new Set<string>();

  for (const c of doc.components) {
    if (c.kind === 'GND' || c.kind === 'LABEL') continue;
    const def = COMPONENT_CATALOG[c.kind];
    const pinNets = def.pins.map((p) => conn.pinNetMap[`${c.id}:${p.name}`] || 'NC');

    if (c.kind === 'R' || c.kind === 'C' || c.kind === 'L') {
      const extra = c.params?.ic ? ` IC=${c.params.ic}` : '';
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${c.value}${extra}`);
    } else if (c.kind === 'V' || c.kind === 'I') {
      const valStr = c.sourceConfig ? formatSourceValue(c.sourceConfig, c.value) : c.value;
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${valStr}`);
    } else if (c.kind === 'D' || c.kind === 'DZ' || c.kind === 'LED') {
      const mdl = c.model || c.value || def.defaultModel || '1N4148';
      usedModels.add(mdl);
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${mdl}`);
    } else if (c.kind === 'QN' || c.kind === 'QP') {
      const mdl = c.model || c.value || def.defaultModel || '2N2222';
      usedModels.add(mdl);
      // C B E
      const cNet = conn.pinNetMap[`${c.id}:C`] || 'NC';
      const bNet = conn.pinNetMap[`${c.id}:B`] || 'NC';
      const eNet = conn.pinNetMap[`${c.id}:E`] || 'NC';
      lines.push(`${c.ref} ${cNet} ${bNet} ${eNet} ${mdl}`);
    } else if (c.kind === 'MN' || c.kind === 'MP') {
      const mdl = c.model || c.value || def.defaultModel || '2N7000';
      usedModels.add(mdl);
      const dNet = conn.pinNetMap[`${c.id}:D`] || 'NC';
      const gNet = conn.pinNetMap[`${c.id}:G`] || 'NC';
      const sNet = conn.pinNetMap[`${c.id}:S`] || 'NC';
      const wParam = c.params?.W ? ` W=${c.params.W}` : '';
      const lParam = c.params?.L ? ` L=${c.params.L}` : '';
      lines.push(`${c.ref} ${dNet} ${gNet} ${sNet} ${sNet} ${mdl}${wParam}${lParam}`);
    } else if (c.kind === 'NJF' || c.kind === 'PJF') {
      const mdl = c.model || c.value || def.defaultModel || '2N5457';
      usedModels.add(mdl);
      const dNet = conn.pinNetMap[`${c.id}:D`] || 'NC';
      const gNet = conn.pinNetMap[`${c.id}:G`] || 'NC';
      const sNet = conn.pinNetMap[`${c.id}:S`] || 'NC';
      lines.push(`${c.ref} ${dNet} ${gNet} ${sNet} ${mdl}`);
    } else if (c.kind === 'OPAMP' || c.kind === 'COMP') {
      const mdl = c.model || c.value || def.defaultModel || 'OPAMP_IDEAL';
      usedModels.add(mdl);
      const inp = conn.pinNetMap[`${c.id}:INP`] || 'NC';
      const inn = conn.pinNetMap[`${c.id}:INN`] || 'NC';
      const out = conn.pinNetMap[`${c.id}:OUT`] || 'NC';
      lines.push(`XU_${c.ref} ${inp} ${inn} ${out} ${mdl}`);
    } else if (c.kind === 'SW') {
      const mdl = c.model || c.value || 'SW_STD';
      usedModels.add(mdl);
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${pinNets[2]} ${pinNets[3]} ${mdl}`);
    } else if (c.kind === 'E' || c.kind === 'G') {
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${pinNets[2]} ${pinNets[3]} ${c.value}`);
    } else if (c.kind === 'F' || c.kind === 'H') {
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${c.value}`);
    } else if (c.kind === 'B') {
      const expr = c.value.trim().toUpperCase().startsWith('V=') ? c.value.trim() : `V=${c.value.trim()}`;
      lines.push(`${c.ref} ${pinNets[0]} ${pinNets[1]} ${expr}`);
    } else if (c.kind === 'XFMR') {
      // Represented in our SPICE engine via ideal/coupled winding syntax T_ref p1 p2 s1 s2 ratio
      lines.push(`XFMR_${c.ref} ${pinNets[0]} ${pinNets[1]} ${pinNets[2]} ${pinNets[3]} ${c.value}`);
    }
  }

  // Emit referenced built-in .model cards
  const modelLines: string[] = [];
  for (const mdlName of usedModels) {
    const mdl = BUILTIN_SPICE_MODELS[mdlName];
    if (mdl) {
      const paramStr = Object.entries(mdl.params)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ');
      modelLines.push(`.model ${mdl.name} ${mdl.type}(${paramStr})`);
    }
  }
  if (modelLines.length > 0) {
    lines.push('');
    lines.push('* Semiconductor & Device Models');
    lines.push(...modelLines);
  }

  // Custom models attached to sheet
  if (doc.customModels.length > 0) {
    lines.push('');
    lines.push('* Custom Models & Subcircuits');
    lines.push(...doc.customModels);
  }

  // Schematic SPICE directives (non-analysis directives like .param, .ic, .model, .nodeset)
  const directiveTexts = doc.texts.filter((t) => t.type === 'directive');
  const analysisRegex = /^\.(op|dc|ac|tran|step|temp)\b/i;
  const nonAnalysisDirectives = directiveTexts.filter((t) => !analysisRegex.test(t.text.trim()));
  if (nonAnalysisDirectives.length > 0) {
    lines.push('');
    lines.push('* Schematic Directives');
    for (const d of nonAnalysisDirectives) {
      lines.push(d.text.trim());
    }
  }

  lines.push('');
  lines.push('* Simulation Control');
  lines.push(buildSimulationDirectiveString(simConfig));
  lines.push('.end');
  lines.push('');

  return lines.join('\n');
}
