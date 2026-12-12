/**
 * Phase 15: Autonomous Scientific Research & Reproducible Experiment Engine
 * - Deterministic parser for scientific equations, parameter hypotheses, and BibTeX citations (NO LLM/Chatbot!)
 * - Automated multi-physics experiment sweep matrix planner & executor across SPICE, TCAD, and Thermal solvers
 * - Human-in-the-loop approval state machine + reproducible Markdown/JSON research report generator
 */

import { SchematicDocument, SimulationConfig } from '../core/types';
import { analyzeConnectivity, generateSpiceNetlist } from '../connectivity/netlistEngine';
import { runSpiceSimulation } from '../spice/solver';
import { solve1DPnJunctionTcad, SemiconductorMaterialId } from './tcadEngine';
import { extractComponentPowersW, solve2DThermalField, DEFAULT_THERMAL_CONFIG } from './thermalEngine';
import { syncSchematicToPcb } from './pcbEngine';

export interface ParsedEquation {
  id: string;
  lhs: string;
  rhs: string;
  variables: string[];
  raw: string;
}

export interface ParsedReference {
  key: string;
  title: string;
  author: string;
  year: string;
}

export interface KnowledgeExtractionResult {
  equations: ParsedEquation[];
  references: ParsedReference[];
  detectedDomains: string[];
  parameterTokens: string[];
}

export interface ExperimentTrialResult {
  trialId: number;
  label: string;
  parameterName: string;
  parameterValue: number;
  spiceVoutV: number;
  maxJunctionTempC: number;
  tcadVbiV: number;
  tcadDepletionUm: number;
  status: 'PASS' | 'OVER_TEMP' | 'SIM_FAIL';
}

export interface ResearchCampaign {
  id: string;
  title: string;
  hypothesis: string;
  sweepDomain: 'temp_sweep' | 'tcad_doping' | 'bias_voltage';
  approvalStatus: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  createdAtIso: string;
  trials: ExperimentTrialResult[];
  conclusion: string;
}

export const SAMPLE_SCIENTIFIC_NOTEBOOK = `@article{sze2021physics,
  title={Physics of Semiconductor Devices and Electrothermal Reliability},
  author={Sze, Simon M. and Li, Yiming and Ng, Kwok K.},
  year={2021}
}

Hypothesis: Increasing operating lattice temperature narrows semiconductor bandgap Eg(T) and raises intrinsic carrier concentration ni(T), reducing junction built-in potential Vbi and degrading circuit thermal margin.

Equations:
Vbi = Vt * ln((Na * Nd) / (ni^2))
fc = 1 / (2 * pi * R * C)
T_junction = T_board + P_diss * R_theta_jc
AF = exp((Ea / kB) * (1/T_ref - 1/T_use))`;

/**
 * Deterministic regex/AST parser extracting equations, BibTeX entries, and domain concepts from scientific text.
 */
export function parseScientificDocument(text: string): KnowledgeExtractionResult {
  const lines = text.split(/\r?\n/);
  const equations: ParsedEquation[] = [];
  const references: ParsedReference[] = [];
  const paramSet = new Set<string>();

  let eqIdx = 1;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('@') || line.startsWith('title=') || line.startsWith('author=') || line.startsWith('year=')) {
      continue;
    }
    const eqMatch = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
    if (eqMatch) {
      const lhs = eqMatch[1];
      const rhs = eqMatch[2].trim();
      const vars = Array.from(new Set(rhs.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [])).filter(
        (v) => !['ln', 'log', 'exp', 'sin', 'cos', 'sqrt', 'pi'].includes(v)
      );
      vars.forEach((v) => paramSet.add(v));
      paramSet.add(lhs);
      equations.push({ id: `eq_${eqIdx++}`, lhs, rhs, variables: vars, raw: line });
    }
  }

  // Parse BibTeX blocks
  const bibRegex = /@\w+\s*\{\s*([^,]+),([\s\S]*?)\n\}/g;
  let match: RegExpExecArray | null;
  while ((match = bibRegex.exec(text)) !== null) {
    const key = match[1].trim();
    const body = match[2];
    const title = body.match(/title\s*=\s*\{([^}]+)\}/i)?.[1]?.trim() ?? 'Untitled Source';
    const author = body.match(/author\s*=\s*\{([^}]+)\}/i)?.[1]?.trim() ?? 'Unknown Author';
    const year = body.match(/year\s*=\s*\{([^}]+)\}/i)?.[1]?.trim() ?? 'n.d.';
    references.push({ key, title, author, year });
  }

  const lower = text.toLowerCase();
  const detectedDomains: string[] = [];
  if (lower.includes('vbi') || lower.includes('bandgap') || lower.includes('doping') || lower.includes('ni')) {
    detectedDomains.push('Semiconductor TCAD');
  }
  if (lower.includes('thermal') || lower.includes('junction') || lower.includes('r_theta')) {
    detectedDomains.push('Electrothermal Physics');
  }
  if (lower.includes('fc') || lower.includes('spice') || lower.includes('voltage') || lower.includes('rc')) {
    detectedDomains.push('Analog Circuit Simulation');
  }
  if (lower.includes('arrhenius') || lower.includes('af') || lower.includes('mttf')) {
    detectedDomains.push('Reliability & Aging');
  }

  return {
    equations,
    references,
    detectedDomains,
    parameterTokens: Array.from(paramSet),
  };
}

/**
 * Executes a deterministic multi-physics automated research campaign across real SPICE, Thermal, and TCAD solvers.
 */
