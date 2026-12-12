import {
  AnalysisType,
  ComplexNumber,
  DiagnosticMessage,
  SimulationConfig,
  SimulationResult,
  SimulationStepData,
  SpiceModelCard,
} from '../core/types';
import { parseEngineeringValue } from '../core/units';
import {
  evaluateBjt,
  evaluateDiode,
  evaluateJfet,
  evaluateMosfet,
  pnjlim,
  thermalVoltage,
} from './devicePhysics';
import { ComplexMatrix, RealMatrix } from './matrix';
import { ParsedNetlist, parseSpiceNetlist, SpiceElement } from './parser';
import { evaluateMathExpression, evaluateSourceAtTime, getSourceBreakpoints } from './sources';

export interface SolverOptions {
  reltol?: number;
  abstol?: number;
  vntol?: number;
  gmin?: number;
  maxIterations?: number;
  integrationMethod?: 'trapezoidal' | 'backward_euler';
}

interface CapState {
  vPrev: number;
  iPrev: number;
  geqPrev: number;
  ieqPrev: number;
}

interface IndState {
  iPrev: number;
  vPrev: number;
}

interface CompiledCircuit {
  nodeNames: string[]; // index 0 -> nodeIndex 0 (ground '0' is -1)
  nodeIndexMap: Map<string, number>;
  branchNames: string[]; // branch current labels (e.g. V1, L1, E1, ...)
  branchIndexMap: Map<string, number>; // offset by nodeCount in MNA vector
  elements: SpiceElement[];
  models: Record<string, SpiceModelCard>;
  params: Record<string, number>;
  icNodes: Record<string, number>;
  opampNodes: Map<string, number>; // ref -> internal pole node index
  numNodes: number;
  numBranches: number;
  totalVars: number;
}

function compileCircuit(parsed: ParsedNetlist): CompiledCircuit {
  const nodeSet = new Set<string>();
  const addNode = (n: string) => {
    if (n && n !== '0' && n.toUpperCase() !== 'GND' && n !== 'NC') {
      nodeSet.add(n);
    }
  };

  for (const el of parsed.elements) {
    switch (el.kind) {
      case 'R':
      case 'C':
      case 'L':
      case 'V':
      case 'I':
      case 'D':
      case 'B':
      case 'F':
      case 'H':
        addNode(el.n1);
        addNode(el.n2);
        break;
      case 'Q':
        addNode(el.nc);
        addNode(el.nb);
        addNode(el.ne);
        break;
      case 'M':
        addNode(el.nd);
        addNode(el.ng);
        addNode(el.ns);
        addNode(el.nb);
        break;
      case 'J':
        addNode(el.nd);
        addNode(el.ng);
        addNode(el.ns);
        break;
      case 'E':
      case 'G':
      case 'S':
        addNode(el.n1);
        addNode(el.n2);
        addNode(el.nc1);
        addNode(el.nc2);
        break;
      case 'OPAMP':
        addNode(el.inp);
        addNode(el.inn);
        addNode(el.out);
        nodeSet.add(`__opamp_mid_${el.ref}`);
        break;
      case 'XFMR':
        addNode(el.p1);
        addNode(el.p2);
        addNode(el.s1);
        addNode(el.s2);
        break;
    }
  }

  const nodeNames = Array.from(nodeSet);
  const nodeIndexMap = new Map<string, number>();
  nodeNames.forEach((n, idx) => nodeIndexMap.set(n, idx));

  const opampNodes = new Map<string, number>();
  for (const el of parsed.elements) {
    if (el.kind === 'OPAMP') {
      opampNodes.set(el.ref, nodeIndexMap.get(`__opamp_mid_${el.ref}`)!);
    }
  }

  const branchNames: string[] = [];
  const branchIndexMap = new Map<string, number>();
  const addBranch = (ref: string) => {
    const idx = nodeNames.length + branchNames.length;
    branchNames.push(ref);
    branchIndexMap.set(ref, idx);
  };

  for (const el of parsed.elements) {
    if (el.kind === 'V' || el.kind === 'L' || el.kind === 'E' || el.kind === 'H' || el.kind === 'B' || el.kind === 'XFMR') {
      addBranch(el.ref);
    }
  }

  return {
    nodeNames,
    nodeIndexMap,
    branchNames,
    branchIndexMap,
    elements: parsed.elements,
    models: parsed.models,
    params: parsed.params,
    icNodes: parsed.icNodes,
    opampNodes,
    numNodes: nodeNames.length,
    numBranches: branchNames.length,
    totalVars: nodeNames.length + branchNames.length,
  };
}

function getNodeIdx(cc: CompiledCircuit, name: string): number {
  if (!name || name === '0' || name.toUpperCase() === 'GND' || name === 'NC') return -1;
  return cc.nodeIndexMap.get(name) ?? -1;
}

function getV(x: Float64Array, idx: number): number {
  return idx >= 0 ? x[idx] : 0;
}

function getModel(cc: CompiledCircuit, name: string): SpiceModelCard | undefined {
  return cc.models[name] || cc.models[name.toUpperCase()];
}

interface StampContext {
  time: number;
  dt: number;
  isTransient: boolean;
  isDcOp: boolean;
  method: 'trapezoidal' | 'backward_euler';
  gmin: number;
  tempC: number;
  sourceScale: number;
  dcOverrides: Record<string, number>;
  capStates: Map<string, CapState>;
  indStates: Map<string, IndState>;
  nonlinearCapStates: Map<string, CapState>;
  nrDeviceVoltages?: Map<string, number>;
}

