export type GridPoint = {
  x: number;
  y: number;
};

export type ComponentCategory =
  | 'Passive'
  | 'Sources'
  | 'Semiconductors'
  | 'Analog & Logic'
  | 'Controlled & Behavioral'
  | 'Schematic';

export type ComponentKind =
  | 'R'
  | 'C'
  | 'L'
  | 'XFMR'
  | 'V'
  | 'I'
  | 'D'
  | 'DZ'
  | 'LED'
  | 'QN'
  | 'QP'
  | 'MN'
  | 'MP'
  | 'NJF'
  | 'PJF'
  | 'OPAMP'
  | 'COMP'
  | 'SW'
  | 'E'
  | 'G'
  | 'F'
  | 'H'
  | 'B'
  | 'GND'
  | 'LABEL';

export interface PinDefinition {
  name: string;
  label: string;
  /** Offset in grid units (1 grid unit = 16px) relative to component origin (0,0) before rotation/mirror */
  dx: number;
  dy: number;
}

export interface ComponentDefinition {
  kind: ComponentKind;
  name: string;
  prefix: string;
  category: ComponentCategory;
  description: string;
  pins: PinDefinition[];
  defaultValue: string;
  defaultModel?: string;
  availableModels?: string[];
  unitHint?: string;
  spicePrefix: string;
}

export interface SourceWaveformConfig {
  mode: 'DC' | 'SINE' | 'PULSE' | 'EXP' | 'PWL';
  dcValue: string;
  acMag?: string;
  acPhase?: string;
  // SINE
  sineOffset?: string;
  sineAmp?: string;
  sineFreq?: string;
  sineDelay?: string;
  sineTheta?: string;
  sinePhi?: string;
  // PULSE
  pulseV1?: string;
  pulseV2?: string;
  pulseTd?: string;
  pulseTr?: string;
  pulseTf?: string;
  pulseTon?: string;
  pulseTperiod?: string;
  // EXP
  expV1?: string;
  expV2?: string;
  expTd1?: string;
  expTau1?: string;
  expTd2?: string;
  expTau2?: string;
  // PWL
  pwlPoints?: string; // e.g. "0 0 1m 5 2m 5 3m 0"
}

export interface PlacedComponent {
  id: string;
  kind: ComponentKind;
  ref: string; // e.g., R1, V1, Q1
  value: string; // e.g., 10k, 5, 1N4148, SINE(0 5 1k)
  x: number; // in grid coordinates (integer)
  y: number; // in grid coordinates (integer)
  rotation: 0 | 90 | 180 | 270;
  mirrored: boolean;
  model?: string;
  params?: Record<string, string>;
  sourceConfig?: SourceWaveformConfig;
  labelName?: string; // for LABEL kind
}

export interface WireSegment {
  id: string;
  x1: number; // grid coords
  y1: number;
  x2: number;
  y2: number;
}

export interface SchematicText {
  id: string;
  x: number;
  y: number;
  text: string;
  type: 'directive' | 'comment';
}

export interface SchematicDocument {
  id: string;
  name: string;
  components: PlacedComponent[];
  wires: WireSegment[];
  texts: SchematicText[];
  customModels: string[]; // raw .model / .subckt lines attached to sheet
}

export type EditorTool =
  | 'select'
  | 'wire'
  | 'move'
  | 'delete'
  | 'probe'
  | 'label'
  | 'directive'
  | 'comment'
  | 'pan'
  | 'place';

export type DiagnosticSeverity = 'info' | 'warning' | 'error';

export interface DiagnosticMessage {
  id: string;
  severity: DiagnosticSeverity;
  source: 'connectivity' | 'netlist' | 'parser' | 'solver' | 'model';
  message: string;
  detail?: string;
  ref?: string;
}

export interface NetInfo {
  name: string;
  nodeNumber: number;
  isGround: boolean;
  pins: Array<{ componentId: string; ref: string; pinName: string; x: number; y: number }>;
  wireIds: string[];
  junctions: GridPoint[];
}

export interface ConnectivityResult {
  nets: NetInfo[];
  junctions: GridPoint[];
  pinNetMap: Record<string, string>; // key: `${componentId}:${pinName}` -> netName
  wireNetMap: Record<string, string>; // wireId -> netName
  diagnostics: DiagnosticMessage[];
}

export type AnalysisType = 'op' | 'dc' | 'ac' | 'tran';

export interface SimulationConfig {
  analysis: AnalysisType;
  // .tran
  tranStep: string;
  tranStop: string;
  tranStart: string;
  tranMaxStep: string;
  tranUic: boolean;
  // .ac
  acSweep: 'dec' | 'oct' | 'lin';
  acPoints: number;
  acStartFreq: string;
  acStopFreq: string;
  // .dc
  dcSource: string;
  dcStart: string;
  dcStop: string;
  dcStep: string;
  dcSource2?: string;
  dcStart2?: string;
  dcStop2?: string;
  dcStep2?: string;
  // .step / .temp
  stepEnabled: boolean;
  stepTarget: string; // e.g. "param Rload" or "temp"
  stepStart: string;
  stepStop: string;
  stepIncrement: string;
  tempCelsius: number;
}

export interface ComplexNumber {
  re: number;
  im: number;
}

export interface SimulationStepData {
  stepIndex: number;
  stepLabel: string;
  stepValue?: number;
  /** X-axis array: time (s) for tran, freq (Hz) for ac, sweep var for dc, [0] for op */
  xValues: number[];
  /** Real scalar traces (tran, dc, op) */
  nodeVoltages: Record<string, number[]>;
  branchCurrents: Record<string, number[]>;
  /** Complex traces for AC analysis */
  acNodeVoltages?: Record<string, ComplexNumber[]>;
  acBranchCurrents?: Record<string, ComplexNumber[]>;
  /** DC Operating point summary */
  opVoltages: Record<string, number>;
  opCurrents: Record<string, number>;
}

export interface SimulationResult {
  success: boolean;
  analysis: AnalysisType;
  xLabel: string;
  xUnit: string;
  steps: SimulationStepData[];
  availableVoltages: string[];
  availableCurrents: string[];
  logs: string[];
  diagnostics: DiagnosticMessage[];
  elapsedMs: number;
  stats: {
    nodes: number;
    elements: number;
    iterations: number;
    timepoints: number;
    maxResidual?: number;
  };
}

export interface WaveformTrace {
  id: string;
  expression: string;
  color: string;
  paneIndex: number;
  visible: boolean;
  unit?: string;
}

export interface SpiceModelCard {
  name: string;
  type: 'D' | 'NPN' | 'PNP' | 'NMOS' | 'PMOS' | 'NJF' | 'PJF' | 'SW' | 'OPAMP';
  params: Record<string, number>;
  rawLine?: string;
  builtIn?: boolean;
  description?: string;
}

export interface AppPreferences {
  theme: 'light' | 'dark';
  gridSize: number; // default 16
  showGrid: boolean;
  showPinDots: boolean;
  showOpLabels: boolean;
  reltol: number;
  abstol: number;
  vntol: number;
  gmin: number;
  maxIterations: number;
  integrationMethod: 'trapezoidal' | 'backward_euler';
}
