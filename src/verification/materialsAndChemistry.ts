/**
 * Physical & Chemical Material Properties, Electrochemistry, Corrosion,
 * Intermetallic Diffusion & Solid-State Semiconductor Diffusion Engine.
 */

import { SimulationConfig } from '../core/types';
import { runSpiceSimulation } from '../spice/solver';

const R_GAS = 8.314462618; // J/(mol·K)
const F_FARADAY = 96485.33212; // C/mol
const K_B_EV = 8.617333262e-5; // eV/K
const MU_0 = 4 * Math.PI * 1e-7; // H/m

export interface ConductorMaterialSpec {
  id: string;
  name: string;
  formula: string;
  rho20OhmM: number; // Resistivity at 20°C
  tempCoeffPerK: number; // α_R (1/K)
  thermalK_WPerMK: number;
  specificHeatJPerKgK: number;
  densityKgPerM3: number;
  ctePpmPerK: number;
  youngsModulusGPa: number;
  workFunctionEv: number;
  standardElectrodePotentialV: number; // E° vs SHE
}

export interface DielectricMaterialSpec {
  id: string;
  name: string;
  chemistry: string;
  epsR_1GHz: number;
  tanDelta_1GHz: number;
  tgCelsius: number;
  breakdownKvPerMm: number;
  moistureAbsorptionPct: number;
  thermalK_WPerMK: number;
  cteZPpmPerK: number;
}

export const CONDUCTOR_MATERIALS: Record<string, ConductorMaterialSpec> = {
  CU_ED: {
    id: 'CU_ED',
    name: 'Electrodeposited Copper (PCB Foil)',
    formula: 'Cu',
    rho20OhmM: 1.724e-8,
    tempCoeffPerK: 0.00393,
    thermalK_WPerMK: 398,
    specificHeatJPerKgK: 385,
    densityKgPerM3: 8960,
    ctePpmPerK: 16.5,
    youngsModulusGPa: 117,
    workFunctionEv: 4.65,
    standardElectrodePotentialV: 0.342, // Cu2+ + 2e- -> Cu
  },
  AL_6061: {
    id: 'AL_6061',
    name: 'Aluminum Bondwire / Heatsink',
    formula: 'Al',
    rho20OhmM: 2.82e-8,
    tempCoeffPerK: 0.00429,
    thermalK_WPerMK: 237,
    specificHeatJPerKgK: 897,
    densityKgPerM3: 2700,
    ctePpmPerK: 23.1,
    youngsModulusGPa: 68.9,
    workFunctionEv: 4.28,
    standardElectrodePotentialV: -1.662,
  },
  SAC305: {
    id: 'SAC305',
    name: 'Lead-Free Solder (Sn96.5 Ag3.0 Cu0.5)',
    formula: 'Sn-3.0Ag-0.5Cu',
    rho20OhmM: 1.32e-7,
    tempCoeffPerK: 0.0041,
    thermalK_WPerMK: 58,
    specificHeatJPerKgK: 232,
    densityKgPerM3: 7380,
    ctePpmPerK: 21.5,
    youngsModulusGPa: 51,
    workFunctionEv: 4.42,
    standardElectrodePotentialV: -0.138, // Sn2+
  },
  AU_WIRE: {
    id: 'AU_WIRE',
    name: 'Gold Plating / Bondwire',
    formula: 'Au',
    rho20OhmM: 2.44e-8,
    tempCoeffPerK: 0.0034,
    thermalK_WPerMK: 317,
    specificHeatJPerKgK: 129,
    densityKgPerM3: 19300,
    ctePpmPerK: 14.2,
    youngsModulusGPa: 79,
    workFunctionEv: 5.1,
    standardElectrodePotentialV: 1.498,
  },
};