function stampLinearAndNonlinear(
  cc: CompiledCircuit,
  mat: RealMatrix,
  rhs: Float64Array,
  xCurr: Float64Array,
  xPrevNr: Float64Array,
  ctx: StampContext,
  enablePnjLim: boolean
): { pnjLimited: boolean } {
  let pnjLimited = false;
  mat.clear();
  rhs.fill(0);

  // Tiny gmin from every node to ground to prevent singular floating islands
  for (let i = 0; i < cc.numNodes; i++) {
    mat.add(i, i, ctx.gmin);
  }

  const stampConductor = (n1: number, n2: number, g: number) => {
    if (n1 >= 0) mat.add(n1, n1, g);
    if (n2 >= 0) mat.add(n2, n2, g);
    if (n1 >= 0 && n2 >= 0) {
      mat.add(n1, n2, -g);
      mat.add(n2, n1, -g);
    }
  };

  const stampCurrentSource = (n1: number, n2: number, currentN1ToN2: number) => {
    // Current leaves n1 and enters n2: KCL at n1 adds +I to leaving, so RHS gets -I
    if (n1 >= 0) rhs[n1] -= currentN1ToN2;
    if (n2 >= 0) rhs[n2] += currentN1ToN2;
  };

  const stampDynamicCap = (key: string, n1: number, n2: number, cVal: number) => {
    if (!ctx.isTransient || ctx.dt <= 0 || cVal <= 0) return;
    const st = ctx.nonlinearCapStates.get(key) ?? { vPrev: getV(xPrevNr, n1) - getV(xPrevNr, n2), iPrev: 0, geqPrev: 0, ieqPrev: 0 };
    if (ctx.method === 'trapezoidal') {
      const geq = (2 * cVal) / ctx.dt;
      const ieq = geq * st.vPrev + st.iPrev;
      stampConductor(n1, n2, geq);
      stampCurrentSource(n1, n2, -ieq);
    } else {
      const geq = cVal / ctx.dt;
      const ieq = geq * st.vPrev;
      stampConductor(n1, n2, geq);
      stampCurrentSource(n1, n2, -ieq);
    }
  };

  // Build voltage map for behavioral B-sources
  const voltageMap: Record<string, number> = {};
  for (let i = 0; i < cc.numNodes; i++) {
    voltageMap[cc.nodeNames[i]] = xCurr[i];
  }

  for (const el of cc.elements) {
    switch (el.kind) {
      case 'R': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        stampConductor(n1, n2, 1 / Math.max(1e-6, el.value));
        break;
      }

      case 'C': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        if (ctx.isTransient && ctx.dt > 0) {
          const st = ctx.capStates.get(el.ref) ?? { vPrev: 0, iPrev: 0, geqPrev: 0, ieqPrev: 0 };
          if (ctx.method === 'trapezoidal') {
            const geq = (2 * el.value) / ctx.dt;
            const ieq = geq * st.vPrev + st.iPrev;
            stampConductor(n1, n2, geq);
            stampCurrentSource(n1, n2, -ieq);
          } else {
            const geq = el.value / ctx.dt;
            const ieq = geq * st.vPrev;
            stampConductor(n1, n2, geq);
            stampCurrentSource(n1, n2, -ieq);
          }
        }
        break;
      }

      case 'L': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const br = cc.branchIndexMap.get(el.ref)!;
        if (n1 >= 0) {
          mat.add(n1, br, 1);
          mat.add(br, n1, 1);
        }
        if (n2 >= 0) {
          mat.add(n2, br, -1);
          mat.add(br, n2, -1);
        }
        if (ctx.isTransient && ctx.dt > 0) {
          const st = ctx.indStates.get(el.ref) ?? { iPrev: 0, vPrev: 0 };
          if (ctx.method === 'trapezoidal') {
            const req = (2 * el.value) / ctx.dt;
            mat.add(br, br, -req);
            rhs[br] += -req * st.iPrev - st.vPrev;
          } else {
            const req = el.value / ctx.dt;
            mat.add(br, br, -req);
            rhs[br] += -req * st.iPrev;
          }
        } else {
          // DC short with tiny 1uOhm resistance to prevent singular inductor loops
          mat.add(br, br, -1e-6);
        }
        break;
      }

      case 'V': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const br = cc.branchIndexMap.get(el.ref)!;
        if (n1 >= 0) {
          mat.add(n1, br, 1);
          mat.add(br, n1, 1);
        }
        if (n2 >= 0) {
          mat.add(n2, br, -1);
          mat.add(br, n2, -1);
        }
        let vVal: number;
        if (el.ref in ctx.dcOverrides) {
          vVal = ctx.dcOverrides[el.ref];
        } else if (ctx.isTransient) {
          vVal = evaluateSourceAtTime(el.spec, ctx.time);
        } else {
          vVal = el.spec.dcValue;
        }
        rhs[br] += vVal * ctx.sourceScale;
        break;
      }

      case 'I': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        let iVal: number;
        if (el.ref in ctx.dcOverrides) {
          iVal = ctx.dcOverrides[el.ref];
        } else if (ctx.isTransient) {
          iVal = evaluateSourceAtTime(el.spec, ctx.time);
        } else {
          iVal = el.spec.dcValue;
        }
        stampCurrentSource(n1, n2, iVal * ctx.sourceScale);
        break;
      }

      case 'E': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const nc1 = getNodeIdx(cc, el.nc1);
        const nc2 = getNodeIdx(cc, el.nc2);
        const br = cc.branchIndexMap.get(el.ref)!;
        if (n1 >= 0) {
          mat.add(n1, br, 1);
          mat.add(br, n1, 1);
        }
        if (n2 >= 0) {
          mat.add(n2, br, -1);
          mat.add(br, n2, -1);
        }
        if (nc1 >= 0) mat.add(br, nc1, -el.gain);
        if (nc2 >= 0) mat.add(br, nc2, el.gain);
        break;
      }

      case 'G': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const nc1 = getNodeIdx(cc, el.nc1);
        const nc2 = getNodeIdx(cc, el.nc2);
        if (n1 >= 0 && nc1 >= 0) mat.add(n1, nc1, el.gm);
        if (n1 >= 0 && nc2 >= 0) mat.add(n1, nc2, -el.gm);
        if (n2 >= 0 && nc1 >= 0) mat.add(n2, nc1, -el.gm);
        if (n2 >= 0 && nc2 >= 0) mat.add(n2, nc2, el.gm);
        break;
      }

      case 'F': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const vBr = cc.branchIndexMap.get(el.vref);
        if (vBr !== undefined) {
          if (n1 >= 0) mat.add(n1, vBr, el.gain);
          if (n2 >= 0) mat.add(n2, vBr, -el.gain);
        }
        break;
      }

      case 'H': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const br = cc.branchIndexMap.get(el.ref)!;
        const vBr = cc.branchIndexMap.get(el.vref);
        if (n1 >= 0) {
          mat.add(n1, br, 1);
          mat.add(br, n1, 1);
        }
        if (n2 >= 0) {
          mat.add(n2, br, -1);
          mat.add(br, n2, -1);
        }
        if (vBr !== undefined) {
          mat.add(br, vBr, -el.rm);
        }
        break;
      }

      case 'XFMR': {
        const p1 = getNodeIdx(cc, el.p1);
        const p2 = getNodeIdx(cc, el.p2);
        const s1 = getNodeIdx(cc, el.s1);
        const s2 = getNodeIdx(cc, el.s2);
        const br = cc.branchIndexMap.get(el.ref)!;
        const n = el.ratio;
        // Secondary current I_s enters s1, leaves s2; reflected primary current -n*I_s enters p1
        if (s1 >= 0) {
          mat.add(s1, br, 1);
          mat.add(br, s1, 1);
        }
        if (s2 >= 0) {
          mat.add(s2, br, -1);
          mat.add(br, s2, -1);
        }
        if (p1 >= 0) {
          mat.add(p1, br, -n);
          mat.add(br, p1, -n);
        }
        if (p2 >= 0) {
          mat.add(p2, br, n);
          mat.add(br, p2, n);
        }
        // Small magnetizing path across primary & leakage resistance for DC stability
        stampConductor(p1, p2, 1e-6);
        mat.add(br, br, -1e-4);
        break;
      }

      case 'B': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const br = cc.branchIndexMap.get(el.ref)!;
        if (n1 >= 0) {
          mat.add(n1, br, 1);
          mat.add(br, n1, 1);
        }
        if (n2 >= 0) {
          mat.add(n2, br, -1);
          mat.add(br, n2, -1);
        }
        const f0 = evaluateMathExpression(el.expr, voltageMap, cc.params, ctx.time) * ctx.sourceScale;
        const eps = 1e-5;
        let jacDotX = 0;
        for (let i = 0; i < cc.numNodes; i++) {
          const nName = cc.nodeNames[i];
          const orig = voltageMap[nName];
          voltageMap[nName] = orig + eps;
          const f1 = evaluateMathExpression(el.expr, voltageMap, cc.params, ctx.time) * ctx.sourceScale;
          voltageMap[nName] = orig;
          const df = (f1 - f0) / eps;
          if (Math.abs(df) > 1e-12) {
            mat.add(br, i, -df);
            jacDotX += df * orig;
          }
        }
        rhs[br] += f0 - jacDotX;
        break;
      }

      case 'D': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const mdl = getModel(cc, el.model);
        const vdRaw = getV(xCurr, n1) - getV(xCurr, n2);
        let vd = vdRaw;
        const dKey = `${el.ref}_vd`;
        if (enablePnjLim) {
          const vt = thermalVoltage(ctx.tempC);
          const n = mdl?.params.N ?? 1.5;
          const is = mdl?.params.IS ?? 1e-14;
          const nVt = n * vt;
          const vcrit = nVt * Math.log(nVt / (Math.SQRT2 * is));
          const vdOld = ctx.nrDeviceVoltages?.get(dKey) ?? (getV(xPrevNr, n1) - getV(xPrevNr, n2));
          vd = pnjlim(vdRaw, vdOld, nVt, vcrit, mdl?.params.BV ?? 1e6);
          if (Math.abs(vd - vdRaw) > 1e-6) pnjLimited = true;
        }
        ctx.nrDeviceVoltages?.set(dKey, vd);
        const res = evaluateDiode(vd, mdl, ctx.tempC, ctx.gmin);
        const ieq = res.id - res.gd * vd;
        stampConductor(n1, n2, res.gd);
        stampCurrentSource(n1, n2, ieq);
        stampDynamicCap(`${el.ref}_cj`, n1, n2, res.cap);
        break;
      }

      case 'Q': {
        const nc = getNodeIdx(cc, el.nc);
        const nb = getNodeIdx(cc, el.nb);
        const ne = getNodeIdx(cc, el.ne);
        const mdl = getModel(cc, el.model);
        const sign = el.polarity === 'PNP' ? -1 : 1;

        const vbeRaw = sign * (getV(xCurr, nb) - getV(xCurr, ne));
        const vbcRaw = sign * (getV(xCurr, nb) - getV(xCurr, nc));
        let vbe = vbeRaw;
        let vbc = vbcRaw;
        const beKey = `${el.ref}_vbe`;
        const bcKey = `${el.ref}_vbc`;
        if (enablePnjLim) {
          const vt = thermalVoltage(ctx.tempC);
          const is = mdl?.params.IS ?? 1e-14;
          const vcrit = vt * Math.log(vt / (Math.SQRT2 * is));
          const vbeOld = ctx.nrDeviceVoltages?.get(beKey) ?? sign * (getV(xPrevNr, nb) - getV(xPrevNr, ne));
          const vbcOld = ctx.nrDeviceVoltages?.get(bcKey) ?? sign * (getV(xPrevNr, nb) - getV(xPrevNr, nc));
          vbe = pnjlim(vbeRaw, vbeOld, vt, vcrit);
          vbc = pnjlim(vbcRaw, vbcOld, vt, vcrit);
          if (Math.abs(vbe - vbeRaw) > 1e-6 || Math.abs(vbc - vbcRaw) > 1e-6) {
            pnjLimited = true;
          }
        }
        ctx.nrDeviceVoltages?.set(beKey, vbe);
        ctx.nrDeviceVoltages?.set(bcKey, vbc);

        const res = evaluateBjt(vbe, vbc, mdl, ctx.tempC, ctx.gmin);

        // Stamp BJT linearized Jacobian around clamped (vbe, vbc):
        // dIc/dVb = gm + go, dIc/dVc = -go, dIc/dVe = -gm
        // dIb/dVb = gpi + gmu, dIb/dVc = -gmu, dIb/dVe = -gpi
        // dIe = -(dIc + dIb)
        const dIc_dVb = res.gm + res.go;
        const dIc_dVc = -res.go;
        const dIc_dVe = -res.gm;

        const dIb_dVb = res.gpi + res.gmu;
        const dIb_dVc = -res.gmu;
        const dIb_dVe = -res.gpi;

        const dIe_dVb = -(dIc_dVb + dIb_dVb);
        const dIe_dVc = -(dIc_dVc + dIb_dVc);
        const dIe_dVe = -(dIc_dVe + dIb_dVe);

        if (nc >= 0) {
          if (nb >= 0) mat.add(nc, nb, dIc_dVb);
          mat.add(nc, nc, dIc_dVc);
          if (ne >= 0) mat.add(nc, ne, dIc_dVe);
          rhs[nc] += sign * (res.gm * vbe + res.go * vbc - res.ic);
        }
        if (nb >= 0) {
          mat.add(nb, nb, dIb_dVb);
          if (nc >= 0) mat.add(nb, nc, dIb_dVc);
          if (ne >= 0) mat.add(nb, ne, dIb_dVe);
          rhs[nb] += sign * (res.gpi * vbe + res.gmu * vbc - res.ib);
        }
        if (ne >= 0) {
          if (nb >= 0) mat.add(ne, nb, dIe_dVb);
          if (nc >= 0) mat.add(ne, nc, dIe_dVc);
          mat.add(ne, ne, dIe_dVe);
          rhs[ne] += sign * (-(res.gm + res.gpi) * vbe - (res.go + res.gmu) * vbc - res.ie);
        }

        stampDynamicCap(`${el.ref}_cbe`, nb, ne, res.cbe);
        stampDynamicCap(`${el.ref}_cbc`, nb, nc, res.cbc);
        break;
      }

      case 'M': {
        const nd = getNodeIdx(cc, el.nd);
        const ng = getNodeIdx(cc, el.ng);
        const ns = getNodeIdx(cc, el.ns);
        const mdl = getModel(cc, el.model);
        const sign = el.polarity === 'PMOS' ? -1 : 1;
        const vgs = sign * (getV(xCurr, ng) - getV(xCurr, ns));
        const vds = sign * (getV(xCurr, nd) - getV(xCurr, ns));
        const res = evaluateMosfet(vgs, vds, mdl, el.w, el.l, ctx.gmin);
        const id0 = sign * res.id;

        const vg = getV(xCurr, ng);
        const vd = getV(xCurr, nd);
        const vs = getV(xCurr, ns);

        // Id leaves Drain, enters Source:
        // dId/dVg = gm, dId/dVd = gds, dId/dVs = -(gm + gds)
        const dId_dVg = res.gm;
        const dId_dVd = res.gds;
        const dId_dVs = -(res.gm + res.gds);

        if (nd >= 0) {
          if (ng >= 0) mat.add(nd, ng, dId_dVg);
          mat.add(nd, nd, dId_dVd);
          if (ns >= 0) mat.add(nd, ns, dId_dVs);
          rhs[nd] += dId_dVg * vg + dId_dVd * vd + dId_dVs * vs - id0;
        }
        if (ns >= 0) {
          if (ng >= 0) mat.add(ns, ng, -dId_dVg);
          if (nd >= 0) mat.add(ns, nd, -dId_dVd);
          mat.add(ns, ns, -dId_dVs);
          rhs[ns] -= dId_dVg * vg + dId_dVd * vd + dId_dVs * vs - id0;
        }
        stampDynamicCap(`${el.ref}_cgs`, ng, ns, res.cgs);
        stampDynamicCap(`${el.ref}_cgd`, ng, nd, res.cgd);
        stampDynamicCap(`${el.ref}_cds`, nd, ns, res.cds);
        break;
      }

      case 'J': {
        const nd = getNodeIdx(cc, el.nd);
        const ng = getNodeIdx(cc, el.ng);
        const ns = getNodeIdx(cc, el.ns);
        const mdl = getModel(cc, el.model);
        const sign = el.polarity === 'PJF' ? -1 : 1;
        const vgs = sign * (getV(xCurr, ng) - getV(xCurr, ns));
        const vds = sign * (getV(xCurr, nd) - getV(xCurr, ns));
        const res = evaluateJfet(vgs, vds, mdl, ctx.gmin);
        const id0 = sign * res.id;
        const ig0 = sign * res.ig;

        const vg = getV(xCurr, ng);
        const vd = getV(xCurr, nd);
        const vs = getV(xCurr, ns);

        // Gate-source diode current
        const ieqG = ig0 - res.gg * (vg - vs);
        stampConductor(ng, ns, res.gg);
        stampCurrentSource(ng, ns, ieqG);

        // Drain-source channel current
        if (nd >= 0) {
          if (ng >= 0) mat.add(nd, ng, res.gm);
          mat.add(nd, nd, res.gds);
          if (ns >= 0) mat.add(nd, ns, -(res.gm + res.gds));
          rhs[nd] += res.gm * vg + res.gds * vd - (res.gm + res.gds) * vs - id0;
        }
        if (ns >= 0) {
          if (ng >= 0) mat.add(ns, ng, -res.gm);
          if (nd >= 0) mat.add(ns, nd, -res.gds);
          mat.add(ns, ns, res.gm + res.gds);
          rhs[ns] -= res.gm * vg + res.gds * vd - (res.gm + res.gds) * vs - id0;
        }
        stampDynamicCap(`${el.ref}_cgs`, ng, ns, res.cgs);
        stampDynamicCap(`${el.ref}_cgd`, ng, nd, res.cgd);
        break;
      }

      case 'S': {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const nc1 = getNodeIdx(cc, el.nc1);
        const nc2 = getNodeIdx(cc, el.nc2);
        const mdl = getModel(cc, el.model);
        const vt = mdl?.params.VT ?? 2.5;
        const vh = Math.max(0.02, mdl?.params.VH ?? 0.2);
        const ron = Math.max(1e-3, mdl?.params.RON ?? 0.1);
        const roff = mdl?.params.ROFF ?? 1e7;

        const vctrl = getV(xCurr, nc1) - getV(xCurr, nc2);
        const vsw = getV(xCurr, n1) - getV(xCurr, n2);
        const u = (vctrl - vt) / vh;
        const th = Math.tanh(u);
        const alpha = 0.5 * (1 + th);
        const gOff = 1 / roff;
        const gOn = 1 / ron;
        const gSw = gOff + alpha * (gOn - gOff);
        const dgDvctrl = (gOn - gOff) * (0.5 / vh) * (1 - th * th);
        const gmCtrl = vsw * dgDvctrl;

        stampConductor(n1, n2, gSw);
        if (Math.abs(gmCtrl) > 1e-12) {
          if (n1 >= 0 && nc1 >= 0) mat.add(n1, nc1, gmCtrl);
          if (n1 >= 0 && nc2 >= 0) mat.add(n1, nc2, -gmCtrl);
          if (n2 >= 0 && nc1 >= 0) mat.add(n2, nc1, -gmCtrl);
          if (n2 >= 0 && nc2 >= 0) mat.add(n2, nc2, gmCtrl);
          const ieqCtrl = -gmCtrl * vctrl;
          stampCurrentSource(n1, n2, ieqCtrl);
        }
        break;
      }

      case 'OPAMP': {
        const inp = getNodeIdx(cc, el.inp);
        const inn = getNodeIdx(cc, el.inn);
        const out = getNodeIdx(cc, el.out);
        const mid = cc.opampNodes.get(el.ref)!;
        const mdl = getModel(cc, el.model);
        const aol = mdl?.params.AOL ?? 1e5;
        const gbw = mdl?.params.GBW ?? 10e6;
        const rin = mdl?.params.RIN ?? 1e9;
        const rout = Math.max(1, mdl?.params.ROUT ?? 50);
        const vhigh = mdl?.params.VHIGH ?? 15;
        const vlow = mdl?.params.VLOW ?? -15;

        // Input resistance
        stampConductor(inp, inn, 1 / rin);

        // Dominant-pole RC stage at internal node `mid`: Rp = 1k, Cp = Aol / (2*pi*GBW*Rp)
        const rp = 1000;
        const cp = aol / (2 * Math.PI * gbw * rp);
        stampConductor(mid, -1, 1 / rp);
        // VCCS: G = aol / rp driving `mid` (current enters mid, so -G into matrix row `mid`)
        const gmStage = aol / rp;
        if (inp >= 0) mat.add(mid, inp, -gmStage);
        if (inn >= 0) mat.add(mid, inn, gmStage);
        stampDynamicCap(`${el.ref}_pole`, mid, -1, cp);

        // Smooth rail-clamped output driver: Vsat(Vmid) through Rout to out
        const vmid = getV(xCurr, mid);
        const vCenter = 0.5 * (vhigh + vlow);
        const vHalf = Math.max(0.1, 0.5 * (vhigh - vlow));
        const u = (vmid - vCenter) / vHalf;
        const th = Math.tanh(u);
        const dVsat_dVmid = 1 - th * th; // sech^2(u)
        const vsat = vCenter + vHalf * th;

        // Norton equivalent: Iout_from_out_to_gnd = (Vout - vsat(Vmid)) / Rout
        const gOut = 1 / rout;
        if (out >= 0) {
          mat.add(out, out, gOut);
          mat.add(out, mid, -gOut * dVsat_dVmid);
          const ieqOut = (vsat - dVsat_dVmid * vmid) * gOut;
          rhs[out] += ieqOut;
        }
        break;
      }
    }
  }
  return { pnjLimited };
}

