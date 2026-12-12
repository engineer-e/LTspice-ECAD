import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  FlaskConical,
  Gauge,
  Microscope,
  Play,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  DEVELOPMENT_REGISTRY,
  LTSPICE_CLASSIFICATION_LABELS,
  profileMnaMatrixScaling,
  runFullMultiPhysicsValidation,
} from '../multiphysics/registry';
import {
  BenchmarkCategory,
  exportScientificVerificationMarkdown,
  runCompleteScientificAudit,
  VerificationStatus,
} from '../verification/scientificVerification';
import { PYTHON_CROSS_VALIDATION_RECORD } from '../verification/pythonCrossValidationRecord';
import {
  ChemicalReliabilityInput,
  CONDUCTOR_MATERIALS,
  DIELECTRIC_MATERIALS,
  evaluatePhysicalChemicalState,
  runMaterialAndChemicalVerification,
} from '../verification/materialsAndChemistry';
import {
  buildBlankCsvTemplate,
  ExperimentalComparisonResult,
  generateSyntheticDemoCsv,
  LAB_TEST_PROTOCOLS,
  runProtocolSimulationSeries,
  validateCsvAgainstProtocol,
} from '../verification/engineerTestHarness';
import { computeProcessReadinessScores } from '../verification/processReadinessScorer';

type AuditSubTab =
  | 'scores'
  | 'materials'
  | 'lab'
  | 'benchmarks'
  | 'convergence'
  | 'crossval'
  | 'registry';

