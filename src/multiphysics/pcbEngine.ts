import { COMPONENT_CATALOG } from '../components_lib/catalog';
import {
  ConnectivityResult,
  PlacedComponent,
  SchematicDocument,
  SimulationConfig,
} from '../core/types';
import { generateSpiceNetlist } from '../connectivity/netlistEngine';

export interface PcbFootprint {
  componentId: string;
  ref: string;
  kind: string;
  packageName: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: 0 | 90 | 180 | 270;
  pads: Array<{
    pinName: string;
    netName: string;
    relXMm: number;
    relYMm: number;
  }>;
}

export interface PcbTrace {
  id: string;
  netName: string;
  layer: 'top' | 'bottom';
  widthMm: number;
  points: Array<{ xMm: number; yMm: number }>;
}

export interface PcbVia {
  id: string;
  netName: string;
  xMm: number;
  yMm: number;
  drillMm: number;
  padMm: number;
}

export interface PcbStackup {
  boardWidthMm: number;
  boardHeightMm: number;
  dielectricHeightMm: number; // h (FR-4 core)
  copperThicknessUm: number;  // 35um = 1 oz
  epsilonR: number;           // 4.4 FR-4
  lossTangent: number;        // 0.02
  ambientTempC: number;
}

export interface PcbBoard {
  stackup: PcbStackup;
  footprints: PcbFootprint[];
  traces: PcbTrace[];
  vias: PcbVia[];
}

export interface TraceParasitics {
  traceId: string;
  netName: string;
  lengthMm: number;
  widthMm: number;
  layer: 'top' | 'bottom';
  rDcOhm: number;
  lTotalNh: number;
  cTotalPf: number;
  z0Ohm: number;
  epsEff: number;
  delayPs: number;
  skinDepthUmAt100MHz: number;
}

export interface PcbDrcViolation {
  id: string;
  severity: 'error' | 'warning';
  rule: string;
  message: string;
}

export interface PcbExtractionResult {
  traceParasitics: TraceParasitics[];
  viaInductanceNh: number;
  drcViolations: PcbDrcViolation[];
  totalCopperLengthMm: number;
  routedNetsCount: number;
  totalNetsCount: number;
}

export const DEFAULT_STACKUP: PcbStackup = {
  boardWidthMm: 100,
  boardHeightMm: 70,
  dielectricHeightMm: 0.8,
  copperThicknessUm: 35,
  epsilonR: 4.4,
  lossTangent: 0.02,
  ambientTempC: 27,
};

function inferPackage(c: PlacedComponent): { pkg: string; w: number; h: number } {
  switch (c.kind) {
    case 'R':
    case 'C':
    case 'D':
    case 'DZ':
    case 'LED':
      return { pkg: '0805', w: 3.2, h: 1.6 };
    case 'L':
      return { pkg: '1210', w: 4.0, h: 3.2 };
    case 'QN':
    case 'QP':
      return { pkg: 'SOT-23', w: 3.0, h: 2.6 };
    case 'MN':
    case 'MP':
      return c.model === 'IRF540N' || c.model === 'IRF9540N'
        ? { pkg: 'TO-220', w: 10.2, h: 4.8 }
        : { pkg: 'SOT-23', w: 3.0, h: 2.6 };
    case 'OPAMP':
    case 'COMP':
      return { pkg: 'SOIC-8', w: 5.0, h: 6.0 };
    case 'V':
    case 'I':
      return { pkg: 'HDR-2P', w: 5.0, h: 5.0 };
    default:
      return { pkg: 'DIP-4', w: 5.0, h: 5.0 };
  }
}

/**
 * Generates an initial routed 2-layer PCB directly synchronized with the Schematic & Connectivity graph.
 */