function solveNewtonRaphson(
  cc: CompiledCircuit,
  xInit: Float64Array,
  ctx: StampContext,
  opts: Required<SolverOptions>
): { ok: boolean; x: Float64Array; iterations: number; maxResidual: number } {
  const n = cc.totalVars;
  if (n === 0) return { ok: true, x: new Float64Array(0), iterations: 0, maxResidual: 0 };

  const mat = new RealMatrix(n);
  const rhs = new Float64Array(n);
  let x = new Float64Array(xInit);
  let xPrev = new Float64Array(xInit);
  let lastResidual = 0;
  const nrCtx: StampContext = { ...ctx, nrDeviceVoltages: new Map<string, number>() };

  for (let iter = 1; iter <= opts.maxIterations; iter++) {
    const { pnjLimited } = stampLinearAndNonlinear(cc, mat, rhs, x, xPrev, nrCtx, iter > 1);
    const sol = mat.solve(rhs);
    if (!sol.ok) {
      return { ok: false, x, iterations: iter, maxResidual: Infinity };
    }

    // Check convergence & apply gentle damping on large nonlinear jumps after iter 3
    let maxDiff = 0;
    let maxNodeStep = 0;
    let maxDeltaAbs = 0;
    for (let i = 0; i < n; i++) {
      const tol = opts.reltol * Math.max(Math.abs(sol.x[i]), Math.abs(x[i])) + (i < cc.numNodes ? opts.vntol : opts.abstol);
      const diff = Math.abs(sol.x[i] - x[i]);
      if (diff > tol) {
        maxDiff = Math.max(maxDiff, diff / tol);
      }
      if (diff > maxDeltaAbs) maxDeltaAbs = diff;
      if (i < cc.numNodes) {
        maxNodeStep = Math.max(maxNodeStep, diff);
      }
    }
    lastResidual = maxDeltaAbs;

    xPrev.set(x);
    if (iter > 3 && maxNodeStep > 2.5) {
      const alpha = 2.5 / maxNodeStep;
      for (let i = 0; i < n; i++) {
        x[i] = x[i] + alpha * (sol.x[i] - x[i]);
      }
    } else {
      x.set(sol.x);
    }

    if (maxDiff <= 1.0 && iter >= 2 && !pnjLimited) {
      return { ok: true, x, iterations: iter, maxResidual: lastResidual };
    }
  }

  return { ok: false, x, iterations: opts.maxIterations, maxResidual: lastResidual };
}