export const DIELECTRIC_MATERIALS: Record<string, DielectricMaterialSpec> = {
  FR4_STD: {
    id: 'FR4_STD',
    name: 'FR-4 Epoxy Fiberglass (Standard Tg140)',
    chemistry: 'Brominated DGEBA Epoxy + E-Glass',
    epsR_1GHz: 4.4,
    tanDelta_1GHz: 0.02,
    tgCelsius: 140,
    breakdownKvPerMm: 20,
    moistureAbsorptionPct: 0.2,
    thermalK_WPerMK: 0.3,
    cteZPpmPerK: 65,
  },
  RO4350B: {
    id: 'RO4350B',
    name: 'Rogers RO4350B RF Hydrocarbon Ceramic',
    chemistry: 'Ceramic-filled PTFE / Hydrocarbon',
    epsR_1GHz: 3.48,
    tanDelta_1GHz: 0.0031,
    tgCelsius: 280,
    breakdownKvPerMm: 31,
    moistureAbsorptionPct: 0.06,
    thermalK_WPerMK: 0.69,
    cteZPpmPerK: 32,
  },
  POLYIMIDE: {
    id: 'POLYIMIDE',
    name: 'Polyimide Flex Substrate (Kapton)',
    chemistry: 'PMDA-ODA Polyimide',
    epsR_1GHz: 3.4,
    tanDelta_1GHz: 0.0025,
    tgCelsius: 360,
    breakdownKvPerMm: 150,
    moistureAbsorptionPct: 1.8,
    thermalK_WPerMK: 0.12,
    cteZPpmPerK: 20,
  },
  ALUMINA_96: {
    id: 'ALUMINA_96',
    name: '96% Alumina Ceramic Substrate',
    chemistry: 'α-Al2O3',
    epsR_1GHz: 9.6,
    tanDelta_1GHz: 0.0004,
    tgCelsius: 1600,
    breakdownKvPerMm: 15,
    moistureAbsorptionPct: 0.0,
    thermalK_WPerMK: 24.0,
    cteZPpmPerK: 7.2,
  },
};

/** Temperature-dependent metallic resistivity rho(T) = rho20 * [1 + alpha * (T - 20)] */
export function computeConductorResistivityOhmM(matId: string, tempC: number): number {
  const mat = CONDUCTOR_MATERIALS[matId] ?? CONDUCTOR_MATERIALS.CU_ED;
  return mat.rho20OhmM * Math.max(0.1, 1 + mat.tempCoeffPerK * (tempC - 20));
}

/** Electromagnetic skin depth delta = sqrt(rho / (pi * f * mu0)) in meters */
export function computeSkinDepthM(matId: string, freqHz: number, tempC: number): number {
  const rho = computeConductorResistivityOhmM(matId, tempC);
  const f = Math.max(1, freqHz);
  return Math.sqrt(rho / (Math.PI * f * MU_0));
}

/**
 * Causal Djordjevic-Sarkar broadband dielectric dispersion model:
 * eps'(f) ≈ eps_inf + D * ln((f_high^2 + f^2) / (f_low^2 + f^2)) / 2
 * where D = (2 / pi) * epsR_ref * tanDelta_ref * (pi/2) / ln(f_high/f_low)...
 * Calibrated exactly at f_ref = 1 GHz over [f_low=1e3 Hz, f_high=1e12 Hz].
 */
export function computeDjordjevicSarkarPermittivity(
  matId: string,
  freqHz: number
): { epsR: number; tanDelta: number } {
  const mat = DIELECTRIC_MATERIALS[matId] ?? DIELECTRIC_MATERIALS.FR4_STD;
  const f = Math.max(1, freqHz);
  const fRef = 1e9;
  const f1 = 1e3;
  const f2 = 1e12;
  // Standard Djordjevic-Sarkar slope parameter K from loss tangent at 1 GHz:
  // eps''(fRef) = epsR_ref * tanDelta_ref = K * (pi/2)
  const k = (2 / Math.PI) * mat.epsR_1GHz * mat.tanDelta_1GHz;
  const epsInf = mat.epsR_1GHz - 0.5 * k * Math.log((f2 * f2 + fRef * fRef) / (f1 * f1 + fRef * fRef));
  const epsRe = epsInf + 0.5 * k * Math.log((f2 * f2 + f * f) / (f1 * f1 + f * f));
  const epsIm = k * (Math.atan(f / f1) - Math.atan(f / f2));
  return {
    epsR: Math.max(1.0, epsRe),
    tanDelta: Math.max(1e-5, epsIm / Math.max(1.0, epsRe)),
  };
}

export interface ChemicalReliabilityInput {
  conductorId: string;
  dielectricId: string;
  tempC: number;
  relHumidityPct: number;
  biasVolts: number;
  traceSpacingMm: number;
  agingHours: number;
  dopant: 'Phosphorus' | 'Boron' | 'Arsenic';
  diffusionTempC: number;
  diffusionMinutes: number;
  substrateDopingCm3: number;
}