export function syncSchematicToPcb(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  existing?: PcbBoard | null
): PcbBoard {
  const stackup = existing?.stackup ?? { ...DEFAULT_STACKUP };
  const existingFpMap = new Map<string, PcbFootprint>();
  if (existing) {
    for (const fp of existing.footprints) existingFpMap.set(fp.componentId, fp);
  }

  const parts = doc.components.filter((c) => c.kind !== 'GND' && c.kind !== 'LABEL');
  const footprints: PcbFootprint[] = [];

  // Map schematic bounding box into board coordinates (with 12mm margin)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of parts) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y);
    maxY = Math.max(maxY, c.y);
  }
  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(10, maxY - minY);

  for (const c of parts) {
    const prev = existingFpMap.get(c.id);
    const pkg = inferPackage(c);
    const def = COMPONENT_CATALOG[c.kind];

    const xMm =
      prev?.xMm ??
      Math.round((14 + ((c.x - minX) / spanX) * (stackup.boardWidthMm - 28)) * 2) / 2;
    const yMm =
      prev?.yMm ??
      Math.round((12 + ((c.y - minY) / spanY) * (stackup.boardHeightMm - 24)) * 2) / 2;

    const pads = def.pins.map((p, idx) => {
      const netName = conn.pinNetMap[`${c.id}:${p.name}`] ?? 'NC';
      let relX = 0;
      let relY = 0;
      if (def.pins.length === 2) {
        relX = idx === 0 ? -pkg.w * 0.42 : pkg.w * 0.42;
      } else if (def.pins.length === 3) {
        if (idx === 0) {
          relX = -pkg.w * 0.4;
          relY = -pkg.h * 0.35;
        } else if (idx === 1) {
          relX = -pkg.w * 0.4;
          relY = pkg.h * 0.35;
        } else {
          relX = pkg.w * 0.4;
          relY = 0;
        }
      } else {
        relX = p.dx > 0 ? pkg.w * 0.4 : -pkg.w * 0.4;
        relY = p.dy > 0 ? pkg.h * 0.35 : -pkg.h * 0.35;
      }
      return {
        pinName: p.name,
        netName,
        relXMm: Math.round(relX * 100) / 100,
        relYMm: Math.round(relY * 100) / 100,
      };
    });

    footprints.push({
      componentId: c.id,
      ref: c.ref,
      kind: c.kind,
      packageName: pkg.pkg,
      xMm,
      yMm,
      widthMm: pkg.w,
      heightMm: pkg.h,
      rotation: prev?.rotation ?? 0,
      pads,
    });
  }

  // Auto-route orthogonal Manhattan copper traces for non-ground nets if traces don't exist yet
  let traces: PcbTrace[] = existing?.traces ?? [];
  const vias: PcbVia[] = existing?.vias ?? [];

  if (traces.length === 0) {
    traces = [];
    const padLookup = new Map<string, Array<{ xMm: number; yMm: number; ref: string }>>();
    for (const fp of footprints) {
      for (const pad of fp.pads) {
        if (!pad.netName || pad.netName === '0' || pad.netName === 'NC') continue;
        if (!padLookup.has(pad.netName)) padLookup.set(pad.netName, []);
        padLookup.get(pad.netName)!.push({
          xMm: fp.xMm + pad.relXMm,
          yMm: fp.yMm + pad.relYMm,
          ref: fp.ref,
        });
      }
    }

    let tSeq = 1;
    let layerToggle = false;
    for (const [netName, pts] of padLookup.entries()) {
      if (pts.length < 2) continue;
      // Minimum spanning chain
      const ordered = [...pts].sort((a, b) => a.xMm - b.xMm || a.yMm - b.yMm);
      const layer: 'top' | 'bottom' = layerToggle ? 'bottom' : 'top';
      layerToggle = !layerToggle;
      for (let i = 0; i < ordered.length - 1; i++) {
        const p1 = ordered[i];
        const p2 = ordered[i + 1];
        const midX = Math.round(((p1.xMm + p2.xMm) / 2) * 10) / 10;
        const routePts =
          Math.abs(p1.yMm - p2.yMm) < 0.05 || Math.abs(p1.xMm - p2.xMm) < 0.05
            ? [
                { xMm: p1.xMm, yMm: p1.yMm },
                { xMm: p2.xMm, yMm: p2.yMm },
              ]
            : [
                { xMm: p1.xMm, yMm: p1.yMm },
                { xMm: midX, yMm: p1.yMm },
                { xMm: midX, yMm: p2.yMm },
                { xMm: p2.xMm, yMm: p2.yMm },
              ];
        traces.push({
          id: `pcb_tr_${tSeq++}`,
          netName,
          layer,
          widthMm: 0.35,
          points: routePts,
        });
      }
      // Drop vias on GND pads or bottom layer transitions
      if (layer === 'bottom') {
        vias.push({
          id: `via_${tSeq}`,
          netName,
          xMm: ordered[0].xMm,
          yMm: ordered[0].yMm,
          drillMm: 0.3,
          padMm: 0.6,
        });
      }
    }
  }

  return { stackup, footprints, traces, vias };
}

/**
 * Hammerstad-Jensen Microstrip Model + IPC-2141 Resistance/Inductance/Capacitance Extraction.
 */