function solveOperatingPointWithFallback(
  cc: CompiledCircuit,
  xGuess: Float64Array,
  ctxBase: Omit<StampContext, 'gmin' | 'sourceScale'>,
  opts: Required<SolverOptions>,
  logs: string[]
): { ok: boolean; x: Float64Array; iterations: number; maxResidual: number } {
  let totalIters = 0;

  // Attempt 1: Direct Newton-Raphson
  const direct = solveNewtonRaphson(
    cc,
    xGuess,
    { ...ctxBase, gmin: opts.gmin, sourceScale: 1 },
    opts
  );
  totalIters += direct.iterations;
  if (direct.ok) {
    return { ok: true, x: direct.x, iterations: totalIters, maxResidual: direct.maxResidual };
  }

  // Attempt 2: Gmin stepping
  logs.push('Direct NR did not converge; engaging Gmin stepping...');
  let xCurr = new Float64Array(xGuess);
  const gminSchedule = [1e-3, 1e-4, 1e-5, 1e-6, 1e-8, 1e-10, opts.gmin];
  let gminOk = true;
  let lastRes = direct.maxResidual;
  for (const g of gminSchedule) {
    const res = solveNewtonRaphson(cc, xCurr, { ...ctxBase, gmin: g, sourceScale: 1 }, opts);
    totalIters += res.iterations;
    lastRes = res.maxResidual;
    if (!res.ok) {
      gminOk = false;
      break;
    }
    xCurr.set(res.x);
  }
  if (gminOk) {
    return { ok: true, x: xCurr, iterations: totalIters, maxResidual: lastRes };
  }

  // Attempt 3: Source stepping
  logs.push('Engaging source stepping fallback...');
  xCurr.fill(0);
  for (let s = 0.1; s <= 1.0001; s += 0.1) {
    const scale = Math.min(1, s);
    const res = solveNewtonRaphson(
      cc,
      xCurr,
      { ...ctxBase, gmin: opts.gmin * 10, sourceScale: scale },
      opts
    );
    totalIters += res.iterations;
    lastRes = res.maxResidual;
    if (!res.ok) {
      return { ok: false, x: res.x, iterations: totalIters, maxResidual: lastRes };
    }
    xCurr.set(res.x);
  }
  const finalPolish = solveNewtonRaphson(
    cc,
    xCurr,
    { ...ctxBase, gmin: opts.gmin, sourceScale: 1 },
    opts
  );
  totalIters += finalPolish.iterations;
  return { ok: finalPolish.ok, x: finalPolish.x, iterations: totalIters, maxResidual: finalPolish.maxResidual };
}

function computeElementCurrent(
  cc: CompiledCircuit,
  el: SpiceElement,
  x: Float64Array,
  ctx: StampContext
): number {
  if (el.kind === 'V' || el.kind === 'L' || el.kind === 'E' || el.kind === 'H' || el.kind === 'B') {
    const br = cc.branchIndexMap.get(el.ref);
    return br !== undefined ? x[br] : 0;
  }
  const n1 = getNodeIdx(cc, (el as { n1: string }).n1);
  const n2 = getNodeIdx(cc, (el as { n2: string }).n2);
  if (el.kind === 'R') {
    return (getV(x, n1) - getV(x, n2)) / Math.max(1e-6, el.value);
  }
  if (el.kind === 'C') {
    if (!ctx.isTransient || ctx.dt <= 0) return 0;
    const st = ctx.capStates.get(el.ref);
    if (!st) return 0;
    // updateDynamicStates has already stored the converged branch current i(t) into st.iPrev
    return st.iPrev;
  }
  if (el.kind === 'D') {
    const vd = getV(x, n1) - getV(x, n2);
    return evaluateDiode(vd, getModel(cc, el.model), ctx.tempC, ctx.gmin).id;
  }
  if (el.kind === 'I') {
    return el.ref in ctx.dcOverrides
      ? ctx.dcOverrides[el.ref]
      : ctx.isTransient
      ? evaluateSourceAtTime(el.spec, ctx.time)
      : el.spec.dcValue;
  }
  if (el.kind === 'Q') {
    const nc = getNodeIdx(cc, el.nc);
    const nb = getNodeIdx(cc, el.nb);
    const ne = getNodeIdx(cc, el.ne);
    const sign = el.polarity === 'PNP' ? -1 : 1;
    const res = evaluateBjt(
      sign * (getV(x, nb) - getV(x, ne)),
      sign * (getV(x, nb) - getV(x, nc)),
      getModel(cc, el.model),
      ctx.tempC,
      ctx.gmin
    );
    return sign * res.ic;
  }
  if (el.kind === 'M') {
    const nd = getNodeIdx(cc, el.nd);
    const ng = getNodeIdx(cc, el.ng);
    const ns = getNodeIdx(cc, el.ns);
    const sign = el.polarity === 'PMOS' ? -1 : 1;
    const res = evaluateMosfet(
      sign * (getV(x, ng) - getV(x, ns)),
      sign * (getV(x, nd) - getV(x, ns)),
      getModel(cc, el.model),
      el.w,
      el.l,
      ctx.gmin
    );
    return sign * res.id;
  }
  if (el.kind === 'S') {
    const nc1 = getNodeIdx(cc, el.nc1);
    const nc2 = getNodeIdx(cc, el.nc2);
    const mdl = getModel(cc, el.model);
    const vt = mdl?.params.VT ?? 2.5;
    const vh = Math.max(0.02, mdl?.params.VH ?? 0.2);
    const ron = Math.max(1e-3, mdl?.params.RON ?? 0.1);
    const roff = mdl?.params.ROFF ?? 1e7;
    const alpha = 0.5 * (1 + Math.tanh((getV(x, nc1) - getV(x, nc2) - vt) / vh));
    const gSw = 1 / roff + alpha * (1 / ron - 1 / roff);
    return gSw * (getV(x, n1) - getV(x, n2));
  }
  return 0;
}

