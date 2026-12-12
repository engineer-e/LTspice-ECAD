import { ComponentDefinition, ComponentKind, GridPoint, PlacedComponent } from '../core/types';

export const COMPONENT_CATALOG: Record<ComponentKind, ComponentDefinition> = {
  R: {
    kind: 'R',
    name: 'Resistor',
    prefix: 'R',
    spicePrefix: 'R',
    category: 'Passive',
    description: 'Linear two-terminal resistor (Ohm). Supports temp coefficients and power calculation.',
    pins: [
      { name: '1', label: '1', dx: 0, dy: -2 },
      { name: '2', label: '2', dx: 0, dy: 2 },
    ],
    defaultValue: '1k',
    unitHint: 'Ω',
  },
  C: {
    kind: 'C',
    name: 'Capacitor',
    prefix: 'C',
    spicePrefix: 'C',
    category: 'Passive',
    description: 'Linear two-terminal capacitor (Farad). Supports initial condition IC=V0.',
    pins: [
      { name: '1', label: '+', dx: 0, dy: -2 },
      { name: '2', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: '1u',
    unitHint: 'F',
  },
  L: {
    kind: 'L',
    name: 'Inductor',
    prefix: 'L',
    spicePrefix: 'L',
    category: 'Passive',
    description: 'Linear two-terminal inductor (Henry). Supports initial current IC=I0.',
    pins: [
      { name: '1', label: '1', dx: 0, dy: -2 },
      { name: '2', label: '2', dx: 0, dy: 2 },
    ],
    defaultValue: '1m',
    unitHint: 'H',
  },
  XFMR: {
    kind: 'XFMR',
    name: 'Transformer',
    prefix: 'T',
    spicePrefix: 'K',
    category: 'Passive',
    description: 'Ideal/coupled two-winding transformer with turns ratio Np:Ns and magnetizing inductance.',
    pins: [
      { name: 'p1', label: 'P+', dx: -2, dy: -2 },
      { name: 'p2', label: 'P-', dx: -2, dy: 2 },
      { name: 's1', label: 'S+', dx: 2, dy: -2 },
      { name: 's2', label: 'S-', dx: 2, dy: 2 },
    ],
    defaultValue: '1:1',
    unitHint: 'Ratio',
  },
  V: {
    kind: 'V',
    name: 'Voltage Source',
    prefix: 'V',
    spicePrefix: 'V',
    category: 'Sources',
    description: 'Independent voltage source supporting DC, AC small-signal, SINE, PULSE, EXP, and PWL.',
    pins: [
      { name: 'p', label: '+', dx: 0, dy: -2 },
      { name: 'n', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: '5',
    unitHint: 'V',
  },
  I: {
    kind: 'I',
    name: 'Current Source',
    prefix: 'I',
    spicePrefix: 'I',
    category: 'Sources',
    description: 'Independent current source supporting DC, AC, SINE, PULSE, EXP, and PWL.',
    pins: [
      { name: 'p', label: '+', dx: 0, dy: -2 },
      { name: 'n', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: '1m',
    unitHint: 'A',
  },
  D: {
    kind: 'D',
    name: 'Diode',
    prefix: 'D',
    spicePrefix: 'D',
    category: 'Semiconductors',
    description: 'PN junction or Schottky diode with Shockley exponential I-V, Rs, junction capacitance, and breakdown.',
    pins: [
      { name: 'A', label: 'A', dx: 0, dy: -2 },
      { name: 'K', label: 'K', dx: 0, dy: 2 },
    ],
    defaultValue: '1N4148',
    defaultModel: '1N4148',
    availableModels: ['1N4148', '1N4007', '1N5819'],
  },
  DZ: {
    kind: 'DZ',
    name: 'Zener Diode',
    prefix: 'D',
    spicePrefix: 'D',
    category: 'Semiconductors',
    description: 'Voltage-reference Zener diode with modeled reverse avalanche breakdown.',
    pins: [
      { name: 'K', label: 'K', dx: 0, dy: -2 },
      { name: 'A', label: 'A', dx: 0, dy: 2 },
    ],
    defaultValue: 'BZX84C5V1',
    defaultModel: 'BZX84C5V1',
    availableModels: ['BZX84C5V1', '1N4733A'],
  },
  LED: {
    kind: 'LED',
    name: 'LED',
    prefix: 'D',
    spicePrefix: 'D',
    category: 'Semiconductors',
    description: 'Light-emitting diode with realistic forward turn-on threshold and series resistance.',
    pins: [
      { name: 'A', label: 'A', dx: 0, dy: -2 },
      { name: 'K', label: 'K', dx: 0, dy: 2 },
    ],
    defaultValue: 'LED_RED',
    defaultModel: 'LED_RED',
    availableModels: ['LED_RED', 'LED_GREEN'],
  },
  QN: {
    kind: 'QN',
    name: 'NPN BJT',
    prefix: 'Q',
    spicePrefix: 'Q',
    category: 'Semiconductors',
    description: 'NPN bipolar junction transistor (Gummel-Poon / Ebers-Moll with Early voltage & capacitances).',
    pins: [
      { name: 'C', label: 'C', dx: 2, dy: -2 },
      { name: 'B', label: 'B', dx: -2, dy: 0 },
      { name: 'E', label: 'E', dx: 2, dy: 2 },
    ],
    defaultValue: '2N2222',
    defaultModel: '2N2222',
    availableModels: ['2N2222', '2N3904', 'BC547B'],
  },
  QP: {
    kind: 'QP',
    name: 'PNP BJT',
    prefix: 'Q',
    spicePrefix: 'Q',
    category: 'Semiconductors',
    description: 'PNP bipolar junction transistor (Gummel-Poon / Ebers-Moll with Early voltage & capacitances).',
    pins: [
      { name: 'E', label: 'E', dx: 2, dy: -2 },
      { name: 'B', label: 'B', dx: -2, dy: 0 },
      { name: 'C', label: 'C', dx: 2, dy: 2 },
    ],
    defaultValue: '2N3906',
    defaultModel: '2N3906',
    availableModels: ['2N3906', '2N2907'],
  },
  MN: {
    kind: 'MN',
    name: 'NMOS Transistor',
    prefix: 'M',
    spicePrefix: 'M',
    category: 'Semiconductors',
    description: 'N-channel enhancement MOSFET (Level-1 Shichman-Hodges with channel-length modulation & Cgs/Cgd).',
    pins: [
      { name: 'D', label: 'D', dx: 2, dy: -2 },
      { name: 'G', label: 'G', dx: -2, dy: 0 },
      { name: 'S', label: 'S', dx: 2, dy: 2 },
    ],
    defaultValue: '2N7000',
    defaultModel: '2N7000',
    availableModels: ['2N7000', 'IRF540N', 'NMOS_STD'],
  },
  MP: {
    kind: 'MP',
    name: 'PMOS Transistor',
    prefix: 'M',
    spicePrefix: 'M',
    category: 'Semiconductors',
    description: 'P-channel enhancement MOSFET (Level-1 Shichman-Hodges with channel-length modulation & Cgs/Cgd).',
    pins: [
      { name: 'S', label: 'S', dx: 2, dy: -2 },
      { name: 'G', label: 'G', dx: -2, dy: 0 },
      { name: 'D', label: 'D', dx: 2, dy: 2 },
    ],
    defaultValue: 'BS250',
    defaultModel: 'BS250',
    availableModels: ['BS250', 'IRF9540N'],
  },
  NJF: {
    kind: 'NJF',
    name: 'N-Channel JFET',
    prefix: 'J',
    spicePrefix: 'J',
    category: 'Semiconductors',
    description: 'N-channel junction field-effect transistor.',
    pins: [
      { name: 'D', label: 'D', dx: 2, dy: -2 },
      { name: 'G', label: 'G', dx: -2, dy: 0 },
      { name: 'S', label: 'S', dx: 2, dy: 2 },
    ],
    defaultValue: '2N5457',
    defaultModel: '2N5457',
    availableModels: ['2N5457'],
  },
  PJF: {
    kind: 'PJF',
    name: 'P-Channel JFET',
    prefix: 'J',
    spicePrefix: 'J',
    category: 'Semiconductors',
    description: 'P-channel junction field-effect transistor.',
    pins: [
      { name: 'S', label: 'S', dx: 2, dy: -2 },
      { name: 'G', label: 'G', dx: -2, dy: 0 },
      { name: 'D', label: 'D', dx: 2, dy: 2 },
    ],
    defaultValue: '2N5460',
    defaultModel: '2N5460',
    availableModels: ['2N5460'],
  },
  OPAMP: {
    kind: 'OPAMP',
    name: 'Operational Amplifier',
    prefix: 'U',
    spicePrefix: 'X',
    category: 'Analog & Logic',
    description: 'Single-pole GBW operational amplifier with finite input/output impedance and smooth rail saturation.',
    pins: [
      { name: 'INP', label: '+', dx: -3, dy: -1 },
      { name: 'INN', label: '-', dx: -3, dy: 1 },
      { name: 'OUT', label: 'OUT', dx: 3, dy: 0 },
    ],
    defaultValue: 'OPAMP_IDEAL',
    defaultModel: 'OPAMP_IDEAL',
    availableModels: ['OPAMP_IDEAL', 'LM358', 'TL072'],
  },
  COMP: {
    kind: 'COMP',
    name: 'Analog Comparator',
    prefix: 'U',
    spicePrefix: 'X',
    category: 'Analog & Logic',
    description: 'High-speed comparator with smooth rail-to-rail output swing (0V to 5V default).',
    pins: [
      { name: 'INP', label: '+', dx: -3, dy: -1 },
      { name: 'INN', label: '-', dx: -3, dy: 1 },
      { name: 'OUT', label: 'OUT', dx: 3, dy: 0 },
    ],
    defaultValue: 'COMP_STD',
    defaultModel: 'COMP_STD',
    availableModels: ['COMP_STD'],
  },
  SW: {
    kind: 'SW',
    name: 'Voltage-Controlled Switch',
    prefix: 'S',
    spicePrefix: 'S',
    category: 'Analog & Logic',
    description: 'Four-terminal switch controlled by differential voltage across control pins.',
    pins: [
      { name: '1', label: '1', dx: 2, dy: -2 },
      { name: '2', label: '2', dx: 2, dy: 2 },
      { name: 'cp', label: 'C+', dx: -2, dy: -2 },
      { name: 'cn', label: 'C-', dx: -2, dy: 2 },
    ],
    defaultValue: 'SW_STD',
    defaultModel: 'SW_STD',
    availableModels: ['SW_STD'],
  },
  E: {
    kind: 'E',
    name: 'VCVS (E-Source)',
    prefix: 'E',
    spicePrefix: 'E',
    category: 'Controlled & Behavioral',
    description: 'Voltage-controlled voltage source: Vout = Gain * V(c+, c-).',
    pins: [
      { name: 'p', label: '+', dx: 2, dy: -2 },
      { name: 'n', label: '-', dx: 2, dy: 2 },
      { name: 'cp', label: 'C+', dx: -2, dy: -2 },
      { name: 'cn', label: 'C-', dx: -2, dy: 2 },
    ],
    defaultValue: '10',
    unitHint: 'V/V',
  },
  G: {
    kind: 'G',
    name: 'VCCS (G-Source)',
    prefix: 'G',
    spicePrefix: 'G',
    category: 'Controlled & Behavioral',
    description: 'Voltage-controlled current source: Iout = Gm * V(c+, c-).',
    pins: [
      { name: 'p', label: '+', dx: 2, dy: -2 },
      { name: 'n', label: '-', dx: 2, dy: 2 },
      { name: 'cp', label: 'C+', dx: -2, dy: -2 },
      { name: 'cn', label: 'C-', dx: -2, dy: 2 },
    ],
    defaultValue: '1m',
    unitHint: 'A/V',
  },
  F: {
    kind: 'F',
    name: 'CCCS (F-Source)',
    prefix: 'F',
    spicePrefix: 'F',
    category: 'Controlled & Behavioral',
    description: 'Current-controlled current source: Value = "Vctrl Gain" (e.g., V1 2).',
    pins: [
      { name: 'p', label: '+', dx: 0, dy: -2 },
      { name: 'n', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: 'V1 1',
  },
  H: {
    kind: 'H',
    name: 'CCVS (H-Source)',
    prefix: 'H',
    spicePrefix: 'H',
    category: 'Controlled & Behavioral',
    description: 'Current-controlled voltage source: Value = "Vctrl Rm" (e.g., V1 1k).',
    pins: [
      { name: 'p', label: '+', dx: 0, dy: -2 },
      { name: 'n', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: 'V1 1k',
  },
  B: {
    kind: 'B',
    name: 'Behavioral Voltage (B)',
    prefix: 'B',
    spicePrefix: 'B',
    category: 'Controlled & Behavioral',
    description: 'Arbitrary behavioral voltage source: e.g., V=V(in)*2 or V=sin(2*pi*1k*time).',
    pins: [
      { name: 'p', label: '+', dx: 0, dy: -2 },
      { name: 'n', label: '-', dx: 0, dy: 2 },
    ],
    defaultValue: 'V=V(in)*2',
  },
  GND: {
    kind: 'GND',
    name: 'Ground (Node 0)',
    prefix: 'GND',
    spicePrefix: '0',
    category: 'Schematic',
    description: 'Global reference node 0V required for every SPICE circuit.',
    pins: [{ name: 'gnd', label: '0', dx: 0, dy: 0 }],
    defaultValue: '0',
  },
  LABEL: {
    kind: 'LABEL',
    name: 'Net Label',
    prefix: 'NET',
    spicePrefix: '',
    category: 'Schematic',
    description: 'Assigns a global net name (e.g., in, out, vcc) to connect nodes across the sheet.',
    pins: [{ name: 'pin', label: 'NET', dx: 0, dy: 0 }],
    defaultValue: 'out',
  },
};

export const COMPONENT_LIST: ComponentDefinition[] = Object.values(COMPONENT_CATALOG);

/** Transform local pin offset (dx, dy) using component rotation (0, 90, 180, 270) and mirror */
export function transformPinOffset(
  dx: number,
  dy: number,
  rotation: 0 | 90 | 180 | 270,
  mirrored: boolean
): GridPoint {
  const mx = mirrored ? -dx : dx;
  const my = dy;
  switch (rotation) {
    case 0:
      return { x: mx, y: my };
    case 90:
      return { x: -my, y: mx };
    case 180:
      return { x: -mx, y: -my };
    case 270:
      return { x: my, y: -mx };
  }
}

export function getComponentPinsWorld(comp: PlacedComponent): Array<{
  pinName: string;
  label: string;
  x: number;
  y: number;
}> {
  const def = COMPONENT_CATALOG[comp.kind];
  if (!def) return [];
  return def.pins.map((p) => {
    const off = transformPinOffset(p.dx, p.dy, comp.rotation, comp.mirrored);
    return {
      pinName: p.name,
      label: p.label,
      x: comp.x + off.x,
      y: comp.y + off.y,
    };
  });
}

export function getNextRefDesignator(kind: ComponentKind, existing: PlacedComponent[]): string {
  const def = COMPONENT_CATALOG[kind];
  const prefix = def.prefix;
  if (kind === 'GND') return 'GND';
  if (kind === 'LABEL') return 'NET';
  let maxNum = 0;
  for (const c of existing) {
    if (c.ref.startsWith(prefix)) {
      const rest = c.ref.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        maxNum = Math.max(maxNum, parseInt(rest, 10));
      }
    }
  }
  return `${prefix}${maxNum + 1}`;
}