export function runAutomatedResearchCampaign(
  doc: SchematicDocument,
  simConfig: SimulationConfig,
  title: string,
  hypothesis: string,
  sweepDomain: ResearchCampaign['sweepDomain'],
  material: SemiconductorMaterialId = 'Si'
): ResearchCampaign {
  const conn = analyzeConnectivity(doc);
  const board = syncSchematicToPcb(doc, conn);
  const opCfg: SimulationConfig = { ...simConfig, analysis: 'op', stepEnabled: false };
  const trials: ExperimentTrialResult[] = [];

  const steps =
    sweepDomain === 'temp_sweep'
      ? [0, 27, 55, 85, 110, 135]
      : sweepDomain === 'tcad_doping'
        ? [1e15, 5e15, 1e16, 5e16, 1e17, 5e17]
        : [-5, -2, 0, 0.2, 0.4, 0.55];

  steps.forEach((val, idx) => {
    const tempC = sweepDomain === 'temp_sweep' ? val : simConfig.tempCelsius;
    const cfg = { ...opCfg, tempCelsius: tempC };
    const net = generateSpiceNetlist(doc, conn, cfg);
    const sim = runSpiceSimulation(net, cfg);
    const opV = sim.steps[0]?.opVoltages ?? {};
    const outKey = 'out' in opV ? 'out' : Object.keys(opV).find((k) => k !== '0') ?? '0';
    const spiceVoutV = opV[outKey] ?? 0;

    const powers = extractComponentPowersW(doc, conn, sim);
    const thermal = solve2DThermalField(board, powers, { ...DEFAULT_THERMAL_CONFIG, ambientTempC: tempC });
    const maxJ = thermal.components.reduce((m, c) => Math.max(m, c.junctionTempC), thermal.maxTempC);

    const tcad = solve1DPnJunctionTcad({
      material,
      naCm3: sweepDomain === 'tcad_doping' ? val : 1e16,
      ndCm3: 5e16,
      tempK: tempC + 273.15,
      vBiasV: sweepDomain === 'bias_voltage' ? val : 0,
      areaUm2: 1000,
      profile: 'abrupt',
      tauNs: 50,
    });

    const status: ExperimentTrialResult['status'] = !sim.success
      ? 'SIM_FAIL'
      : maxJ > 125
        ? 'OVER_TEMP'
        : 'PASS';

    trials.push({
      trialId: idx + 1,
      label:
        sweepDomain === 'temp_sweep'
          ? `T = ${val} °C`
          : sweepDomain === 'tcad_doping'
            ? `Na = ${val.toExponential(0)} cm⁻³`
            : `V_bias = ${val} V`,
      parameterName: sweepDomain === 'temp_sweep' ? 'Temp (°C)' : sweepDomain === 'tcad_doping' ? 'Na (cm⁻³)' : 'Vbias (V)',
      parameterValue: val,
      spiceVoutV,
      maxJunctionTempC: maxJ,
      tcadVbiV: tcad.vbiV,
      tcadDepletionUm: tcad.depletionWidthUm,
      status,
    });
  });

  const passCount = trials.filter((t) => t.status === 'PASS').length;
  const first = trials[0];
  const last = trials[trials.length - 1];
  const vbiDelta = (last?.tcadVbiV ?? 0) - (first?.tcadVbiV ?? 0);

  const conclusion = `Executed ${trials.length} coupled SPICE + 2D Thermal + 1D TCAD trials (${passCount}/${trials.length} within 125°C thermal margin). Across sweep range, TCAD Vbi shifted by ${vbiDelta >= 0 ? '+' : ''}${vbiDelta.toFixed(3)} V and SPICE V(${doc.components.some((c) => c.labelName === 'out') ? 'out' : 'node'}) ranged from ${first.spiceVoutV.toFixed(4)} V to ${last.spiceVoutV.toFixed(4)} V.`;

  return {
    id: `camp_${Date.now()}`,
    title,
    hypothesis,
    sweepDomain,
    approvalStatus: 'PENDING_REVIEW',
    createdAtIso: new Date().toISOString(),
    trials,
    conclusion,
  };
}

export function exportResearchCampaignMarkdown(
  camp: ResearchCampaign,
  knowledge: KnowledgeExtractionResult
): string {
  const rows = camp.trials
    .map(
      (t) =>
        `| ${t.trialId} | ${t.label} | ${t.spiceVoutV.toFixed(4)} V | ${t.maxJunctionTempC.toFixed(2)} °C | ${t.tcadVbiV.toFixed(4)} V | ${t.tcadDepletionUm.toFixed(3)} µm | ${t.status} |`
    )
    .join('\n');

  const eqs = knowledge.equations.map((e) => `- \`${e.raw}\` (vars: ${e.variables.join(', ')})`).join('\n');
  const refs = knowledge.references.map((r) => `- [${r.key}] ${r.author} (${r.year}). *${r.title}*`).join('\n');

  return `# VoltForge Scientific Research Report: ${camp.title}
**Campaign ID**: ${camp.id}
**Timestamp**: ${camp.createdAtIso}
**Human Approval Gate**: ${camp.approvalStatus}

## Hypothesis
${camp.hypothesis}

## Extracted Equations & Citations
${eqs || '- None'}

${refs || '- No BibTeX entries'}

## Multi-Physics Experimental Matrix Results
| Trial | Sweep Point | SPICE Output | Max Junction Temp | TCAD Vbi | Depletion Width | Status |
|---|---|---|---|---|---|---|
${rows}

## Quantitative Conclusion
${camp.conclusion}
`;
}