function updateDynamicStates(
  cc: CompiledCircuit,
  x: Float64Array,
  ctx: StampContext
): void {
  const updateCapMap = (key: string, n1: number, n2: number, cVal: number, map: Map<string, CapState>) => {
    const vNow = getV(x, n1) - getV(x, n2);
    const prev = map.get(key);
    if (!prev || ctx.dt <= 0) {
      map.set(key, { vPrev: vNow, iPrev: 0, geqPrev: 0, ieqPrev: 0 });
      return;
    }
    const iNow =
      ctx.method === 'trapezoidal'
        ? ((2 * cVal) / ctx.dt) * (vNow - prev.vPrev) - prev.iPrev
        : (cVal / ctx.dt) * (vNow - prev.vPrev);
    map.set(key, { vPrev: vNow, iPrev: iNow, geqPrev: 0, ieqPrev: 0 });
  };

  for (const el of cc.elements) {
    if (el.kind === 'C') {
      updateCapMap(el.ref, getNodeIdx(cc, el.n1), getNodeIdx(cc, el.n2), el.value, ctx.capStates);
    } else if (el.kind === 'L') {
      const br = cc.branchIndexMap.get(el.ref)!;
      const n1 = getNodeIdx(cc, el.n1);
      const n2 = getNodeIdx(cc, el.n2);
      ctx.indStates.set(el.ref, {
        iPrev: x[br],
        vPrev: getV(x, n1) - getV(x, n2),
      });
    } else if (el.kind === 'D') {
      const n1 = getNodeIdx(cc, el.n1);
      const n2 = getNodeIdx(cc, el.n2);
      const res = evaluateDiode(getV(x, n1) - getV(x, n2), getModel(cc, el.model), ctx.tempC, ctx.gmin);
      updateCapMap(`${el.ref}_cj`, n1, n2, res.cap, ctx.nonlinearCapStates);
    } else if (el.kind === 'Q') {
      const nc = getNodeIdx(cc, el.nc);
      const nb = getNodeIdx(cc, el.nb);
      const ne = getNodeIdx(cc, el.ne);
      const sign = el.polarity === 'PNP' ? -1 : 1;
      const res = evaluateBjt(
        sign * (getV(x, nb) - getV(x, ne)),
        sign * (getV(x, nb) - getV(x, nc)),
        getModel(cc, el.model),
        ctx.tempC,
        ctx.gmin
      );
      updateCapMap(`${el.ref}_cbe`, nb, ne, res.cbe, ctx.nonlinearCapStates);
      updateCapMap(`${el.ref}_cbc`, nb, nc, res.cbc, ctx.nonlinearCapStates);
    } else if (el.kind === 'M') {
      const nd = getNodeIdx(cc, el.nd);
      const ng = getNodeIdx(cc, el.ng);
      const ns = getNodeIdx(cc, el.ns);
      const sign = el.polarity === 'PMOS' ? -1 : 1;
      const res = evaluateMosfet(
        sign * (getV(x, ng) - getV(x, ns)),
        sign * (getV(x, nd) - getV(x, ns)),
        getModel(cc, el.model),
        el.w,
        el.l,
        ctx.gmin
      );
      updateCapMap(`${el.ref}_cgs`, ng, ns, res.cgs, ctx.nonlinearCapStates);
      updateCapMap(`${el.ref}_cgd`, ng, nd, res.cgd, ctx.nonlinearCapStates);
      updateCapMap(`${el.ref}_cds`, nd, ns, res.cds, ctx.nonlinearCapStates);
    } else if (el.kind === 'OPAMP') {
      const mid = cc.opampNodes.get(el.ref)!;
      const mdl = getModel(cc, el.model);
      const aol = mdl?.params.AOL ?? 1e5;
      const gbw = mdl?.params.GBW ?? 10e6;
      const cp = aol / (2 * Math.PI * gbw * 1000);
      updateCapMap(`${el.ref}_pole`, mid, -1, cp, ctx.nonlinearCapStates);
    }
  }
}