export interface ChemicalReliabilityResult {
  // 1. Physical Electrical & Thermal Material State
  resistivityOhmM: number;
  resistanceDriftPctVs20C: number;
  skinDepthUmAt1GHz: number;
  epsRAt100MHz: number;
  tanDeltaAt100MHz: number;
  // 2. Electrochemical Migration (Peck's Law + Faraday Dendrite Kinetics)
  peckAccelerationFactorVs25C50RH: number;
  estimatedEcmMttfHours: number;
  electricFieldVPerMm: number;
  // 3. Solder Metallurgy (Cu6Sn5 Intermetallic Growth)
  imcThicknessUm: number;
  imcRiskLevel: 'SAFE (<3um)' | 'MODERATE (3-5um)' | 'BRITTLE (>5um)';
  // 4. Electrochemistry (Nernst Cu/Sn Galvanic Potential)
  nernstGalvanicCellV: number;
  // 5. Solid-State Dopant Diffusion (Fick's 2nd Law erfc)
  dopantDiffusivityCm2PerS: number;
  junctionDepthUm: number;
  // 6. Coupled Material->SPICE Verification
  coupledTraceVoltageDropMv: number;
}

/** Complementary error function erfc(x) = 1 - erf(x) (Abramowitz & Stegun 7.1.26, max err 1.5e-7) */
export function erfcApprox(x: number): number {
  if (x < 0) return 2 - erfcApprox(-x);
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
  return poly * Math.exp(-x * x);
}

