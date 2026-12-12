/**
 * Phase 16: Universal Engineering Graph Engine
 * Unified mathematical & topological graph linking:
 * - Schematic Components, Electrical Nets, Physics Equations, Solvers, Device Models, PCB Traces, and Research Campaigns
 * - Supports Directed & Undirected traversal, Cycle Detection, Topological Sorting, Dynamic Math Node Evaluation, and CSV Export
 */

import { ConnectivityResult, SchematicDocument, SimulationResult } from '../core/types';
import { evaluateMathExpression } from '../spice/sources';
import { ParsedEquation } from './researchEngine';

export type EngineeringNodeKind =
  | 'component'
  | 'net'
  | 'model'
  | 'equation'
  | 'solver'
  | 'result';

export interface EngineeringNode {
  id: string;
  label: string;
  kind: EngineeringNodeKind;
  layer: number; // X column hint for hierarchical DAG layout
  valueDisplay: string;
  numericValue?: number;
  metadata: Record<string, string | number>;
}

export interface EngineeringEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  weight: number;
  directed: boolean;
}

export interface EngineeringGraph {
  nodes: EngineeringNode[];
  edges: EngineeringEdge[];
  hasCycle: boolean;
  topologicalOrder: string[];
  connectedComponents: number;
}

export function buildUniversalEngineeringGraph(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simResult: SimulationResult | null,
  equations: ParsedEquation[],
  customExpression?: { name: string; expr: string }
): EngineeringGraph {
  const nodes: EngineeringNode[] = [];
  const edges: EngineeringEdge[] = [];
  const nodeIds = new Set<string>();

  const addNode = (n: EngineeringNode) => {
    if (!nodeIds.has(n.id)) {
      nodeIds.add(n.id);
      nodes.push(n);
    }
  };

  // Layer 0: Models & Custom Equations
  const usedModels = new Set<string>();
  for (const c of doc.components) {
    if (c.model) usedModels.add(c.model);
  }
  for (const m of usedModels) {
    addNode({
      id: `model:${m}`,
      label: `.model ${m}`,
      kind: 'model',
      layer: 0,
      valueDisplay: 'SPICE Card',
      metadata: { modelName: m },
    });
  }

  for (const eq of equations.slice(0, 6)) {
    addNode({
      id: `eq:${eq.id}`,
      label: `${eq.lhs} = ...`,
      kind: 'equation',
      layer: 0,
      valueDisplay: eq.rhs,
      metadata: { equation: eq.raw, vars: eq.variables.join(', ') },
    });
  }

  // Layer 1: Components
  const opStep = simResult?.steps[0];
  for (const c of doc.components) {
    if (c.kind === 'GND' || c.kind === 'LABEL') continue;
    const opI = opStep?.opCurrents[c.ref];
    addNode({
      id: `comp:${c.id}`,
      label: `${c.ref} (${c.kind})`,
      kind: 'component',
      layer: 1,
      valueDisplay: opI !== undefined ? `${c.value} | I=${opI.toExponential(2)}A` : c.value,
      numericValue: opI,
      metadata: { ref: c.ref, kind: c.kind, value: c.value, model: c.model ?? '-' },
    });
    if (c.model && nodeIds.has(`model:${c.model}`)) {
      edges.push({
        id: `e_mod_${c.id}`,
        source: `model:${c.model}`,
        target: `comp:${c.id}`,
        relation: 'characterizes',
        weight: 1.0,
        directed: true,
      });
    }
  }

  // Layer 2: Electrical Nets
  for (const net of conn.nets) {
    const vOp = net.isGround ? 0 : opStep?.opVoltages[net.name];
    addNode({
      id: `net:${net.name}`,
      label: net.isGround ? 'GND (0)' : `Net ${net.name}`,
      kind: 'net',
      layer: 2,
      valueDisplay: vOp !== undefined ? `${vOp.toFixed(4)} V` : `${net.pins.length} pins`,
      numericValue: vOp,
      metadata: { netName: net.name, pinCount: net.pins.length, nodeNum: net.nodeNumber },
    });

    const linkedComps = new Set<string>();
    for (const pin of net.pins) {
      if (nodeIds.has(`comp:${pin.componentId}`) && !linkedComps.has(pin.componentId)) {
        linkedComps.add(pin.componentId);
        edges.push({
          id: `e_net_${pin.componentId}_${net.name}`,
          source: `comp:${pin.componentId}`,
          target: `net:${net.name}`,
          relation: `pin:${pin.pinName}`,
          weight: 1.0,
          directed: true,
        });
      }
    }
  }

  // Layer 3: Multi-Physics Solvers
  const solverIds = [
    { id: 'solver:spice', label: 'MNA SPICE Engine', val: simResult ? `${simResult.elapsedMs.toFixed(1)} ms` : 'Ready' },
    { id: 'solver:pcb', label: 'PCB Parasitic Extractor', val: 'Hammerstad-Jensen' },
    { id: 'solver:thermal', label: '2D Thermal PDE', val: 'Conduction+Conv' },
    { id: 'solver:tcad', label: '1D TCAD Poisson', val: 'Drift-Diffusion' },
  ];
  for (const s of solverIds) {
    addNode({
      id: s.id,
      label: s.label,
      kind: 'solver',
      layer: 3,
      valueDisplay: s.val,
      metadata: { engine: s.label },
    });
  }

  // Connect non-ground nets to MNA SPICE Solver
  for (const net of conn.nets.slice(0, 8)) {
    edges.push({
      id: `e_solve_${net.name}`,
      source: `net:${net.name}`,
      target: 'solver:spice',
      relation: 'KCL_MNA',
      weight: 1.0,
      directed: true,
    });
  }
  for (const eq of equations.slice(0, 4)) {
    const tgt = eq.lhs.toLowerCase().includes('vbi')
      ? 'solver:tcad'
      : eq.lhs.toLowerCase().includes('t_')
        ? 'solver:thermal'
        : 'solver:spice';
    edges.push({
      id: `e_eq_${eq.id}`,
      source: `eq:${eq.id}`,
      target: tgt,
      relation: 'governs',
      weight: 0.9,
      directed: true,
    });
  }

  // Layer 4: Output Results & Custom Math Node
  if (simResult && simResult.steps.length > 0) {
    addNode({
      id: 'res:op_summary',
      label: `SPICE Output (${simResult.analysis.toUpperCase()})`,
      kind: 'result',
      layer: 4,
      valueDisplay: `${simResult.stats.timepoints} pts | ${simResult.stats.nodes} nodes`,
      metadata: { nodes: simResult.stats.nodes, iterations: simResult.stats.iterations },
    });
    edges.push({
      id: 'e_spice_res',
      source: 'solver:spice',
      target: 'res:op_summary',
      relation: 'produces',
      weight: 1.0,
      directed: true,
    });
    edges.push({
      id: 'e_spice_thermal',
      source: 'solver:spice',
      target: 'solver:thermal',
      relation: 'P = V*I heat',
      weight: 1.0,
      directed: true,
    });
  }

  if (customExpression && customExpression.expr.trim()) {
    const scope: Record<string, number> = { pi: Math.PI, e: Math.E };
    if (opStep) {
      for (const [k, v] of Object.entries(opStep.opVoltages)) scope[`V_${k}`] = v;
      for (const [k, v] of Object.entries(opStep.opCurrents)) scope[`I_${k}`] = v;
    }
    const nodeV: Record<string, number> = opStep ? { ...opStep.opVoltages } : {};
    const evaluated = evaluateMathExpression(customExpression.expr, nodeV, scope);
    addNode({
      id: 'res:custom_expr',
      label: customExpression.name || 'Custom Math Node',
      kind: 'result',
      layer: 4,
      valueDisplay: Number.isFinite(evaluated) ? evaluated.toPrecision(5) : 'NaN',
      numericValue: Number.isFinite(evaluated) ? evaluated : undefined,
      metadata: { expression: customExpression.expr },
    });
    edges.push({
      id: 'e_custom_math',
      source: 'solver:spice',
      target: 'res:custom_expr',
      relation: 'evaluates',
      weight: 1.0,
      directed: true,
    });
  }

  // Kahn's topological sort + cycle detection
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const uAdj = new Map<string, string[]>();
  for (const n of nodes) {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
    uAdj.set(n.id, []);
  }
  for (const e of edges) {
    adj.get(e.source)?.push(e.target);
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
    uAdj.get(e.source)?.push(e.target);
    uAdj.get(e.target)?.push(e.source);
  }

  const queue: string[] = [];
  for (const [id, d] of inDeg.entries()) {
    if (d === 0) queue.push(id);
  }
  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    topologicalOrder.push(u);
    for (const v of adj.get(u) ?? []) {
      const nd = (inDeg.get(v) ?? 1) - 1;
      inDeg.set(v, nd);
      if (nd === 0) queue.push(v);
    }
  }
  const hasCycle = topologicalOrder.length < nodes.length;

  // Undirected connected components
  const visited = new Set<string>();
  let connectedComponents = 0;
  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    connectedComponents++;
    const stack = [n.id];
    visited.add(n.id);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nxt of uAdj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
  }

  return {
    nodes,
    edges,
    hasCycle,
    topologicalOrder,
    connectedComponents,
  };
}

export function exportGraphSpreadsheetCsv(graph: EngineeringGraph): string {
  const header = 'NodeID,Kind,Label,Layer,ValueDisplay,NumericValue';
  const rows = graph.nodes.map(
    (n) =>
      `"${n.id}","${n.kind}","${n.label.replace(/"/g, '""')}",${n.layer},"${n.valueDisplay.replace(/"/g, '""')}",${n.numericValue ?? ''}`
  );
  return [header, ...rows].join('\n');
}