function StatusBadge({ status }: { status: VerificationStatus }) {
  const styles: Record<VerificationStatus, string> = {
    'TEST PASSED':
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800',
    'NUMERICALLY CONVERGED':
      'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800',
    'CROSS-VALIDATED':
      'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800',
    'EXPERIMENTALLY VALIDATED':
      'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-300 dark:border-violet-800',
    'TEST FAILED':
      'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800',
    'NOT TESTED':
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 border font-mono text-[10px] font-semibold whitespace-nowrap ${styles[status]}`}
    >
      {status === 'TEST FAILED' ? <XCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
      {status}
    </span>
  );
}

function ScoreBar({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value));
  const color =
    clamped >= 90 ? 'bg-emerald-500' : clamped >= 75 ? 'bg-sky-500' : clamped >= 50 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div className="flex items-center gap-2">
      <div className="w-20 h-1.5 bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${clamped}%` }} />
      </div>
      <span className="font-mono font-semibold w-11 text-right">{clamped.toFixed(1)}%</span>
    </div>
  );
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const RegistryAndValidationWorkbench: React.FC = () => {
  const [audit, setAudit] = useState(() => runCompleteScientificAudit());
  const [validationRun, setValidationRun] = useState(() => runFullMultiPhysicsValidation());
  const [benchPoints, setBenchPoints] = useState(() => profileMnaMatrixScaling());
  const [matChecks, setMatChecks] = useState(() => runMaterialAndChemicalVerification());

  const [subTab, setSubTab] = useState<AuditSubTab>('scores');
  const [catFilter, setCatFilter] = useState<BenchmarkCategory | 'All'>('All');
  const [expandedBenchId, setExpandedBenchId] = useState<string | null>('dyn_rlc_ring');
  const [filterClass, setFilterClass] = useState<number>(0);

  // Physical & Chemical interactive inputs
  const [chemInput, setChemInput] = useState<ChemicalReliabilityInput>({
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

  const chemResult = useMemo(() => evaluatePhysicalChemicalState(chemInput), [chemInput]);

  // Engineer Lab CSV Validation state
  const [selectedProtoId, setSelectedProtoId] = useState<string>(LAB_TEST_PROTOCOLS[0].id);
  const [csvInputs, setCsvInputs] = useState<Record<string, string>>({});
  const [labResults, setLabResults] = useState<Record<string, ExperimentalComparisonResult>>({});

  const selectedProto = useMemo(
    () => LAB_TEST_PROTOCOLS.find((p) => p.id === selectedProtoId) ?? LAB_TEST_PROTOCOLS[0],
    [selectedProtoId]
  );

  const readiness = useMemo(
    () => computeProcessReadinessScores(audit, validationRun, labResults),
    [audit, validationRun, labResults]
  );

  const handleRerunAll = () => {
    setAudit(runCompleteScientificAudit());
    setValidationRun(runFullMultiPhysicsValidation());
    setBenchPoints(profileMnaMatrixScaling());
    setMatChecks(runMaterialAndChemicalVerification());
  };

  const handleExportMarkdown = () => {
    const md = exportScientificVerificationMarkdown(audit);
    downloadTextFile('voltforge_scientific_verification_report.md', md, 'text/markdown;charset=utf-8');
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        readinessScores: readiness,
        materialChemistryChecks: matChecks,
        scientificAudit: audit,
        pythonCrossValidation: PYTHON_CROSS_VALIDATION_RECORD,
        multiPhysicsValidation: validationRun,
        labBenchResults: labResults,
      },
      null,
      2
    );
    downloadTextFile('voltforge_verification_audit.json', payload, 'application/json;charset=utf-8');
  };

  const handleValidateCsv = (isRealUserCsv: boolean, overrideText?: string) => {
    const text = overrideText ?? csvInputs[selectedProto.id] ?? '';
    if (overrideText !== undefined) {
      setCsvInputs((prev) => ({ ...prev, [selectedProto.id]: overrideText }));
    }
    const res = validateCsvAgainstProtocol(selectedProto, text, isRealUserCsv);
    setLabResults((prev) => ({ ...prev, [selectedProto.id]: res }));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      handleValidateCsv(true, content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredBenchmarks = useMemo(
    () => (catFilter === 'All' ? audit.benchmarks : audit.benchmarks.filter((b) => b.category === catFilter)),
    [audit.benchmarks, catFilter]
  );

  const filteredRegistry = useMemo(
    () =>
      filterClass === 0
        ? DEVELOPMENT_REGISTRY
        : DEVELOPMENT_REGISTRY.filter((r) => r.ltspiceClassification === filterClass),
    [filterClass]
  );

  // SVG log-log coordinates for Trapezoidal vs Backward Euler convergence
  const convSvgData = useMemo(() => {
    const pts = audit.convergenceStudy.points;
    const width = 460;
    const height = 210;
    const padL = 52;
    const padR = 16;
    const padT = 16;
    const padB = 34;

    const minLogX = Math.log10(8e-6);
    const maxLogX = Math.log10(2.6e-4);
    const minLogY = -5.0;
    const maxLogY = -0.8;

    const mapX = (dt: number) => {
      const lx = Math.log10(Math.max(1e-7, dt));
      return padL + ((lx - minLogX) / (maxLogX - minLogX)) * (width - padL - padR);
    };
    const mapY = (errV: number) => {
      const ly = Math.log10(Math.max(1e-6, errV));
      return height - padB - ((ly - minLogY) / (maxLogY - minLogY)) * (height - padT - padB);
    };

    const trapPath = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(p.maxStepSec).toFixed(1)} ${mapY(p.trapRmseV).toFixed(1)}`)
      .join(' ');
    const bePath = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(p.maxStepSec).toFixed(1)} ${mapY(p.beRmseV).toFixed(1)}`)
      .join(' ');

    return { width, height, padL, padR, padT, padB, mapX, mapY, trapPath, bePath, pts };
  }, [audit.convergenceStudy.points]);

  // SVG simulation vs lab CSV overlay for selected protocol
  const labChartSvg = useMemo(() => {
    const sim = runProtocolSimulationSeries(selectedProto);
    const comp = labResults[selectedProto.id];
    if (sim.xs.length < 2) return null;
    const width = 460;
    const height = 190;
    const padL = 48;
    const padR = 16;
    const padT = 14;
    const padB = 28;
    const minX = sim.xs[0];
    const maxX = sim.xs[sim.xs.length - 1];
    const allY = [...sim.ys, ...(comp?.rows.map((r) => r.measured) ?? [])];
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);
    const spanY = Math.max(1e-6, maxY - minY);

    const mx = (x: number) => padL + ((x - minX) / Math.max(1e-18, maxX - minX)) * (width - padL - padR);
    const my = (y: number) => height - padB - ((y - minY) / spanY) * (height - padT - padB);

    const step = Math.max(1, Math.floor(sim.xs.length / 180));
    const pathPts: string[] = [];
    for (let i = 0; i < sim.xs.length; i += step) {
      pathPts.push(`${i === 0 ? 'M' : 'L'} ${mx(sim.xs[i]).toFixed(1)} ${my(sim.ys[i]).toFixed(1)}`);
    }

    return { width, height, padL, padR, padT, padB, minY, maxY, mx, my, simPath: pathPts.join(' '), comp };
  }, [selectedProto, labResults]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 space-y-4 text-xs">
      {/* Top Executive Verification Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold tracking-tight">
                Scientific Verification, Process Readiness Scores, Materials &amp; Lab Validation
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Per-process 0–100% readiness scoring, physical &amp; chemical property physics, engineer bench CSV validation workflows, and independent SPICE verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRerunAll}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-medium flex items-center gap-1.5 border border-sky-700"
            >
              <Play className="w-3.5 h-3.5" /> Re-Run Full Audit
            </button>
            <button
              onClick={handleExportMarkdown}
              className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium flex items-center gap-1.5 border border-slate-300 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5" /> Export Report (.md)
            </button>
            <button
              onClick={handleExportJson}
              className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium flex items-center gap-1.5 border border-slate-300 dark:border-slate-700"
            >
              <FileCode2 className="w-3.5 h-3.5" /> Audit JSON
            </button>
          </div>
        </div>

        {/* Quantitative Executive Score Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Overall Readiness</div>
            <div className="font-mono text-sm font-semibold text-amber-600 dark:text-amber-400">
              {readiness.overallProductionReadinessScore.toFixed(1)}%
            </div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Numerical Accuracy</div>
            <div className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              {readiness.weightedNumericalScore.toFixed(1)}%
            </div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Material &amp; Feature</div>
            <div className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400">
              {readiness.weightedCompletenessScore.toFixed(1)}%
            </div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Lab Bench CSVs</div>
            <div className="font-mono text-sm font-semibold text-violet-600 dark:text-violet-400">
              {readiness.weightedExperimentalScore.toFixed(1)}%
            </div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">SPICE &amp; Phys/Chem</div>
            <div className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              {audit.summary.passedBenchmarks + matChecks.filter((m) => m.passed).length} /{' '}
              {audit.summary.totalBenchmarks + matChecks.length} Passed
            </div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Trap Conv. Order</div>
            <div className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400">
              p = {audit.convergenceStudy.empiricalTrapOrder.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pt-1">
          {(
            [
              { id: 'scores', label: 'Process Scores & Readiness (10)' },
              { id: 'materials', label: 'Physical & Chemical Properties' },
              { id: 'lab', label: 'Engineer Lab Validation (CSV)' },
              { id: 'benchmarks', label: `SPICE Benchmarks (${audit.summary.totalBenchmarks})` },
              { id: 'convergence', label: 'Convergence & Physical Laws' },
              { id: 'crossval', label: 'Python Cross-Validation' },
              { id: 'registry', label: 'Multi-Physics & Phases 1–18' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors ${
                subTab === t.id
                  ? 'border-sky-600 text-sky-700 dark:text-sky-300 bg-sky-50/60 dark:bg-sky-950/30'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* TAB 0: PER-PROCESS READINESS SCORES */}
      {subTab === 'scores' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-500" />
                Per-Process Validation &amp; Production Readiness Scorecard
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Formula: <code className="font-mono">Process Score = 45% Numerical Accuracy + 35% Feature/Physics Completeness + 20% Hardware Lab CSV Validation</code>. Honest gaps are penalized so scores never inflate artificially.
              </p>
            </div>
            <div className="px-3 py-1.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-medium text-[11px]">
              Verdict: {readiness.readinessVerdict}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 font-mono">
                <tr>
                  <th className="text-left py-2 px-2">Process</th>
                  <th className="text-right py-2 px-2">Wt</th>
                  <th className="text-left py-2 px-2">Numerical (45%)</th>
                  <th className="text-left py-2 px-2">Physics/Feature (35%)</th>
                  <th className="text-left py-2 px-2">Lab CSV (20%)</th>
                  <th className="text-left py-2 px-2">Overall Score</th>
                  <th className="text-left py-2 px-2">Verified Scope &amp; Production Gaps</th>
                </tr>
              </thead>
              <tbody>
                {readiness.processes.map((proc) => (
                  <tr key={proc.id} className="border-b border-slate-100 dark:border-slate-800/60 align-top">
                    <td className="py-2 px-2">
                      <div className="font-semibold">{proc.processName}</div>
                      <div className="font-mono text-[10px] text-slate-500">{proc.phaseRange}</div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-500">{proc.weightPct}%</td>
                    <td className="py-2 px-2">
                      <ScoreBar value={proc.numericalAccuracyScore} />
                    </td>
                    <td className="py-2 px-2">
                      <ScoreBar value={proc.featureCompletenessScore} />
                    </td>
                    <td className="py-2 px-2">
                      <ScoreBar value={proc.experimentalValidationScore} />
                    </td>
                    <td className="py-2 px-2">
                      <ScoreBar value={proc.overallProcessScore} />
                    </td>
                    <td className="py-2 px-2 max-w-md">
                      <div className="text-slate-700 dark:text-slate-300">{proc.verifiedChecksLabel}</div>
                      <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">
                        Gap to 100%: {proc.productionGaps}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 1: PHYSICAL & CHEMICAL MATERIAL PROPERTIES */}
      {subTab === 'materials' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              <h3 className="font-semibold flex items-center gap-1.5">
                <FlaskConical className="w-4 h-4 text-sky-500" />
                Material, Thermal &amp; Chemical Stress Parameters
              </h3>
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <label className="space-y-1">
                  <span className="text-slate-500">Conductor Alloy</span>
                  <select
                    value={chemInput.conductorId}
                    onChange={(e) => setChemInput({ ...chemInput, conductorId: e.target.value })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {Object.values(CONDUCTOR_MATERIALS).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.formula} — {c.name.split('(')[0].trim()}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Dielectric Substrate</span>
                  <select
                    value={chemInput.dielectricId}
                    onChange={(e) => setChemInput({ ...chemInput, dielectricId: e.target.value })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {Object.values(DIELECTRIC_MATERIALS).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.id} ({d.chemistry.slice(0, 18)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Ambient Temp (°C)</span>
                  <input
                    type="number"
                    value={chemInput.tempC}
                    onChange={(e) => setChemInput({ ...chemInput, tempC: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Rel. Humidity (% RH)</span>
                  <input
                    type="number"
                    min={5}
                    max={99}
                    value={chemInput.relHumidityPct}
                    onChange={(e) => setChemInput({ ...chemInput, relHumidityPct: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">DC Bias (V)</span>
                  <input
                    type="number"
                    value={chemInput.biasVolts}
                    onChange={(e) => setChemInput({ ...chemInput, biasVolts: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Trace Spacing (mm)</span>
                  <input
                    type="number"
                    step={0.05}
                    value={chemInput.traceSpacingMm}
                    onChange={(e) => setChemInput({ ...chemInput, traceSpacingMm: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">IMC Aging (hours)</span>
                  <input
                    type="number"
                    value={chemInput.agingHours}
                    onChange={(e) => setChemInput({ ...chemInput, agingHours: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Si Dopant Species</span>
                  <select
                    value={chemInput.dopant}
                    onChange={(e) =>
                      setChemInput({
                        ...chemInput,
                        dopant: e.target.value as ChemicalReliabilityInput['dopant'],
                      })
                    }
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="Phosphorus">Phosphorus (n-type)</option>
                    <option value="Boron">Boron (p-type)</option>
                    <option value="Arsenic">Arsenic (n-type)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Diffusion Temp (°C)</span>
                  <input
                    type="number"
                    value={chemInput.diffusionTempC}
                    onChange={(e) => setChemInput({ ...chemInput, diffusionTempC: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">Diffusion Time (min)</span>
                  <input
                    type="number"
                    value={chemInput.diffusionMinutes}
                    onChange={(e) => setChemInput({ ...chemInput, diffusionMinutes: Number(e.target.value) })}
                    className="w-full px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
              </div>
            </section>

            <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              <h3 className="font-semibold">Live Coupled Physical, Chemical &amp; Electrochemical Telemetry</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono text-[11px]">
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">Conductor Resistivity ρ(T)</div>
                  <div className="font-semibold text-sky-600 dark:text-sky-400">
                    {(chemResult.resistivityOhmM * 1e8).toFixed(4)} µΩ·cm
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Drift vs 20°C: +{chemResult.resistanceDriftPctVs20C.toFixed(2)}%
                  </div>
                </div>
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">RF Skin Depth δ(1 GHz)</div>
                  <div className="font-semibold">{chemResult.skinDepthUmAt1GHz.toFixed(4)} µm</div>
                  <div className="text-[10px] text-slate-500">
                    SPICE 100mm@1A Drop: {chemResult.coupledTraceVoltageDropMv.toFixed(2)} mV
                  </div>
                </div>
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">Djordjevic-Sarkar @ 100 MHz</div>
                  <div className="font-semibold">
                    εr = {chemResult.epsRAt100MHz.toFixed(4)}
                  </div>
                  <div className="text-[10px] text-slate-500">tanδ = {chemResult.tanDeltaAt100MHz.toFixed(5)}</div>
                </div>
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">Peck THB Acceleration (ECM)</div>
                  <div className="font-semibold text-amber-600 dark:text-amber-400">
                    {chemResult.peckAccelerationFactorVs25C50RH.toFixed(2)}×
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Est. ECM MTTF: {chemResult.estimatedEcmMttfHours.toFixed(0)} hr ({chemResult.electricFieldVPerMm.toFixed(1)} V/mm)
                  </div>
                </div>
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">SAC305 Cu₆Sn₅ IMC Diffusion</div>
                  <div className="font-semibold">{chemResult.imcThicknessUm.toFixed(3)} µm</div>
                  <div className="text-[10px] text-slate-500">Risk: {chemResult.imcRiskLevel}</div>
                </div>
                <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <div className="text-[10px] font-sans text-slate-500">Nernst EMF &amp; Fick Diffusion</div>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                    E_cell = {chemResult.nernstGalvanicCellV.toFixed(4)} V
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {chemInput.dopant} xj = {chemResult.junctionDepthUm.toFixed(4)} µm
                  </div>
                </div>
              </div>

              <h4 className="font-semibold pt-2">Verified Physical &amp; Chemical Analytical Checks (5 / 5)</h4>
              <table className="w-full font-mono text-[11px]">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left py-1">Domain</th>
                    <th className="text-left py-1">Property / Equation Verified</th>
                    <th className="text-right py-1">Expected</th>
                    <th className="text-right py-1">Computed</th>
                    <th className="text-right py-1">Err %</th>
                    <th className="text-right py-1">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {matChecks.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-1 font-sans text-sky-600 dark:text-sky-400">{m.domain}</td>
                      <td className="py-1 font-sans font-medium">{m.name}</td>
                      <td className="py-1 text-right">{m.expected}</td>
                      <td className="py-1 text-right">{m.computed}</td>
                      <td className="py-1 text-right">{m.errorPct.toFixed(5)}%</td>
                      <td className="py-1 text-right">
                        <StatusBadge status={m.passed ? 'TEST PASSED' : 'TEST FAILED'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: ENGINEER LAB VALIDATION HARNESS */}
      {subTab === 'lab' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <h3 className="font-semibold flex items-center gap-1.5">
              <Microscope className="w-4 h-4 text-violet-500" />
              Hardware Lab Validation Protocols
            </h3>
            <p className="text-[11px] text-slate-500">
              Select a bench testbench, capture oscilloscope/SMU/VNA measurements, and upload CSV data to compare against VoltForge SPICE.
            </p>
            <div className="space-y-1.5">
              {LAB_TEST_PROTOCOLS.map((proto) => {
                const res = labResults[proto.id];
                const active = proto.id === selectedProto.id;
                return (
                  <button
                    key={proto.id}
                    onClick={() => setSelectedProtoId(proto.id)}
                    className={`w-full text-left p-2.5 border transition-colors ${
                      active
                        ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[11px]">{proto.title}</span>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[10px] text-slate-500">{proto.processDomain}</span>
                      <StatusBadge status={res?.status ?? 'NOT TESTED'} />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-sm">{selectedProto.title}</h3>
                <div className="text-[11px] text-slate-500">
                  Acceptance Criterion: <span className="font-mono text-slate-700 dark:text-slate-300">{selectedProto.acceptanceCriterion}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() =>
                    downloadTextFile(
                      `${selectedProto.id}_template.csv`,
                      buildBlankCsvTemplate(selectedProto),
                      'text/csv;charset=utf-8'
                    )
                  }
                  className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> Blank CSV Template
                </button>
                <button
                  onClick={() =>
                    downloadTextFile(
                      `${selectedProto.id}.cir`,
                      selectedProto.circuitNetlist,
                      'text/plain;charset=utf-8'
                    )
                  }
                  className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] flex items-center gap-1"
                >
                  <FileCode2 className="w-3 h-3" /> Testbench .cir
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
              <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="font-semibold mb-1">Required Bench Instruments</div>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {selectedProto.instruments.map((inst) => (
                    <li key={inst}>{inst}</li>
                  ))}
                </ul>
              </div>
              <div className="p-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <div className="font-semibold mb-1">Engineer Measurement Procedure</div>
                <ol className="list-decimal pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {selectedProto.procedureSteps.map((st) => (
                    <li key={st}>{st}</li>
                  ))}
                </ol>
              </div>
            </div>

            {/* CSV Upload / Paste & Compare */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Import Lab Measurement CSV (<code className="font-mono">{selectedProto.csvHeader}</code>)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-2.5 py-1 bg-violet-600 hover:bg-violet-700 text-white font-medium cursor-pointer flex items-center gap-1 text-[11px]">
                    <Upload className="w-3 h-3" /> Upload Real Lab CSV
                    <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
                  </label>
                  <button
                    onClick={() => handleValidateCsv(false, generateSyntheticDemoCsv(selectedProto))}
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px]"
                    title="Populates synthetic noisy data to test the comparator; marked CROSS-VALIDATED only (never EXPERIMENTALLY VALIDATED)."
                  >
                    Load Synthetic Demo CSV (Non-Lab)
                  </button>
                  <button
                    onClick={() => handleValidateCsv(true)}
                    className="px-2.5 py-1 bg-sky-600 hover:bg-sky-700 text-white font-medium text-[11px]"
                  >
                    Compare Pasted CSV
                  </button>
                </div>
              </div>
              <textarea
                rows={4}
                value={csvInputs[selectedProto.id] ?? ''}
                onChange={(e) => setCsvInputs((prev) => ({ ...prev, [selectedProto.id]: e.target.value }))}
                placeholder={`Paste 2-column CSV (${selectedProto.csvHeader})...`}
                className="w-full p-2 font-mono text-[11px] border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            {/* Plot & Residuals */}
            {labChartSvg && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                <svg
                  viewBox={`0 0 ${labChartSvg.width} ${labChartSvg.height}`}
                  className="w-full h-auto border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <path d={labChartSvg.simPath} fill="none" stroke="#0284c7" strokeWidth="2" />
                  {labChartSvg.comp?.rows.map((r, idx) => (
                    <circle
                      key={idx}
                      cx={labChartSvg.mx(r.x)}
                      cy={labChartSvg.my(r.measured)}
                      r="3.5"
                      fill="#dc2626"
                      stroke="#ffffff"
                      strokeWidth="0.8"
                    />
                  ))}
                  <text x={54} y={18} fontSize="9.5" className="fill-sky-600 dark:fill-sky-400 font-sans">
                    ─ VoltForge SPICE ({selectedProto.yLabel} [{selectedProto.yUnit}])
                  </text>
                  <text x={54} y={30} fontSize="9.5" className="fill-rose-600 font-sans">
                    ● Imported CSV Points
                  </text>
                </svg>

                <div className="border border-slate-200 dark:border-slate-800 p-3 space-y-2 bg-slate-50 dark:bg-slate-950/60">
                  {labResults[selectedProto.id] ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Experimental Residual Summary</span>
                        <StatusBadge status={labResults[selectedProto.id].status} />
                      </div>
                      {labResults[selectedProto.id].errorMsg ? (
                        <div className="text-rose-600">{labResults[selectedProto.id].errorMsg}</div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                          <div>Points: {labResults[selectedProto.id].pointCount}</div>
                          <div>R²: {labResults[selectedProto.id].rSquared.toFixed(5)}</div>
                          <div>RMSE: {labResults[selectedProto.id].rmse.toExponential(3)} {selectedProto.yUnit}</div>
                          <div>Max Err: {labResults[selectedProto.id].maxError.toExponential(3)} {selectedProto.yUnit}</div>
                          <div>MAE: {labResults[selectedProto.id].mae.toExponential(3)}</div>
                          <div>Bias: {labResults[selectedProto.id].meanBias.toExponential(3)}</div>
                        </div>
                      )}
                      {!labResults[selectedProto.id].isRealUserCsv && (
                        <div className="text-[10px] text-amber-700 dark:text-amber-400">
                          Synthetic demo dataset loaded: status capped at CROSS-VALIDATED. Upload real bench CSV to promote to EXPERIMENTALLY VALIDATED and raise Process Lab Score.
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-slate-500">
                      Upload a real CSV file or load the synthetic demo CSV to inspect simulated vs. measured residual statistics.
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: SPICE ACCURACY BENCHMARKS */}
      {subTab === 'benchmarks' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold">Independent Mathematical &amp; Device-Physics Benchmark Matrix</h3>
              <p className="text-[11px] text-slate-500">
                Click any row to inspect independent mathematical derivations, tolerance criteria, and documented solver assumptions.
              </p>
            </div>
            <div className="flex items-center gap-1">
              {(['All', 'Basic', 'Dynamic', 'Semiconductor', 'Advanced'] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCatFilter(cat)}
                  className={`px-2.5 py-1 text-[11px] border ${
                    catFilter === cat
                      ? 'bg-sky-600 text-white border-sky-700 font-medium'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
                <tr>
                  <th className="text-left py-2 px-2">Benchmark</th>
                  <th className="text-left py-2 px-2">Cat</th>
                  <th className="text-right py-2 px-2">Reference</th>
                  <th className="text-right py-2 px-2">Simulated</th>
                  <th className="text-right py-2 px-2">Abs Err</th>
                  <th className="text-right py-2 px-2">% Err</th>
                  <th className="text-right py-2 px-2">RMSE</th>
                  <th className="text-right py-2 px-2">NR Step Δ</th>
                  <th className="text-right py-2 px-2">Iters</th>
                  <th className="text-right py-2 px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBenchmarks.map((b) => {
                  const isExp = expandedBenchId === b.id;
                  return (
                    <React.Fragment key={b.id}>
                      <tr
                        onClick={() => setExpandedBenchId(isExp ? null : b.id)}
                        className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <td className="py-1.5 px-2 font-sans font-medium flex items-center gap-1.5">
                          {isExp ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span>{b.name}</span>
                          <span className="font-mono text-[10px] text-slate-400">{b.analysis}</span>
                        </td>
                        <td className="py-1.5 px-2 font-sans text-slate-500">{b.category}</td>
                        <td className="py-1.5 px-2 text-right">{b.referenceValueStr}</td>
                        <td className="py-1.5 px-2 text-right font-semibold">{b.simulatedValueStr}</td>
                        <td className="py-1.5 px-2 text-right">{b.metrics.absError.toExponential(2)}</td>
                        <td className="py-1.5 px-2 text-right">
                          {b.metrics.pctError !== null ? `${b.metrics.pctError.toFixed(4)}%` : 'N/A (~0)'}
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          {b.metrics.rmse !== null ? b.metrics.rmse.toExponential(2) : '—'}
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-500">{b.metrics.maxResidual.toExponential(1)}</td>
                        <td className="py-1.5 px-2 text-right text-slate-500">{b.metrics.iterations}</td>
                        <td className="py-1.5 px-2 text-right">
                          <StatusBadge status={b.status} />
                        </td>
                      </tr>
                      {isExp && (
                        <tr className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800">
                          <td colSpan={10} className="p-3 font-sans text-[11px] space-y-1.5">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div>
                                <div className="text-[10px] uppercase text-slate-500 font-semibold">Circuit &amp; Derivation</div>
                                <div className="text-slate-700 dark:text-slate-300">{b.description}</div>
                                <div className="font-mono text-[11px] text-sky-700 dark:text-sky-300 mt-1">{b.derivation}</div>
                              </div>
                              <div className="space-y-1">
                                <div>
                                  <span className="font-semibold text-slate-500">Comparison: </span>
                                  <span>{b.comparisonMethod}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-500">Settings: </span>
                                  <span className="font-mono">{b.settingsSummary}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-slate-500">Acceptance: </span>
                                  <span className="font-mono">{b.acceptanceThreshold}</span>
                                </div>
                                <div className="text-amber-700 dark:text-amber-400">
                                  <span className="font-semibold">Scope / Limit: </span>
                                  <span>{b.limitations}</span>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: CONVERGENCE, TOLERANCE & PHYSICAL LAWS */}
      {subTab === 'convergence' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-sky-500" />
                    Timestep Convergence Study: Trapezoidal vs Backward Euler
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {audit.convergenceStudy.circuitName} — Empirical Trap order p = {audit.convergenceStudy.empiricalTrapOrder.toFixed(2)}
                  </p>
                </div>
                <StatusBadge status={audit.convergenceStudy.status} />
              </div>

              <svg
                viewBox={`0 0 ${convSvgData.width} ${convSvgData.height}`}
                className="w-full h-auto border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
              >
                {[-1, -2, -3, -4, -5].map((exp) => {
                  const y = convSvgData.mapY(Math.pow(10, exp));
                  return (
                    <g key={exp}>
                      <line
                        x1={convSvgData.padL}
                        y1={y}
                        x2={convSvgData.width - convSvgData.padR}
                        y2={y}
                        stroke="currentColor"
                        strokeOpacity={0.12}
                        strokeDasharray="3,3"
                      />
                      <text x={convSvgData.padL - 6} y={y + 3} textAnchor="end" fontSize="9" className="fill-slate-500 font-mono">
                        1e{exp}
                      </text>
                    </g>
                  );
                })}
                <path d={convSvgData.bePath} fill="none" stroke="#f59e0b" strokeWidth="2" />
                {convSvgData.pts.map((p) => (
                  <circle
                    key={`be-${p.maxStepLabel}`}
                    cx={convSvgData.mapX(p.maxStepSec)}
                    cy={convSvgData.mapY(p.beRmseV)}
                    r="3.5"
                    fill="#f59e0b"
                  />
                ))}
                <path d={convSvgData.trapPath} fill="none" stroke="#0284c7" strokeWidth="2.2" />
                {convSvgData.pts.map((p) => (
                  <g key={`tr-${p.maxStepLabel}`}>
                    <circle
                      cx={convSvgData.mapX(p.maxStepSec)}
                      cy={convSvgData.mapY(p.trapRmseV)}
                      r="3.5"
                      fill="#0284c7"
                    />
                    <text
                      x={convSvgData.mapX(p.maxStepSec)}
                      y={convSvgData.height - 10}
                      textAnchor="middle"
                      fontSize="9"
                      className="fill-slate-500 font-mono"
                    >
                      {p.maxStepLabel}
                    </text>
                  </g>
                ))}
                <line x1={64} y1={24} x2={82} y2={24} stroke="#f59e0b" strokeWidth="2" />
                <text x={87} y={27} fontSize="9.5" className="fill-slate-600 dark:fill-slate-300 font-sans">
                  Backward Euler O(Δt)
                </text>
                <line x1={210} y1={24} x2={228} y2={24} stroke="#0284c7" strokeWidth="2.2" />
                <text x={233} y={27} fontSize="9.5" className="fill-slate-600 dark:fill-slate-300 font-sans">
                  Trapezoidal O(Δt²)
                </text>
              </svg>

              <table className="w-full font-mono text-[11px]">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left py-1">Max Δt</th>
                    <th className="text-right py-1">Trap RMSE</th>
                    <th className="text-right py-1">Trap Max</th>
                    <th className="text-right py-1">BE RMSE</th>
                    <th className="text-right py-1">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.convergenceStudy.points.map((p) => (
                    <tr key={p.maxStepLabel} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-1">{p.maxStepLabel}</td>
                      <td className="py-1 text-right text-sky-600 dark:text-sky-400 font-semibold">
                        {(p.trapRmseV * 1000).toFixed(4)} mV
                      </td>
                      <td className="py-1 text-right">{(p.trapMaxErrV * 1000).toFixed(4)} mV</td>
                      <td className="py-1 text-right text-amber-600 dark:text-amber-400">
                        {(p.beRmseV * 1000).toFixed(4)} mV
                      </td>
                      <td className="py-1 text-right">{p.trapPts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="space-y-4">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                <h3 className="font-semibold mb-1">Solver Tolerance Sensitivity (RELTOL Sweep on 1N4148 Diode)</h3>
                <p className="text-[11px] text-slate-500 mb-2">
                  Verifies monotonic convergence toward 80-step bisection root as Newton-Raphson RELTOL tightens.
                </p>
                <table className="w-full font-mono text-[11px]">
                  <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left py-1">RELTOL</th>
                      <th className="text-right py-1">Simulated Vd</th>
                      <th className="text-right py-1">|ΔV| Error</th>
                      <th className="text-right py-1">NR Iters</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.toleranceStudy.map((t) => (
                      <tr key={t.reltol} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1">{t.reltol.toExponential(0)}</td>
                        <td className="py-1 text-right">{t.simulatedV.toFixed(9)} V</td>
                        <td className="py-1 text-right text-emerald-600 dark:text-emerald-400">
                          {t.absErrorV.toExponential(2)} V
                        </td>
                        <td className="py-1 text-right">{t.iterations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                <h3 className="font-semibold mb-2">Physical Conservation Audits (KCL, KVL &amp; Energy Balance)</h3>
                <table className="w-full text-[11px]">
                  <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 font-mono">
                    <tr>
                      <th className="text-left py-1">Law Checked</th>
                      <th className="text-right py-1">Expected</th>
                      <th className="text-right py-1">Measured</th>
                      <th className="text-right py-1">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.physicalLaws.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1.5">
                          <div className="font-medium">{p.law}</div>
                          <div className="font-mono text-[10px] text-slate-500">{p.quantityChecked}</div>
                        </td>
                        <td className="py-1.5 text-right font-mono">{p.expected}</td>
                        <td className="py-1.5 text-right font-mono">{p.measured}</td>
                        <td className="py-1.5 text-right">
                          <StatusBadge status={p.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
            <h3 className="font-semibold mb-2">Regression, Singularity &amp; Stiff Numerical Stress Tests</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 font-mono">
                  <tr>
                    <th className="text-left py-1.5">Stress Case</th>
                    <th className="text-left py-1.5">Condition</th>
                    <th className="text-left py-1.5">Observed Behavior</th>
                    <th className="text-right py-1.5">Time</th>
                    <th className="text-right py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.stressTests.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-1.5 font-medium pr-3">{s.name}</td>
                      <td className="py-1.5 text-slate-500 pr-3">{s.condition}</td>
                      <td className="py-1.5 font-mono text-[10.5px] pr-3">{s.observedBehavior}</td>
                      <td className="py-1.5 text-right font-mono">{s.elapsedMs} ms</td>
                      <td className="py-1.5 text-right">
                        <StatusBadge status={s.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: PYTHON CROSS-VALIDATION */}
      {subTab === 'crossval' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">
                Independent Python {PYTHON_CROSS_VALIDATION_RECORD.pythonVersion} Differential Cross-Validation
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Verified by running <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5">python3 {PYTHON_CROSS_VALIDATION_RECORD.scriptPath}</code> implementing pure-Python Gaussian elimination, explicit 4th-order Runge-Kutta (RK4) ODE integration, and 90-step Shockley/Zener bisection independently from VoltForge MNA.
              </p>
            </div>
            <StatusBadge status={PYTHON_CROSS_VALIDATION_RECORD.allCrossValidated ? 'CROSS-VALIDATED' : 'TEST FAILED'} />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
                <tr>
                  <th className="text-left py-2 px-2">Benchmark ID</th>
                  <th className="text-left py-2 px-2">Independent Python Reference Solver</th>
                  <th className="text-right py-2 px-2">Python Reference</th>
                  <th className="text-right py-2 px-2">VoltForge SPICE</th>
                  <th className="text-right py-2 px-2">Delta</th>
                  <th className="text-right py-2 px-2">Tolerance</th>
                  <th className="text-right py-2 px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {PYTHON_CROSS_VALIDATION_RECORD.entries.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-1.5 px-2 font-semibold">{e.id}</td>
                    <td className="py-1.5 px-2 font-sans">{e.method}</td>
                    <td className="py-1.5 px-2 text-right">{e.pythonReference}</td>
                    <td className="py-1.5 px-2 text-right">{e.voltforgeSimulated}</td>
                    <td className="py-1.5 px-2 text-right text-indigo-600 dark:text-indigo-400">
                      {e.difference.toExponential(3)} {e.unit}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-500">{e.tolerance.toExponential(1)}</td>
                    <td className="py-1.5 px-2 text-right">
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div>
                <strong>Honest Verification Scope &amp; Limitations:</strong> {PYTHON_CROSS_VALIDATION_RECORD.environmentNote}
              </div>
              <div>
                Statuses remain strictly <code className="font-mono">TEST PASSED</code>, <code className="font-mono">NUMERICALLY CONVERGED</code>, or <code className="font-mono">CROSS-VALIDATED</code> until the engineer uploads real measured hardware CSVs in the <strong>Engineer Lab Validation</strong> tab.
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 6: MULTI-PHYSICS & MANDATORY DEVELOPMENT PROGRESS REGISTRY */}
      {subTab === 'registry' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <section className="xl:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
              <h3 className="font-semibold mb-2.5">Live Multi-Physics &amp; SPICE Analytical Benchmark Verification</h3>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-[11px]">
                  <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left py-1.5">Domain</th>
                      <th className="text-left py-1.5">Benchmark</th>
                      <th className="text-right py-1.5">Analytical</th>
                      <th className="text-right py-1.5">Solver</th>
                      <th className="text-right py-1.5">Err %</th>
                      <th className="text-right py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validationRun.circuitResults.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1 text-slate-500">Phase 1–7: SPICE ({c.analysis})</td>
                        <td className="py-1 font-sans font-medium">{c.name}</td>
                        <td className="py-1 text-right">{c.theoretical}</td>
                        <td className="py-1 text-right">{c.simulated}</td>
                        <td className="py-1 text-right">{c.errorPercent.toFixed(4)}%</td>
                        <td className="py-1 text-right">
                          <StatusBadge status={c.passed ? 'TEST PASSED' : 'TEST FAILED'} />
                        </td>
                      </tr>
                    ))}
                    {validationRun.multiPhysicsResults.map((m) => (
                      <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1 text-sky-600 dark:text-sky-400">{m.domain}</td>
                        <td className="py-1 font-sans font-medium">{m.name}</td>
                        <td className="py-1 text-right">{m.expected}</td>
                        <td className="py-1 text-right">{m.measured}</td>
                        <td className="py-1 text-right">{m.errorPct.toFixed(3)}%</td>
                        <td className="py-1 text-right">
                          <StatusBadge status={m.passed ? 'TEST PASSED' : 'TEST FAILED'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col justify-between">
              <div>
                <h3 className="font-semibold mb-1 flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-sky-500" />
                  Phase 17: MNA LU Solver Scaling Profiler
                </h3>
                <p className="text-[11px] text-slate-500 mb-3">
                  Live TypedArray RealMatrix LU factorization latency across N=15 to N=150 coupled ladder nodes.
                </p>
                <table className="w-full font-mono text-[11px]">
                  <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left py-1">Matrix N×N</th>
                      <th className="text-right py-1">Solve Time</th>
                      <th className="text-right py-1">Residual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchPoints.map((pt) => (
                      <tr key={pt.matrixSize} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1.5">
                          {pt.matrixSize} × {pt.matrixSize}
                        </td>
                        <td className="py-1.5 text-right text-sky-600 dark:text-sky-400 font-semibold">
                          {pt.solveMs.toFixed(3)} ms
                        </td>
                        <td className="py-1.5 text-right">{pt.residualInf.toExponential(0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 flex gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Runtime Honesty:</strong> All solvers run deterministically inside browser JS TypedArrays. Native C++/CUDA SuiteSparse KLU &amp; 3D tetrahedral FEM clusters are documented as external architecture scope.
                </div>
              </div>
            </section>
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-semibold">Mandatory Development Progress Registry &amp; LTspice Capability Classification (Phases 1–18)</h3>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Filter Classification:</span>
                <select
                  value={filterClass}
                  onChange={(e) => setFilterClass(Number(e.target.value))}
                  className="px-2 py-1 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                >
                  <option value={0}>All Classifications (1–5)</option>
                  <option value={1}>1. Existing in LTspice</option>
                  <option value={2}>2. Existing but limited</option>
                  <option value={3}>3. External tools / Architecture</option>
                  <option value={4}>4. Not natively integrated</option>
                  <option value={5}>5. New beyond LTspice</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left py-1.5 pr-3">Phase</th>
                    <th className="text-left py-1.5 pr-3">Capability</th>
                    <th className="text-left py-1.5 pr-3">LTspice Classification</th>
                    <th className="text-left py-1.5 pr-3">Status</th>
                    <th className="text-left py-1.5 pr-3">Implemented Scope</th>
                    <th className="text-left py-1.5">Verified Scope / Honest Limitations</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRegistry.map((row) => (
                    <tr key={row.phase} className="border-b border-slate-100 dark:border-slate-800/60 align-top">
                      <td className="py-2 pr-3 font-mono font-semibold whitespace-nowrap">{row.phase}</td>
                      <td className="py-2 pr-3 font-medium">{row.capability}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {LTSPICE_CLASSIFICATION_LABELS[row.ltspiceClassification]}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 font-mono font-semibold border ${
                            row.status === 'VALIDATED'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                              : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{row.implementedScope}</td>
                      <td className="py-2 text-slate-500">
                        <div>{row.validationMethod}</div>
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">Limit: {row.limitations}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