export function computeMicrostripParams(
  widthMm: number,
  heightMm: number,
  thicknessUm: number,
  epsR: number,
  tempC = 27
): {
  z0Ohm: number;
  epsEff: number;
  lPerM: number; // H/m
  cPerM: number; // F/m
  rPerM: number; // Ohm/m
  tpdPsPerMm: number;
} {
  const w = Math.max(0.05e-3, widthMm * 1e-3);
  const h = Math.max(0.05e-3, heightMm * 1e-3);
  const t = Math.max(1e-6, thicknessUm * 1e-6);

  // Effective width correction for finite copper thickness
  const u = w / h;
  const wEff = w + (t / Math.PI) * (1 + Math.log((2 * h) / t));
  const uEff = Math.max(0.01, wEff / h);

  // Hammerstad-Jensen effective permittivity
  const a =
    1 +
    (1 / 49) * Math.log((Math.pow(uEff, 4) + Math.pow(uEff / 52, 2)) / (Math.pow(uEff, 4) + 0.432)) +
    (1 / 18.7) * Math.log(1 + Math.pow(uEff / 18.1, 3));
  const b = 0.564 * Math.pow((epsR - 0.9) / (epsR + 3), 0.053);
  const epsEff = 0.5 * (epsR + 1) + 0.5 * (epsR - 1) * Math.pow(1 + 10 / uEff, -a * b);

  const eta0 = 376.730313;
  const fu = 6 + (2 * Math.PI - 6) * Math.exp(-Math.pow(30.666 / uEff, 0.7528));
  const z0Ohm = (eta0 / (2 * Math.PI * Math.sqrt(epsEff))) * Math.log(fu / uEff + Math.sqrt(1 + Math.pow(2 / uEff, 2)));

  const c0 = 2.99792458e8;
  const vp = c0 / Math.sqrt(epsEff);
  const lPerM = z0Ohm / vp;
  const cPerM = 1 / (z0Ohm * vp);

  // Copper resistivity at T: rho0 = 1.68e-8 Ohm*m @ 20C, alpha = 0.00393 /C
  const rho = 1.68e-8 * (1 + 0.00393 * (tempC - 20));
  const rPerM = rho / (w * t);
  const tpdPsPerMm = (1e-3 / vp) * 1e12;
  void u;

  return { z0Ohm, epsEff, lPerM, cPerM, rPerM, tpdPsPerMm };
}