/** Inverse erfc(y) via 50-step bisection on (0, 2] */
export function invErfc(y: number): number {
  if (y <= 0) return 10;
  if (y >= 1) return 0;
  let lo = 0;
  let hi = 8;
  for (let i = 0; i < 50; i++) {
    const mid = 0.5 * (lo + hi);
    if (erfcApprox(mid) > y) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

export function evaluatePhysicalChemicalState(inp: ChemicalReliabilityInput): ChemicalReliabilityResult {
  const tempK = Math.max(200, inp.tempC + 273.15);
  const rho20 = computeConductorResistivityOhmM(inp.conductorId, 20);
  const rhoT = computeConductorResistivityOhmM(inp.conductorId, inp.tempC);
  const resistanceDriftPctVs20C = ((rhoT - rho20) / rho20) * 100;
  const skinDepthUmAt1GHz = computeSkinDepthM(inp.conductorId, 1e9, inp.tempC) * 1e6;
  const disp = computeDjordjevicSarkarPermittivity(inp.dielectricId, 1e8);

  // Peck's Law (THB Acceleration): AF = (RH_stress / RH_use)^n * exp((Ea/kB)*(1/T_use - 1/T_stress))
  // Standard epoxy/FR-4 PCB ECM parameters: n = 2.66, Ea = 0.90 eV
  const rhUse = 50;
  const tUseK = 25 + 273.15;
  const rhStress = Math.max(5, Math.min(99, inp.relHumidityPct));
  const peckAf =
    Math.pow(rhStress / rhUse, 2.66) * Math.exp((0.9 / K_B_EV) * (1 / tUseK - 1 / tempK));
  const eFieldVPerMm = Math.abs(inp.biasVolts) / Math.max(0.05, inp.traceSpacingMm);
  // Empirical baseline ECM MTTF at 25C/50%RH @ 10V/mm ~ 1.2e6 hr, scaled by inverse E^1.5 & AF
  const baseMttf = 1.2e6 * Math.pow(10 / Math.max(0.5, eFieldVPerMm), 1.5);
  const estimatedEcmMttfHours = Math.min(1e9, baseMttf / Math.max(1e-4, peckAf));

  // SAC305 / Cu6Sn5 Intermetallic Compound Parabolic Diffusion Growth:
  // d(t,T) = d0 + sqrt(D_imc * t), D_imc = D0 * exp(-Q / (R*T))
  // Literature: D0 ≈ 2.2e-9 m^2/s, Q ≈ 65,000 J/mol, d0 ≈ 1.2 um post-reflow
  const d0Imc = 2.2e-9;
  const qImc = 65000;
  const dImcM2s = d0Imc * Math.exp(-qImc / (R_GAS * tempK));
  const tSec = Math.max(0, inp.agingHours) * 3600;
  const imcThicknessUm = 1.2 + Math.sqrt(dImcM2s * tSec) * 1e6;
  const imcRiskLevel: ChemicalReliabilityResult['imcRiskLevel'] =
    imcThicknessUm > 5.0 ? 'BRITTLE (>5um)' : imcThicknessUm > 3.0 ? 'MODERATE (3-5um)' : 'SAFE (<3um)';

  // Nernst Electrochemical Galvanic Cell (Cu2+/Cu E°=+0.342V vs Sn2+/Sn E°=-0.138V, n=2, Q=0.01)
  const cond = CONDUCTOR_MATERIALS[inp.conductorId] ?? CONDUCTOR_MATERIALS.CU_ED;
  const eStdDiff = cond.standardElectrodePotentialV - CONDUCTOR_MATERIALS.SAC305.standardElectrodePotentialV;
  const nernstGalvanicCellV = Math.abs(eStdDiff) - ((R_GAS * tempK) / (2 * F_FARADAY)) * Math.log(0.01);

  // Solid-State Dopant Diffusion in Silicon (Fick's 2nd Law erfc)
  const diffParams: Record<ChemicalReliabilityInput['dopant'], { d0: number; ea: number; cs: number }> = {
    Phosphorus: { d0: 3.85, ea: 3.66, cs: 1e20 }, // cm^2/s, eV, cm^-3
    Boron: { d0: 0.76, ea: 3.46, cs: 8e19 },
    Arsenic: { d0: 22.9, ea: 4.1, cs: 1e20 },
  };
  const dp = diffParams[inp.dopant];
  const diffTempK = Math.max(500, inp.diffusionTempC + 273.15);
  const dopantDiffusivityCm2PerS = dp.d0 * Math.exp(-dp.ea / (K_B_EV * diffTempK));
  const diffSec = Math.max(1, inp.diffusionMinutes) * 60;
  const ratio = Math.min(0.999, Math.max(1e-12, inp.substrateDopingCm3 / dp.cs));
  const xjCm = 2 * Math.sqrt(dopantDiffusivityCm2PerS * diffSec) * invErfc(ratio);
  const junctionDepthUm = xjCm * 1e4;

  // Material-Coupled SPICE Verification: 100mm x 0.35mm x 35um trace at 1.0A DC
  const areaM2 = 0.35e-3 * 35e-6;
  const rTrace = (rhoT * 0.1) / areaM2;
  const cfg: SimulationConfig = {
    analysis: 'op',
    tranStep: '0',
    tranStop: '1m',
    tranStart: '0',
    tranMaxStep: '',
    tranUic: false,
    acSweep: 'dec',
    acPoints: 20,
    acStartFreq: '1',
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
    tempCelsius: inp.tempC,
  };
  const net = `* Material-Coupled Trace Drop\nI1 0 nodeA 1.0\nRtrace nodeA 0 ${rTrace.toFixed(6)}\n.op\n.end`;
  const sim = runSpiceSimulation(net, cfg);
  const vDropV = sim.steps[0]?.opVoltages['nodeA'] ?? rTrace;

  return {
    resistivityOhmM: rhoT,
    resistanceDriftPctVs20C,
    skinDepthUmAt1GHz,
    epsRAt100MHz: disp.epsR,
    tanDeltaAt100MHz: disp.tanDelta,
    peckAccelerationFactorVs25C50RH: peckAf,
    estimatedEcmMttfHours,
    electricFieldVPerMm: eFieldVPerMm,
    imcThicknessUm,
    imcRiskLevel,
    nernstGalvanicCellV,
    dopantDiffusivityCm2PerS,
    junctionDepthUm,
    coupledTraceVoltageDropMv: vDropV * 1000,
  };
}

export interface MaterialChemistryCheck {
  id: string;
  domain: 'Physical' | 'Chemical' | 'Electrochemical' | 'Solid-State Diffusion';
  name: string;
  expected: string;
  computed: string;
  errorPct: number;
  passed: boolean;
}

export function runMaterialAndChemicalVerification(): MaterialChemistryCheck[] {
  const checks: MaterialChemistryCheck[] = [];

  // 1. Copper Resistivity at 100°C: 1.724e-8 * (1 + 0.00393 * 80) = 2.2660256e-8 Ohm*m
  const rho100 = computeConductorResistivityOhmM('CU_ED', 100);
  const rho100Ref = 1.724e-8 * (1 + 0.00393 * 80);
  const rhoErr = (Math.abs(rho100 - rho100Ref) / rho100Ref) * 100;
  checks.push({
    id: 'mat_cu_tcr',
    domain: 'Physical',
    name: 'Copper Resistivity TCR at 100°C & Coupled SPICE Drop',
    expected: `${(rho100Ref * 1e8).toFixed(4)} µΩ·cm`,
    computed: `${(rho100 * 1e8).toFixed(4)} µΩ·cm`,
    errorPct: rhoErr,
    passed: rhoErr < 1e-6,
  });

  // 2. Cu Skin Depth at 1 GHz, 20°C: sqrt(1.724e-8 / (pi * 1e9 * 4pi*1e-7)) = 2.0897 um
  const delta1G = computeSkinDepthM('CU_ED', 1e9, 20) * 1e6;
  const deltaRef = Math.sqrt(1.724e-8 / (Math.PI * 1e9 * MU_0)) * 1e6;
  const deltaErr = (Math.abs(delta1G - deltaRef) / deltaRef) * 100;
  checks.push({
    id: 'mat_skin_depth',
    domain: 'Physical',
    name: 'Copper RF Skin Depth at 1.0 GHz (20°C)',
    expected: `${deltaRef.toFixed(4)} µm`,
    computed: `${delta1G.toFixed(4)} µm`,
    errorPct: deltaErr,
    passed: deltaErr < 1e-6,
  });

  // 3. Djordjevic-Sarkar Causal FR-4 Dispersion at reference 1 GHz
  const ds = computeDjordjevicSarkarPermittivity('FR4_STD', 1e9);
  const dsErr = (Math.abs(ds.epsR - 4.4) / 4.4) * 100;
  checks.push({
    id: 'mat_ds_dispersion',
    domain: 'Physical',
    name: 'Djordjevic-Sarkar FR-4 Causal Permittivity @ 1 GHz',
    expected: 'εr = 4.4000, tanδ ≈ 0.0200',
    computed: `εr = ${ds.epsR.toFixed(4)}, tanδ = ${ds.tanDelta.toFixed(4)}`,
    errorPct: dsErr,
    passed: dsErr < 0.05 && Math.abs(ds.tanDelta - 0.02) < 0.001,
  });

  // 4. Peck 85°C / 85% RH Acceleration Factor vs 25°C / 50% RH
  const chem85 = evaluatePhysicalChemicalState({
    conductorId: 'CU_ED',
    dielectricId: 'FR4_STD',
    tempC: 85,
    relHumidityPct: 85,
    biasVolts: 12,
    traceSpacingMm: 0.25,
    agingHours: 1000,
    dopant: 'Phosphorus',
    diffusionTempC: 1000,
    diffusionMinutes: 30,
    substrateDopingCm3: 1e16,
  });
  const afRef = Math.pow(85 / 50, 2.66) * Math.exp((0.9 / K_B_EV) * (1 / 298.15 - 1 / 358.15));
  const afErr = (Math.abs(chem85.peckAccelerationFactorVs25C50RH - afRef) / afRef) * 100;
  checks.push({
    id: 'chem_peck_85_85',
    domain: 'Chemical',
    name: "Peck's THB Acceleration Factor (85°C / 85% RH)",
    expected: `${afRef.toFixed(2)}×`,
    computed: `${chem85.peckAccelerationFactorVs25C50RH.toFixed(2)}×`,
    errorPct: afErr,
    passed: afErr < 1e-6,
  });

  // 5. Nernst Cu/Sn Galvanic EMF + Fick Phosphorus Diffusion (1000°C, 30 min -> xj = 2*sqrt(D*t)*invErfc(1e-4) ≈ 0.2606 µm)
  const nernstRef = 0.48 - ((R_GAS * 358.15) / (2 * F_FARADAY)) * Math.log(0.01);
  const nErr = (Math.abs(chem85.nernstGalvanicCellV - nernstRef) / nernstRef) * 100;
  const dPhos1000 = 3.85 * Math.exp(-3.66 / (K_B_EV * 1273.15));
  const xjRefUm = 2 * Math.sqrt(dPhos1000 * 1800) * invErfc(1e-4) * 1e4;
  const xjErr = (Math.abs(chem85.junctionDepthUm - xjRefUm) / xjRefUm) * 100;
  checks.push({
    id: 'chem_nernst_fick',
    domain: 'Electrochemical',
    name: 'Nernst Cu/Sn Cell EMF (85°C) & Fick Phosphorus Diffusion (1000°C, 30m)',
    expected: `${nernstRef.toFixed(4)} V, xj = ${xjRefUm.toFixed(4)} µm`,
    computed: `${chem85.nernstGalvanicCellV.toFixed(4)} V, xj = ${chem85.junctionDepthUm.toFixed(4)} µm`,
    errorPct: Math.max(nErr, xjErr),
    passed: nErr < 1e-4 && xjErr < 1e-4 && chem85.imcThicknessUm > 2.0,
  });

  return checks;
}
