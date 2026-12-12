import { SimulationResult } from '../core/types';
import { PcbBoard } from './pcbEngine';
import { runSpiceSimulation } from '../spice/solver';
import { ConnectivityResult, SchematicDocument, SimulationConfig } from '../core/types';
import { generateSpiceNetlist } from '../connectivity/netlistEngine';

export interface ThermalConfig {
  nx: number;
  ny: number;
  ambientTempC: number;
  convectionWPerM2K: number; // h ~ 10 (natural) to 45 (forced air)
  boardKThermalWPerMK: number; // FR-4 + Cu effective ~ 1.5 - 15 W/(m*K)
  boardThicknessMm: number;
  emissivity: number;
}

export interface ComponentThermalSummary {
  ref: string;
  powerMw: number;
  boardTempC: number;
  junctionTempC: number;
  rThetaJaCPerW: number;
  thermalStrainPpm: number;
}

export interface ThermalSimulationResult {
  nx: number;
  ny: number;
  tempGridC: Float64Array;
  maxTempC: number;
  minTempC: number;
  avgTempC: number;
  totalPowerMw: number;
  components: ComponentThermalSummary[];
  iterations: number;
}

export const DEFAULT_THERMAL_CONFIG: ThermalConfig = {
  nx: 45,
  ny: 32,
  ambientTempC: 27,
  convectionWPerM2K: 12,
  boardKThermalWPerMK: 3.5, // Effective FR-4 + 1oz Cu planes
  boardThicknessMm: 1.6,
  emissivity: 0.85,
};

/**
 * Extracts real DC/RMS power dissipation P = V * I for every component from SPICE results.
 */
export function extractComponentPowersW(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simResult: SimulationResult | null
): Record<string, number> {
  const powers: Record<string, number> = {};
  if (!simResult || simResult.steps.length === 0) return powers;

  const step = simResult.steps[0];
  const opV = step.opVoltages;
  const opI = step.opCurrents;

  for (const c of doc.components) {
    if (c.kind === 'GND' || c.kind === 'LABEL' || c.kind === 'V' || c.kind === 'I') continue;

    // Use transient RMS power if .tran available, else .op power
    if (simResult.analysis === 'tran' && step.xValues.length > 2) {
      const iArr = step.branchCurrents[c.ref];
      if (c.kind === 'R' || c.kind === 'D' || c.kind === 'DZ' || c.kind === 'LED') {
        const pinKeys = Object.keys(conn.pinNetMap).filter((k) => k.startsWith(`${c.id}:`));
        if (pinKeys.length >= 2) {
          const n1 = conn.pinNetMap[pinKeys[0]];
          const n2 = conn.pinNetMap[pinKeys[1]];
          const v1Arr = n1 === '0' ? null : step.nodeVoltages[n1];
          const v2Arr = n2 === '0' ? null : step.nodeVoltages[n2];
          if (iArr) {
            let pSum = 0;
            for (let k = 0; k < iArr.length; k++) {
              const v1 = v1Arr ? v1Arr[k] ?? 0 : 0;
              const v2 = v2Arr ? v2Arr[k] ?? 0 : 0;
              pSum += Math.abs((v1 - v2) * iArr[k]);
            }
            powers[c.ref] = pSum / iArr.length;
            continue;
          }
        }
      }
    }

    // Fallback: DC OP power
    const iDc = opI[c.ref] ?? 0;
    const pinKeys = Object.keys(conn.pinNetMap).filter((k) => k.startsWith(`${c.id}:`));
    if (pinKeys.length >= 2) {
      const v1 = conn.pinNetMap[pinKeys[0]] === '0' ? 0 : opV[conn.pinNetMap[pinKeys[0]]] ?? 0;
      const v2 = conn.pinNetMap[pinKeys[1]] === '0' ? 0 : opV[conn.pinNetMap[pinKeys[1]]] ?? 0;
      powers[c.ref] = Math.abs((v1 - v2) * iDc);
    } else {
      powers[c.ref] = 0;
    }
  }
  return powers;
}

/**
 * Solves 2D steady-state heat conduction + linearized convection & radiation PDE:
 *   k * t * (d2T/dx2 + d2T/dy2) - 2 * h_eff * (T - T_amb) + q'' = 0
 */