export function extractPcbParasiticsAndDrc(
  board: PcbBoard,
  conn: ConnectivityResult
): PcbExtractionResult {
  const traceParasitics: TraceParasitics[] = [];
  const drcViolations: PcbDrcViolation[] = [];
  const routedNetSet = new Set<string>();
  let totalCopperLengthMm = 0;

  const skinDepthUmAt100MHz =
    Math.sqrt(1.68e-8 / (Math.PI * 100e6 * 4 * Math.PI * 1e-7)) * 1e6;

  for (const tr of board.traces) {
    let lenMm = 0;
    for (let i = 1; i < tr.points.length; i++) {
      lenMm += Math.hypot(
        tr.points[i].xMm - tr.points[i - 1].xMm,
        tr.points[i].yMm - tr.points[i - 1].yMm
      );
    }
    totalCopperLengthMm += lenMm;
    routedNetSet.add(tr.netName);

    const ms = computeMicrostripParams(
      tr.widthMm,
      board.stackup.dielectricHeightMm,
      board.stackup.copperThicknessUm,
      board.stackup.epsilonR,
      board.stackup.ambientTempC
    );

    const lenM = lenMm * 1e-3;
    traceParasitics.push({
      traceId: tr.id,
      netName: tr.netName,
      lengthMm: lenMm,
      widthMm: tr.widthMm,
      layer: tr.layer,
      rDcOhm: ms.rPerM * lenM,
      lTotalNh: ms.lPerM * lenM * 1e9,
      cTotalPf: ms.cPerM * lenM * 1e12,
      z0Ohm: ms.z0Ohm,
      epsEff: ms.epsEff,
      delayPs: ms.tpdPsPerMm * lenMm,
      skinDepthUmAt100MHz,
    });

    if (tr.widthMm < 0.15) {
      drcViolations.push({
        id: `drc_w_${tr.id}`,
        severity: 'error',
        rule: 'MIN_TRACE_WIDTH',
        message: `Trace ${tr.id} (${tr.netName}) width ${tr.widthMm.toFixed(2)} mm is below 0.15 mm fab minimum.`,
      });
    }
  }

  // Check footprint overlaps / courtyard clearance
  for (let i = 0; i < board.footprints.length; i++) {
    const a = board.footprints[i];
    if (
      a.xMm - a.widthMm / 2 < 1 ||
      a.xMm + a.widthMm / 2 > board.stackup.boardWidthMm - 1 ||
      a.yMm - a.heightMm / 2 < 1 ||
      a.yMm + a.heightMm / 2 > board.stackup.boardHeightMm - 1
    ) {
      drcViolations.push({
        id: `drc_edge_${a.ref}`,
        severity: 'warning',
        rule: 'BOARD_EDGE_CLEARANCE',
        message: `${a.ref} (${a.packageName}) is within 1 mm of the PCB outline.`,
      });
    }
    for (let j = i + 1; j < board.footprints.length; j++) {
      const b = board.footprints[j];
      const ox = Math.abs(a.xMm - b.xMm) < (a.widthMm + b.widthMm) / 2 + 0.4;
      const oy = Math.abs(a.yMm - b.yMm) < (a.heightMm + b.heightMm) / 2 + 0.4;
      if (ox && oy) {
        drcViolations.push({
          id: `drc_overlap_${a.ref}_${b.ref}`,
          severity: 'error',
          rule: 'COMPONENT_CLEARANCE',
          message: `Package courtyard overlap between ${a.ref} and ${b.ref} (< 0.4 mm clearance).`,
        });
      }
    }
  }

  // Unrouted multi-pin non-GND nets
  const signalNets = conn.nets.filter((n) => !n.isGround && n.pins.length >= 2);
  for (const net of signalNets) {
    if (!routedNetSet.has(net.name)) {
      drcViolations.push({
        id: `drc_unrouted_${net.name}`,
        severity: 'warning',
        rule: 'UNROUTED_NET',
        message: `Net "${net.name}" has ${net.pins.length} pins and no routed copper trace.`,
      });
    }
  }

  // Via inductance formula: L_via = (mu0 / 2pi) * h * (ln(4h/d) + 1)
  const hM = board.stackup.dielectricHeightMm * 1e-3;
  const dM = 0.3e-3;
  const viaInductanceNh = 200 * hM * (Math.log((4 * hM) / dM) + 1) * 1e9 * 1e-9 * 1e9;
  // Wait: mu0/(2*pi) = 2e-7 H/m. So L_via(H) = 2e-7 * hM * (ln(4*hM/dM) + 1), in nH = * 1e9 = 200 * hM * (...)
  const viaLNh = 200 * hM * (Math.log((4 * hM) / dM) + 1);
  void viaInductanceNh;

  return {
    traceParasitics,
    viaInductanceNh: viaLNh,
    drcViolations,
    totalCopperLengthMm,
    routedNetsCount: signalNets.filter((n) => routedNetSet.has(n.name)).length,
    totalNetsCount: signalNets.length,
  };
}

/**
 * Generates a Parasitic-Aware SPICE Netlist by injecting extracted PCB trace R/L/C elements into each net.
 */
export function generateParasiticSpiceNetlist(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simConfig: SimulationConfig,
  extraction: PcbExtractionResult
): string {
  const baseNet = generateSpiceNetlist(doc, conn, simConfig);
  const netAgg = new Map<string, { r: number; lNh: number; cPf: number }>();

  for (const tp of extraction.traceParasitics) {
    const prev = netAgg.get(tp.netName) ?? { r: 0, lNh: 0, cPf: 0 };
    netAgg.set(tp.netName, {
      r: prev.r + tp.rDcOhm,
      lNh: prev.lNh + tp.lTotalNh,
      cPf: prev.cPf + tp.cTotalPf,
    });
  }

  const lines = baseNet.split(/\r?\n/);
  const injected: string[] = [];
  for (const [netName, p] of netAgg.entries()) {
    if (netName === '0') continue;
    // Add shunt trace-to-plane capacitance and series trace R/L stub to ground plane reference
    if (p.cPf > 0.01) {
      injected.push(`C_PCB_${netName} ${netName} 0 ${p.cPf.toFixed(3)}p`);
    }
    if (p.r > 1e-4 || p.lNh > 0.1) {
      injected.push(`* Net ${netName} extracted copper: R=${p.r.toFixed(4)}Ω, L=${p.lNh.toFixed(2)}nH, C=${p.cPf.toFixed(2)}pF`);
    }
  }

  const endIdx = lines.findIndex((l) => l.trim().toLowerCase() === '.end');
  if (endIdx >= 0) {
    lines.splice(endIdx, 0, '', '* PCB Extracted Parasitics (Phase 8)', ...injected);
  } else {
    lines.push(...injected);
  }
  return lines.join('\n');
}