function runAcSmallSignal(
  cc: CompiledCircuit,
  xOp: Float64Array,
  freqs: number[],
  tempC: number,
  gmin: number
): {
  acNodeVoltages: Record<string, ComplexNumber[]>;
  acBranchCurrents: Record<string, ComplexNumber[]>;
} {
  const n = cc.totalVars;
  const mat = new ComplexMatrix(n);
  const bRe = new Float64Array(n);
  const bIm = new Float64Array(n);

  const acNodeVoltages: Record<string, ComplexNumber[]> = {};
  const acBranchCurrents: Record<string, ComplexNumber[]> = {};

  for (const name of cc.nodeNames) {
    if (!name.startsWith('__opamp_mid_')) {
      acNodeVoltages[name] = [];
    }
  }
  for (const el of cc.elements) {
    if (el.kind === 'R' || el.kind === 'C' || el.kind === 'L' || el.kind === 'V' || el.kind === 'D') {
      acBranchCurrents[el.ref] = [];
    }
  }

  // Linearized operating-point conductances & capacitances
  for (const freq of freqs) {
    const omega = 2 * Math.PI * freq;
    mat.clear();
    bRe.fill(0);
    bIm.fill(0);

    for (let i = 0; i < cc.numNodes; i++) {
      mat.add(i, i, gmin, 0);
    }

    const addY = (n1: number, n2: number, g: number, b: number) => {
      if (n1 >= 0) mat.add(n1, n1, g, b);
      if (n2 >= 0) mat.add(n2, n2, g, b);
      if (n1 >= 0 && n2 >= 0) {
        mat.add(n1, n2, -g, -b);
        mat.add(n2, n1, -g, -b);
      }
    };

    for (const el of cc.elements) {
      switch (el.kind) {
        case 'R':
          addY(getNodeIdx(cc, el.n1), getNodeIdx(cc, el.n2), 1 / Math.max(1e-6, el.value), 0);
          break;
        case 'C':
          addY(getNodeIdx(cc, el.n1), getNodeIdx(cc, el.n2), 0, omega * el.value);
          break;
        case 'L': {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const br = cc.branchIndexMap.get(el.ref)!;
          if (n1 >= 0) {
            mat.add(n1, br, 1, 0);
            mat.add(br, n1, 1, 0);
          }
          if (n2 >= 0) {
            mat.add(n2, br, -1, 0);
            mat.add(br, n2, -1, 0);
          }
          mat.add(br, br, -1e-6, -omega * el.value);
          break;
        }
        case 'V': {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const br = cc.branchIndexMap.get(el.ref)!;
          if (n1 >= 0) {
            mat.add(n1, br, 1, 0);
            mat.add(br, n1, 1, 0);
          }
          if (n2 >= 0) {
            mat.add(n2, br, -1, 0);
            mat.add(br, n2, -1, 0);
          }
          if (el.spec.acMag > 0) {
            const ph = (el.spec.acPhaseDeg * Math.PI) / 180;
            bRe[br] += el.spec.acMag * Math.cos(ph);
            bIm[br] += el.spec.acMag * Math.sin(ph);
          }
          break;
        }
        case 'I': {
          if (el.spec.acMag > 0) {
            const n1 = getNodeIdx(cc, el.n1);
            const n2 = getNodeIdx(cc, el.n2);
            const ph = (el.spec.acPhaseDeg * Math.PI) / 180;
            const ir = el.spec.acMag * Math.cos(ph);
            const ii = el.spec.acMag * Math.sin(ph);
            if (n1 >= 0) {
              bRe[n1] -= ir;
              bIm[n1] -= ii;
            }
            if (n2 >= 0) {
              bRe[n2] += ir;
              bIm[n2] += ii;
            }
          }
          break;
        }
        case 'E': {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const nc1 = getNodeIdx(cc, el.nc1);
          const nc2 = getNodeIdx(cc, el.nc2);
          const br = cc.branchIndexMap.get(el.ref)!;
          if (n1 >= 0) {
            mat.add(n1, br, 1, 0);
            mat.add(br, n1, 1, 0);
          }
          if (n2 >= 0) {
            mat.add(n2, br, -1, 0);
            mat.add(br, n2, -1, 0);
          }
          if (nc1 >= 0) mat.add(br, nc1, -el.gain, 0);
          if (nc2 >= 0) mat.add(br, nc2, el.gain, 0);
          break;
        }
        case 'G': {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const nc1 = getNodeIdx(cc, el.nc1);
          const nc2 = getNodeIdx(cc, el.nc2);
          if (n1 >= 0 && nc1 >= 0) mat.add(n1, nc1, el.gm, 0);
          if (n1 >= 0 && nc2 >= 0) mat.add(n1, nc2, -el.gm, 0);
          if (n2 >= 0 && nc1 >= 0) mat.add(n2, nc1, -el.gm, 0);
          if (n2 >= 0 && nc2 >= 0) mat.add(n2, nc2, el.gm, 0);
          break;
        }
        case 'D': {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const res = evaluateDiode(getV(xOp, n1) - getV(xOp, n2), getModel(cc, el.model), tempC, gmin);
          addY(n1, n2, res.gd, omega * res.cap);
          break;
        }
        case 'Q': {
          const nc = getNodeIdx(cc, el.nc);
          const nb = getNodeIdx(cc, el.nb);
          const ne = getNodeIdx(cc, el.ne);
          const sign = el.polarity === 'PNP' ? -1 : 1;
          const res = evaluateBjt(
            sign * (getV(xOp, nb) - getV(xOp, ne)),
            sign * (getV(xOp, nb) - getV(xOp, nc)),
            getModel(cc, el.model),
            tempC,
            gmin
          );
          if (nc >= 0) {
            if (nb >= 0) mat.add(nc, nb, res.gm + res.go, 0);
            mat.add(nc, nc, -res.go, 0);
            if (ne >= 0) mat.add(nc, ne, -res.gm, 0);
          }
          if (nb >= 0) {
            mat.add(nb, nb, res.gpi + res.gmu, 0);
            if (nc >= 0) mat.add(nb, nc, -res.gmu, 0);
            if (ne >= 0) mat.add(nb, ne, -res.gpi, 0);
          }
          if (ne >= 0) {
            if (nb >= 0) mat.add(ne, nb, -(res.gm + res.go + res.gpi + res.gmu), 0);
            if (nc >= 0) mat.add(ne, nc, res.go + res.gmu, 0);
            mat.add(ne, ne, res.gm + res.gpi, 0);
          }
          addY(nb, ne, 0, omega * res.cbe);
          addY(nb, nc, 0, omega * res.cbc);
          break;
        }
        case 'M': {
          const nd = getNodeIdx(cc, el.nd);
          const ng = getNodeIdx(cc, el.ng);
          const ns = getNodeIdx(cc, el.ns);
          const sign = el.polarity === 'PMOS' ? -1 : 1;
          const res = evaluateMosfet(
            sign * (getV(xOp, ng) - getV(xOp, ns)),
            sign * (getV(xOp, nd) - getV(xOp, ns)),
            getModel(cc, el.model),
            el.w,
            el.l,
            gmin
          );
          if (nd >= 0) {
            if (ng >= 0) mat.add(nd, ng, res.gm, 0);
            mat.add(nd, nd, res.gds, 0);
            if (ns >= 0) mat.add(nd, ns, -(res.gm + res.gds), 0);
          }
          if (ns >= 0) {
            if (ng >= 0) mat.add(ns, ng, -res.gm, 0);
            if (nd >= 0) mat.add(ns, nd, -res.gds, 0);
            mat.add(ns, ns, res.gm + res.gds, 0);
          }
          addY(ng, ns, 0, omega * res.cgs);
          addY(ng, nd, 0, omega * res.cgd);
          addY(nd, ns, 0, omega * res.cds);
          break;
        }
        case 'J': {
          const nd = getNodeIdx(cc, el.nd);
          const ng = getNodeIdx(cc, el.ng);
          const ns = getNodeIdx(cc, el.ns);
          const sign = el.polarity === 'PJF' ? -1 : 1;
          const res = evaluateJfet(
            sign * (getV(xOp, ng) - getV(xOp, ns)),
            sign * (getV(xOp, nd) - getV(xOp, ns)),
            getModel(cc, el.model),
            gmin
          );
          addY(ng, ns, res.gg, omega * res.cgs);
          addY(ng, nd, 0, omega * res.cgd);
          if (nd >= 0) {
            if (ng >= 0) mat.add(nd, ng, res.gm, 0);
            mat.add(nd, nd, res.gds, 0);
            if (ns >= 0) mat.add(nd, ns, -(res.gm + res.gds), 0);
          }
          if (ns >= 0) {
            if (ng >= 0) mat.add(ns, ng, -res.gm, 0);
            if (nd >= 0) mat.add(ns, nd, -res.gds, 0);
            mat.add(ns, ns, res.gm + res.gds, 0);
          }
          break;
        }
        case 'OPAMP': {
          const inp = getNodeIdx(cc, el.inp);
          const inn = getNodeIdx(cc, el.inn);
          const out = getNodeIdx(cc, el.out);
          const mid = cc.opampNodes.get(el.ref)!;
          const mdl = getModel(cc, el.model);
          const aol = mdl?.params.AOL ?? 1e5;
          const gbw = mdl?.params.GBW ?? 10e6;
          const rin = mdl?.params.RIN ?? 1e9;
          const rout = Math.max(1, mdl?.params.ROUT ?? 50);
          const vhigh = mdl?.params.VHIGH ?? 15;
          const vlow = mdl?.params.VLOW ?? -15;

          addY(inp, inn, 1 / rin, 0);
          const rp = 1000;
          const cp = aol / (2 * Math.PI * gbw * rp);
          addY(mid, -1, 1 / rp, omega * cp);
          const gmStage = aol / rp;
          if (inp >= 0) mat.add(mid, inp, -gmStage, 0);
          if (inn >= 0) mat.add(mid, inn, gmStage, 0);

          const vmid = getV(xOp, mid);
          const vCenter = 0.5 * (vhigh + vlow);
          const vHalf = Math.max(0.1, 0.5 * (vhigh - vlow));
          const th = Math.tanh((vmid - vCenter) / vHalf);
          const dVsat = 1 - th * th;
          if (out >= 0) {
            mat.add(out, out, 1 / rout, 0);
            mat.add(out, mid, -(1 / rout) * dVsat, 0);
          }
          break;
        }
        case 'XFMR': {
          const p1 = getNodeIdx(cc, el.p1);
          const p2 = getNodeIdx(cc, el.p2);
          const s1 = getNodeIdx(cc, el.s1);
          const s2 = getNodeIdx(cc, el.s2);
          const br = cc.branchIndexMap.get(el.ref)!;
          const k = el.ratio;
          if (s1 >= 0) {
            mat.add(s1, br, 1, 0);
            mat.add(br, s1, 1, 0);
          }
          if (s2 >= 0) {
            mat.add(s2, br, -1, 0);
            mat.add(br, s2, -1, 0);
          }
          if (p1 >= 0) {
            mat.add(p1, br, -k, 0);
            mat.add(br, p1, -k, 0);
          }
          if (p2 >= 0) {
            mat.add(p2, br, k, 0);
            mat.add(br, p2, k, 0);
          }
          addY(p1, p2, 1e-6, 0);
          mat.add(br, br, -1e-4, 0);
          break;
        }
      }
    }

    const sol = mat.solve(bRe, bIm);
    if (!sol.ok) {
      for (const name of Object.keys(acNodeVoltages)) {
        acNodeVoltages[name].push({ re: 0, im: 0 });
      }
      for (const ref of Object.keys(acBranchCurrents)) {
        acBranchCurrents[ref].push({ re: 0, im: 0 });
      }
      continue;
    }

    for (const name of Object.keys(acNodeVoltages)) {
      const idx = cc.nodeIndexMap.get(name)!;
      acNodeVoltages[name].push(sol.x[idx]);
    }

    for (const el of cc.elements) {
      if (!(el.ref in acBranchCurrents)) continue;
      if (el.kind === 'V' || el.kind === 'L') {
        const br = cc.branchIndexMap.get(el.ref)!;
        acBranchCurrents[el.ref].push(sol.x[br]);
      } else if (el.kind === 'R') {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const v1 = n1 >= 0 ? sol.x[n1] : { re: 0, im: 0 };
        const v2 = n2 >= 0 ? sol.x[n2] : { re: 0, im: 0 };
        const g = 1 / Math.max(1e-6, el.value);
        acBranchCurrents[el.ref].push({ re: (v1.re - v2.re) * g, im: (v1.im - v2.im) * g });
      } else if (el.kind === 'C') {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const v1 = n1 >= 0 ? sol.x[n1] : { re: 0, im: 0 };
        const v2 = n2 >= 0 ? sol.x[n2] : { re: 0, im: 0 };
        const dvRe = v1.re - v2.re;
        const dvIm = v1.im - v2.im;
        // I = j*w*C * dV = -w*C*dVim + j*w*C*dVre
        acBranchCurrents[el.ref].push({ re: -omega * el.value * dvIm, im: omega * el.value * dvRe });
      } else if (el.kind === 'D') {
        const n1 = getNodeIdx(cc, el.n1);
        const n2 = getNodeIdx(cc, el.n2);
        const v1 = n1 >= 0 ? sol.x[n1] : { re: 0, im: 0 };
        const v2 = n2 >= 0 ? sol.x[n2] : { re: 0, im: 0 };
        const res = evaluateDiode(getV(xOp, n1) - getV(xOp, n2), getModel(cc, el.model), tempC, gmin);
        const dvRe = v1.re - v2.re;
        const dvIm = v1.im - v2.im;
        acBranchCurrents[el.ref].push({
          re: res.gd * dvRe - omega * res.cap * dvIm,
          im: res.gd * dvIm + omega * res.cap * dvRe,
        });
      }
    }
  }

  return { acNodeVoltages, acBranchCurrents };
}