export function solve2DThermalField(
  board: PcbBoard,
  powersW: Record<string, number>,
  cfg: ThermalConfig
): ThermalSimulationResult {
  const { nx, ny } = cfg;
  const T = new Float64Array(nx * ny).fill(cfg.ambientTempC);
  const Q = new Float64Array(nx * ny); // W/m^2 volumetric heat flux per cell

  const dx = (board.stackup.boardWidthMm * 1e-3) / (nx - 1);
  const dy = (board.stackup.boardHeightMm * 1e-3) / (ny - 1);
  const tBoard = cfg.boardThicknessMm * 1e-3;
  const k = cfg.boardKThermalWPerMK;

  // Map component footprints onto mesh heat flux
  for (const fp of board.footprints) {
    const pW = powersW[fp.ref] ?? 0;
    if (pW <= 0) continue;
    const iMin = Math.max(1, Math.floor(((fp.xMm - fp.widthMm / 2) / board.stackup.boardWidthMm) * (nx - 1)));
    const iMax = Math.min(nx - 2, Math.ceil(((fp.xMm + fp.widthMm / 2) / board.stackup.boardWidthMm) * (nx - 1)));
    const jMin = Math.max(1, Math.floor(((fp.yMm - fp.heightMm / 2) / board.stackup.boardHeightMm) * (ny - 1)));
    const jMax = Math.min(ny - 2, Math.ceil(((fp.yMm + fp.heightMm / 2) / board.stackup.boardHeightMm) * (ny - 1)));
    const cellsCount = Math.max(1, (iMax - iMin + 1) * (jMax - jMin + 1));
    const qFluxPerCell = pW / (cellsCount * dx * dy);
    for (let j = jMin; j <= jMax; j++) {
      for (let i = iMin; i <= iMax; i++) {
        Q[j * nx + i] += qFluxPerCell;
      }
    }
  }

  // Linearized radiation h_rad = 4 * eps * sigma * T_amb^3
  const sigma = 5.670374e-8;
  const tAmbK = cfg.ambientTempC + 273.15;
  const hRad = 4 * cfg.emissivity * sigma * Math.pow(tAmbK, 3);
  const hEff = 2 * (cfg.convectionWPerM2K + hRad); // Top + bottom surfaces

  const kx = (k * tBoard) / (dx * dx);
  const ky = (k * tBoard) / (dy * dy);
  const denom = 2 * kx + 2 * ky + hEff;

  let iter = 0;
  let maxDelta = 1;
  while (iter < 600 && maxDelta > 1e-4) {
    maxDelta = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        // Adiabatic (Neumann) edges at board perimeter
        const tL = i > 0 ? T[idx - 1] : T[idx + 1];
        const tR = i < nx - 1 ? T[idx + 1] : T[idx - 1];
        const tD = j > 0 ? T[idx - nx] : T[idx + nx];
        const tU = j < ny - 1 ? T[idx + nx] : T[idx - nx];

        const tNew = (kx * (tL + tR) + ky * (tD + tU) + hEff * cfg.ambientTempC + Q[idx]) / denom;
        const d = tNew - T[idx];
        T[idx] += 1.45 * d;
        maxDelta = Math.max(maxDelta, Math.abs(d));
      }
    }
    iter++;
  }

  let maxTempC = -Infinity;
  let minTempC = Infinity;
  let sumT = 0;
  for (let idx = 0; idx < T.length; idx++) {
    if (T[idx] > maxTempC) maxTempC = T[idx];
    if (T[idx] < minTempC) minTempC = T[idx];
    sumT += T[idx];
  }

  // Per-component junction temperature & CTE thermal expansion strain (FR-4 CTE ~ 16 ppm/K)
  const components: ComponentThermalSummary[] = board.footprints.map((fp) => {
    const ci = Math.max(0, Math.min(nx - 1, Math.round((fp.xMm / board.stackup.boardWidthMm) * (nx - 1))));
    const cj = Math.max(0, Math.min(ny - 1, Math.round((fp.yMm / board.stackup.boardHeightMm) * (ny - 1))));
    const boardTempC = T[cj * nx + ci];
    const pW = powersW[fp.ref] ?? 0;
    const rThetaJc = fp.packageName === 'TO-220' ? 4 : fp.packageName === 'SOIC-8' ? 28 : 45;
    const junctionTempC = boardTempC + pW * rThetaJc;
    const thermalStrainPpm = (boardTempC - cfg.ambientTempC) * 16;
    return {
      ref: fp.ref,
      powerMw: pW * 1000,
      boardTempC,
      junctionTempC,
      rThetaJaCPerW: rThetaJc,
      thermalStrainPpm,
    };
  });

  return {
    nx,
    ny,
    tempGridC: T,
    maxTempC,
    minTempC,
    avgTempC: sumT / T.length,
    totalPowerMw: Object.values(powersW).reduce((a, b) => a + b, 0) * 1000,
    components,
    iterations: iter,
  };
}

/**
 * Closed-Loop Electrothermal Feedback Solver:
 * Iterates SPICE Electrical MNA -> Power Dissipation -> 2D Thermal Field -> Updated T_avg -> SPICE!
 */
export function runElectrothermalCoupledLoop(
  doc: SchematicDocument,
  conn: ConnectivityResult,
  simConfig: SimulationConfig,
  board: PcbBoard,
  thermalCfg: ThermalConfig
): {
  history: Array<{ iter: number; simTempC: number; maxJunctionC: number; totalPowerMw: number }>;
  finalThermal: ThermalSimulationResult;
  finalSim: SimulationResult;
} {
  const history: Array<{ iter: number; simTempC: number; maxJunctionC: number; totalPowerMw: number }> = [];
  let simTempC = thermalCfg.ambientTempC;
  let finalSim!: SimulationResult;
  let finalThermal!: ThermalSimulationResult;

  for (let iter = 1; iter <= 4; iter++) {
    const cfg = { ...simConfig, tempCelsius: simTempC };
    const net = generateSpiceNetlist(doc, conn, cfg);
    finalSim = runSpiceSimulation(net, cfg);
    const powers = extractComponentPowersW(doc, conn, finalSim);
    finalThermal = solve2DThermalField(board, powers, thermalCfg);
    const maxJ = finalThermal.components.reduce((m, c) => Math.max(m, c.junctionTempC), finalThermal.maxTempC);

    history.push({
      iter,
      simTempC,
      maxJunctionC: maxJ,
      totalPowerMw: finalThermal.totalPowerMw,
    });

    if (Math.abs(maxJ - simTempC) < 0.15) break;
    simTempC = 0.65 * maxJ + 0.35 * simTempC;
  }

  return { history, finalThermal, finalSim };
}