export function runSpiceSimulation(
  rawNetlist: string,
  simConfig: SimulationConfig,
  extraModels: Record<string, SpiceModelCard> = {},
  options: SolverOptions = {}
): SimulationResult {
  const tStartWall = performance.now();
  const opts: Required<SolverOptions> = {
    reltol: options.reltol ?? 1e-3,
    abstol: options.abstol ?? 1e-12,
    vntol: options.vntol ?? 1e-6,
    gmin: options.gmin ?? 1e-12,
    maxIterations: options.maxIterations ?? 80,
    integrationMethod: options.integrationMethod ?? 'trapezoidal',
  };

  const logs: string[] = [];
  const diagnostics: DiagnosticMessage[] = [];

  const baseParsed = parseSpiceNetlist(rawNetlist, extraModels);
  diagnostics.push(...baseParsed.diagnostics);

  // Determine analysis from config or directives
  let analysis: AnalysisType = simConfig.analysis;
  const tempDir = baseParsed.directives.find((d) => d.type === 'temp');
  const baseTempC = tempDir ? parseEngineeringValue(tempDir.args[0], simConfig.tempCelsius) : simConfig.tempCelsius;

  // Build .step sweep values if enabled
  const stepValues: Array<{ label: string; value?: number; paramName?: string; isTemp?: boolean }> = [];
  if (simConfig.stepEnabled && simConfig.stepTarget) {
    const sStart = parseEngineeringValue(simConfig.stepStart, 1);
    const sStop = parseEngineeringValue(simConfig.stepStop, 10);
    const sInc = Math.max(1e-12, Math.abs(parseEngineeringValue(simConfig.stepIncrement, 1)));
    const isTemp = simConfig.stepTarget.trim().toLowerCase() === 'temp';
    const paramName = simConfig.stepTarget.replace(/^param\s+/i, '').trim();
    const dir = sStop >= sStart ? 1 : -1;
    let count = 0;
    for (let v = sStart; dir > 0 ? v <= sStop + 1e-9 * sInc : v >= sStop - 1e-9 * sInc; v += dir * sInc) {
      stepValues.push({
        label: isTemp ? `T=${+v.toPrecision(4)}°C` : `${paramName}=${+v.toPrecision(4)}`,
        value: v,
        paramName: isTemp ? undefined : paramName,
        isTemp,
      });
      count++;
      if (count >= 25) break;
    }
  }
  if (stepValues.length === 0) {
    stepValues.push({ label: 'Nominal' });
  }

  const steps: SimulationStepData[] = [];
  let totalIterations = 0;
  let totalTimepoints = 0;
  let maxResidualOverall = 0;
  let lastNodeCount = 0;
  let lastElemCount = 0;

  for (let sIdx = 0; sIdx < stepValues.length; sIdx++) {
    const stepSpec = stepValues[sIdx];
    const paramOverrides: Record<string, number> = {};
    if (stepSpec.paramName && stepSpec.value !== undefined) {
      paramOverrides[stepSpec.paramName] = stepSpec.value;
    }
    const tempC = stepSpec.isTemp && stepSpec.value !== undefined ? stepSpec.value : baseTempC;

    const parsed = parseSpiceNetlist(rawNetlist, extraModels, paramOverrides);
    const cc = compileCircuit(parsed);
    lastNodeCount = cc.numNodes;
    lastElemCount = cc.elements.length;

    if (cc.totalVars === 0) {
      diagnostics.push({
        id: 'solver_empty',
        severity: 'error',
        source: 'solver',
        message: 'Circuit contains no simulatable nodes or elements.',
      });
      break;
    }

    const xGuess = new Float64Array(cc.totalVars);
    for (const [nodeName, icVal] of Object.entries(cc.icNodes)) {
      const idx = cc.nodeIndexMap.get(nodeName);
      if (idx !== undefined) xGuess[idx] = icVal;
    }

    const capStates = new Map<string, CapState>();
    const indStates = new Map<string, IndState>();
    const nonlinearCapStates = new Map<string, CapState>();

    // Helper to record OP voltages & currents
    const extractOpSummary = (xOp: Float64Array) => {
      const opVoltages: Record<string, number> = {};
      const opCurrents: Record<string, number> = {};
      for (const name of cc.nodeNames) {
        if (!name.startsWith('__opamp_mid_')) {
          opVoltages[name] = xOp[cc.nodeIndexMap.get(name)!];
        }
      }
      const opCtx: StampContext = {
        time: 0,
        dt: 0,
        isTransient: false,
        isDcOp: true,
        method: opts.integrationMethod,
        gmin: opts.gmin,
        tempC,
        sourceScale: 1,
        dcOverrides: {},
        capStates,
        indStates,
        nonlinearCapStates,
      };
      for (const el of cc.elements) {
        opCurrents[el.ref] = computeElementCurrent(cc, el, xOp, opCtx);
      }
      return { opVoltages, opCurrents };
    };

    // --- 1. DC Operating Point ---
    const opSol = solveOperatingPointWithFallback(
      cc,
      xGuess,
      {
        time: 0,
        dt: 0,
        isTransient: false,
        isDcOp: true,
        method: opts.integrationMethod,
        tempC,
        dcOverrides: {},
        capStates,
        indStates,
        nonlinearCapStates,
      },
      opts,
      logs
    );
    totalIterations += opSol.iterations;
    maxResidualOverall = Math.max(maxResidualOverall, opSol.maxResidual);

    if (!opSol.ok) {
      diagnostics.push({
        id: `solver_op_fail_${sIdx}`,
        severity: 'error',
        source: 'solver',
        message: `DC Operating Point failed to converge (${stepSpec.label}). Check for floating nodes or voltage loops.`,
      });
      logs.push(`ERROR: DC Operating point failed (${stepSpec.label}) after ${opSol.iterations} iterations.`);
      continue;
    }

    logs.push(
      `[${stepSpec.label}] DC Operating Point converged in ${opSol.iterations} NR iterations (${cc.numNodes} nodes, ${cc.elements.length} elements).`
    );

    const { opVoltages, opCurrents } = extractOpSummary(opSol.x);

    const nodeVoltages: Record<string, number[]> = {};
    const branchCurrents: Record<string, number[]> = {};
    for (const n of cc.nodeNames) {
      if (!n.startsWith('__opamp_mid_')) nodeVoltages[n] = [];
    }
    for (const el of cc.elements) {
      branchCurrents[el.ref] = [];
    }

    if (analysis === 'op') {
      for (const n of Object.keys(nodeVoltages)) nodeVoltages[n].push(opVoltages[n]);
      for (const r of Object.keys(branchCurrents)) branchCurrents[r].push(opCurrents[r]);
      totalTimepoints += 1;
      steps.push({
        stepIndex: sIdx,
        stepLabel: stepSpec.label,
        stepValue: stepSpec.value,
        xValues: [0],
        nodeVoltages,
        branchCurrents,
        opVoltages,
        opCurrents,
      });
    } else if (analysis === 'dc') {
      const srcName = simConfig.dcSource || 'V1';
      const vStart = parseEngineeringValue(simConfig.dcStart, 0);
      const vStop = parseEngineeringValue(simConfig.dcStop, 5);
      const vStepRaw = Math.abs(parseEngineeringValue(simConfig.dcStep, 0.1));
      const vStep = Math.max(1e-6, vStepRaw);
      const dir = vStop >= vStart ? 1 : -1;

      const xValues: number[] = [];
      let xCurr = new Float64Array(opSol.x);
      let pts = 0;

      for (let v = vStart; dir > 0 ? v <= vStop + 1e-9 * vStep : v >= vStop - 1e-9 * vStep; v += dir * vStep) {
        const dcCtx: StampContext = {
          time: 0,
          dt: 0,
          isTransient: false,
          isDcOp: true,
          method: opts.integrationMethod,
          gmin: opts.gmin,
          tempC,
          sourceScale: 1,
          dcOverrides: { [srcName]: v },
          capStates,
          indStates,
          nonlinearCapStates,
        };
        const sol = solveNewtonRaphson(cc, xCurr, dcCtx, opts);
        totalIterations += sol.iterations;
        if (sol.ok) {
          xCurr.set(sol.x);
        } else {
          const fb = solveOperatingPointWithFallback(cc, xCurr, dcCtx, opts, logs);
          totalIterations += fb.iterations;
          if (!fb.ok) {
            logs.push(`WARNING: DC sweep did not converge at ${srcName}=${v}`);
            break;
          }
          xCurr.set(fb.x);
        }
        xValues.push(v);
        for (const n of Object.keys(nodeVoltages)) {
          nodeVoltages[n].push(xCurr[cc.nodeIndexMap.get(n)!]);
        }
        for (const el of cc.elements) {
          branchCurrents[el.ref].push(computeElementCurrent(cc, el, xCurr, dcCtx));
        }
        pts++;
        if (pts >= 2500) break;
      }
      totalTimepoints += xValues.length;
      logs.push(`[${stepSpec.label}] DC Sweep (${srcName}) completed: ${xValues.length} points.`);
      steps.push({
        stepIndex: sIdx,
        stepLabel: stepSpec.label,
        stepValue: stepSpec.value,
        xValues,
        nodeVoltages,
        branchCurrents,
        opVoltages,
        opCurrents,
      });
    } else if (analysis === 'ac') {
      const fStart = Math.max(1e-3, parseEngineeringValue(simConfig.acStartFreq, 1));
      const fStop = Math.max(fStart * 1.01, parseEngineeringValue(simConfig.acStopFreq, 1e6));
      const nPts = Math.max(5, Math.min(500, simConfig.acPoints || 50));
      const freqs: number[] = [];

      if (simConfig.acSweep === 'lin') {
        const stepF = (fStop - fStart) / Math.max(1, nPts - 1);
        for (let i = 0; i < nPts; i++) freqs.push(fStart + i * stepF);
      } else if (simConfig.acSweep === 'oct') {
        const octaves = Math.log2(fStop / fStart);
        const total = Math.max(2, Math.round(octaves * nPts));
        for (let i = 0; i <= total; i++) freqs.push(fStart * Math.pow(2, (i / total) * octaves));
      } else {
        const decades = Math.log10(fStop / fStart);
        const total = Math.max(2, Math.round(decades * nPts));
        for (let i = 0; i <= total; i++) freqs.push(fStart * Math.pow(10, (i / total) * decades));
      }

      const acRes = runAcSmallSignal(cc, opSol.x, freqs, tempC, opts.gmin);
      // Populate scalar magnitude (dB or V) as convenience in nodeVoltages
      for (const n of Object.keys(nodeVoltages)) {
        nodeVoltages[n] = acRes.acNodeVoltages[n].map((c) => Math.hypot(c.re, c.im));
      }
      for (const el of cc.elements) {
        const cArr = acRes.acBranchCurrents[el.ref];
        if (cArr) {
          branchCurrents[el.ref] = cArr.map((c) => Math.hypot(c.re, c.im));
        } else {
          branchCurrents[el.ref] = freqs.map(() => 0);
        }
      }
      totalTimepoints += freqs.length;
      logs.push(`[${stepSpec.label}] AC Analysis (${simConfig.acSweep}) completed: ${freqs.length} frequency points.`);
      steps.push({
        stepIndex: sIdx,
        stepLabel: stepSpec.label,
        stepValue: stepSpec.value,
        xValues: freqs,
        nodeVoltages,
        branchCurrents,
        acNodeVoltages: acRes.acNodeVoltages,
        acBranchCurrents: acRes.acBranchCurrents,
        opVoltages,
        opCurrents,
      });
    } else if (analysis === 'tran') {
      const tStop = Math.max(1e-12, parseEngineeringValue(simConfig.tranStop, 10e-3));
      const tStart = Math.max(0, parseEngineeringValue(simConfig.tranStart, 0));
      const tMaxRaw = parseEngineeringValue(simConfig.tranMaxStep, 0);
      const tStepUser = parseEngineeringValue(simConfig.tranStep, 0);
      const maxDt = tMaxRaw > 0 ? tMaxRaw : tStepUser > 0 ? Math.min(tStepUser, tStop / 200) : tStop / 400;
      const minDt = tStop * 1e-9;

      // Initial operating point state
      let xCurr = new Float64Array(cc.totalVars);
      if (simConfig.tranUic) {
        for (const [nodeName, icVal] of Object.entries(cc.icNodes)) {
          const idx = cc.nodeIndexMap.get(nodeName);
          if (idx !== undefined) xCurr[idx] = icVal;
        }
      } else {
        xCurr.set(opSol.x);
      }

      // Seed initial capacitor & inductor states
      for (const el of cc.elements) {
        if (el.kind === 'C') {
          const n1 = getNodeIdx(cc, el.n1);
          const n2 = getNodeIdx(cc, el.n2);
          const v0 = simConfig.tranUic && el.ic !== undefined ? el.ic : getV(xCurr, n1) - getV(xCurr, n2);
          capStates.set(el.ref, { vPrev: v0, iPrev: 0, geqPrev: 0, ieqPrev: 0 });
        } else if (el.kind === 'L') {
          const br = cc.branchIndexMap.get(el.ref)!;
          const i0 = simConfig.tranUic && el.ic !== undefined ? el.ic : xCurr[br];
          indStates.set(el.ref, { iPrev: i0, vPrev: 0 });
        }
      }
      // Initialize nonlinear cap states at t=0
      updateDynamicStates(cc, xCurr, {
        time: 0,
        dt: 0,
        isTransient: false,
        isDcOp: true,
        method: opts.integrationMethod,
        gmin: opts.gmin,
        tempC,
        sourceScale: 1,
        dcOverrides: {},
        capStates,
        indStates,
        nonlinearCapStates,
      });

      // Collect source breakpoints (PULSE/PWL edges)
      const bpSet = new Set<number>();
      for (const el of cc.elements) {
        if (el.kind === 'V' || el.kind === 'I') {
          for (const bp of getSourceBreakpoints(el.spec, tStop)) {
            bpSet.add(bp);
          }
        }
      }
      const breakpoints = Array.from(bpSet).sort((a, b) => a - b);
      let bpIdx = 0;

      const xValues: number[] = [];
      const recordPoint = (t: number, xPt: Float64Array, dtUsed: number) => {
        if (t + 1e-15 < tStart) return;
        xValues.push(t);
        const recCtx: StampContext = {
          time: t,
          dt: dtUsed,
          isTransient: true,
          isDcOp: false,
          method: opts.integrationMethod,
          gmin: opts.gmin,
          tempC,
          sourceScale: 1,
          dcOverrides: {},
          capStates,
          indStates,
          nonlinearCapStates,
        };
        for (const n of Object.keys(nodeVoltages)) {
          nodeVoltages[n].push(xPt[cc.nodeIndexMap.get(n)!]);
        }
        for (const el of cc.elements) {
          branchCurrents[el.ref].push(computeElementCurrent(cc, el, xPt, recCtx));
        }
      };

      recordPoint(0, xCurr, 0);

      let t = 0;
      let dt = tMaxRaw > 0 ? Math.min(maxDt, Math.max(tStop / 600, maxDt * 0.5)) : Math.min(maxDt, tStop / 600);
      let stepCount = 0;
      const maxTotalSteps = 12000;
      let useBackwardEulerNext = true; // Use BE on step 1 & right after breakpoints to suppress trapezoidal ringing

      while (t < tStop - 1e-15 && stepCount < maxTotalSteps) {
        // Advance breakpoint pointer past current t
        while (bpIdx < breakpoints.length && breakpoints[bpIdx] <= t + 1e-15) {
          bpIdx++;
        }
        let targetDt = Math.min(dt, maxDt, tStop - t);
        let hitBreakpoint = false;
        if (bpIdx < breakpoints.length && t + targetDt >= breakpoints[bpIdx] - 1e-15) {
          targetDt = Math.max(minDt, breakpoints[bpIdx] - t);
          hitBreakpoint = true;
        }

        const tNext = t + targetDt;
        const method = useBackwardEulerNext ? 'backward_euler' : opts.integrationMethod;
        const tranCtx: StampContext = {
          time: tNext,
          dt: targetDt,
          isTransient: true,
          isDcOp: false,
          method,
          gmin: opts.gmin,
          tempC,
          sourceScale: 1,
          dcOverrides: {},
          capStates,
          indStates,
          nonlinearCapStates,
        };

        const sol = solveNewtonRaphson(cc, xCurr, tranCtx, opts);
        totalIterations += sol.iterations;
        if (sol.ok) {
          maxResidualOverall = Math.max(maxResidualOverall, sol.maxResidual);
        }

        if (!sol.ok) {
          // Cut timestep in half and retry
          dt = targetDt * 0.5;
          if (dt < minDt) {
            diagnostics.push({
              id: `tran_fail_${sIdx}`,
              severity: 'warning',
              source: 'solver',
              message: `Transient solver timestep reached minimum at t=${t.toExponential(3)}s; stopping early.`,
            });
            break;
          }
          useBackwardEulerNext = true;
          continue;
        }

        // Local Truncation Error (LTE) & delta check across state nodes
        let maxDv = 0;
        for (let i = 0; i < cc.numNodes; i++) {
          maxDv = Math.max(maxDv, Math.abs(sol.x[i] - xCurr[i]));
        }

        // Accept step
        t = tNext;
        xCurr.set(sol.x);
        updateDynamicStates(cc, xCurr, tranCtx);
        recordPoint(t, xCurr, targetDt);
        stepCount++;

        useBackwardEulerNext = hitBreakpoint;
        if (hitBreakpoint) {
          dt = Math.min(maxDt, Math.max(targetDt, tStop / 1000));
        } else if (sol.iterations <= 4 && maxDv < 0.35) {
          dt = Math.min(maxDt, targetDt * 1.4);
        } else if (sol.iterations > 10 || maxDv > 1.5) {
          dt = Math.max(minDt, targetDt * 0.65);
        } else {
          dt = Math.min(maxDt, targetDt * 1.1);
        }
      }

      totalTimepoints += xValues.length;
      logs.push(`[${stepSpec.label}] Transient (.tran) completed: ${xValues.length} timepoints (t_end=${t.toExponential(3)}s).`);
      steps.push({
        stepIndex: sIdx,
        stepLabel: stepSpec.label,
        stepValue: stepSpec.value,
        xValues,
        nodeVoltages,
        branchCurrents,
        opVoltages,
        opCurrents,
      });
    }
  }

  const elapsedMs = Math.round(performance.now() - tStartWall);
  const firstStep = steps[0];
  const availableVoltages = firstStep ? Object.keys(firstStep.nodeVoltages) : [];
  const availableCurrents = firstStep ? Object.keys(firstStep.branchCurrents) : [];

  const xLabel =
    analysis === 'tran' ? 'Time' : analysis === 'ac' ? 'Frequency' : analysis === 'dc' ? simConfig.dcSource || 'Sweep' : 'Operating Point';
  const xUnit = analysis === 'tran' ? 's' : analysis === 'ac' ? 'Hz' : analysis === 'dc' ? 'V' : '';

  return {
    success: steps.length > 0,
    analysis,
    xLabel,
    xUnit,
    steps,
    availableVoltages,
    availableCurrents,
    logs,
    diagnostics,
    elapsedMs,
    stats: {
      nodes: lastNodeCount,
      elements: lastElemCount,
      iterations: totalIterations,
      timepoints: totalTimepoints,
      maxResidual: maxResidualOverall,
    },
  };
}
