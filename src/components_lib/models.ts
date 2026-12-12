import { SpiceModelCard } from '../core/types';

export const BUILTIN_SPICE_MODELS: Record<string, SpiceModelCard> = {
  // Diodes
  '1N4148': {
    name: '1N4148',
    type: 'D',
    builtIn: true,
    description: 'High-speed switching silicon diode (100V, 300mA)',
    params: {
      IS: 2.52e-9,
      RS: 0.568,
      N: 1.752,
      CJO: 4e-12,
      VJ: 0.6,
      M: 0.4,
      TT: 5e-9,
      BV: 100,
      IBV: 1e-4,
    },
  },
  '1N4007': {
    name: '1N4007',
    type: 'D',
    builtIn: true,
    description: 'General-purpose silicon rectifier diode (1000V, 1A)',
    params: {
      IS: 7.02e-9,
      RS: 0.034,
      N: 1.8,
      CJO: 2.6e-11,
      VJ: 0.7,
      M: 0.33,
      TT: 5e-6,
      BV: 1000,
      IBV: 5e-6,
    },
  },
  '1N5819': {
    name: '1N5819',
    type: 'D',
    builtIn: true,
    description: 'Schottky barrier rectifier diode (40V, 1A, low Vf)',
    params: {
      IS: 3.17e-5,
      RS: 0.045,
      N: 1.15,
      CJO: 1.1e-10,
      VJ: 0.4,
      M: 0.5,
      TT: 1e-9,
      BV: 40,
      IBV: 1e-3,
    },
  },
  'BZX84C5V1': {
    name: 'BZX84C5V1',
    type: 'D',
    builtIn: true,
    description: '5.1V Zener voltage reference diode',
    params: {
      IS: 1e-11,
      RS: 1.2,
      N: 1.5,
      CJO: 6e-11,
      VJ: 0.75,
      M: 0.33,
      TT: 1e-8,
      BV: 5.1,
      IBV: 5e-3,
    },
  },
  '1N4733A': {
    name: '1N4733A',
    type: 'D',
    builtIn: true,
    description: '5.1V 1W Zener diode',
    params: {
      IS: 2e-11,
      RS: 0.8,
      N: 1.5,
      CJO: 8e-11,
      VJ: 0.75,
      M: 0.33,
      TT: 1e-8,
      BV: 5.1,
      IBV: 1e-2,
    },
  },
  'LED_RED': {
    name: 'LED_RED',
    type: 'D',
    builtIn: true,
    description: 'Standard red AlGaAs LED (Vf ~ 1.85V @ 20mA)',
    params: {
      IS: 1e-18,
      RS: 3.5,
      N: 1.9,
      CJO: 2e-11,
      VJ: 1.8,
      M: 0.33,
      TT: 1e-8,
      BV: 5,
      IBV: 1e-4,
    },
  },
  'LED_GREEN': {
    name: 'LED_GREEN',
    type: 'D',
    builtIn: true,
    description: 'Standard green GaP/InGaN LED (Vf ~ 2.2V @ 20mA)',
    params: {
      IS: 1e-20,
      RS: 4.0,
      N: 2.0,
      CJO: 2e-11,
      VJ: 2.1,
      M: 0.33,
      TT: 1e-8,
      BV: 5,
      IBV: 1e-4,
    },
  },

  // NPN BJTs
  '2N2222': {
    name: '2N2222',
    type: 'NPN',
    builtIn: true,
    description: 'General-purpose small-signal NPN switching/amplifier transistor',
    params: {
      IS: 1.434e-14,
      BF: 255.9,
      BR: 6.09,
      NF: 1.0,
      NR: 1.0,
      VAF: 74.03,
      IKF: 0.2847,
      RB: 10,
      RC: 1,
      RE: 0.2,
      CJE: 22e-12,
      CJC: 7.3e-12,
      TF: 4.1e-10,
    },
  },
  '2N3904': {
    name: '2N3904',
    type: 'NPN',
    builtIn: true,
    description: 'Popular NPN general-purpose amplifier transistor (40V, 200mA)',
    params: {
      IS: 6.734e-15,
      BF: 300,
      BR: 4.0,
      NF: 1.0,
      NR: 1.0,
      VAF: 74.0,
      IKF: 0.15,
      RB: 10,
      RC: 1,
      RE: 0.3,
      CJE: 4.5e-12,
      CJC: 3.6e-12,
      TF: 3.0e-10,
    },
  },
  'BC547B': {
    name: 'BC547B',
    type: 'NPN',
    builtIn: true,
    description: 'High-gain NPN audio/general transistor (45V, 100mA)',
    params: {
      IS: 2.39e-14,
      BF: 340,
      BR: 5.0,
      NF: 1.0,
      NR: 1.0,
      VAF: 63.0,
      IKF: 0.12,
      RB: 8,
      RC: 1.2,
      RE: 0.25,
      CJE: 11e-12,
      CJC: 4.5e-12,
      TF: 4.0e-10,
    },
  },

  // PNP BJTs
  '2N3906': {
    name: '2N3906',
    type: 'PNP',
    builtIn: true,
    description: 'Complementary PNP general-purpose transistor (-40V, 200mA)',
    params: {
      IS: 1.41e-15,
      BF: 200,
      BR: 4.0,
      NF: 1.0,
      NR: 1.0,
      VAF: 45.0,
      IKF: 0.15,
      RB: 10,
      RC: 1,
      RE: 0.3,
      CJE: 10e-12,
      CJC: 4.5e-12,
      TF: 4.5e-10,
    },
  },
  '2N2907': {
    name: '2N2907',
    type: 'PNP',
    builtIn: true,
    description: 'General-purpose PNP switching transistor (-60V, 600mA)',
    params: {
      IS: 6.5e-15,
      BF: 230,
      BR: 5.0,
      NF: 1.0,
      NR: 1.0,
      VAF: 65.0,
      IKF: 0.25,
      RB: 10,
      RC: 1,
      RE: 0.2,
      CJE: 19e-12,
      CJC: 8e-12,
      TF: 5.0e-10,
    },
  },

  // NMOS
  '2N7000': {
    name: '2N7000',
    type: 'NMOS',
    builtIn: true,
    description: 'Small-signal N-channel enhancement MOSFET (60V, 200mA)',
    params: {
      VTO: 2.1,
      KP: 0.18,
      LAMBDA: 0.02,
      RD: 0.8,
      RS: 0.4,
      CGS: 20e-12,
      CGD: 5e-12,
      CDS: 10e-12,
      W: 1,
      L: 1,
    },
  },
  'IRF540N': {
    name: 'IRF540N',
    type: 'NMOS',
    builtIn: true,
    description: 'Power N-channel HEXFET MOSFET (100V, 33A, Rds(on) ~ 44mΩ)',
    params: {
      VTO: 3.0,
      KP: 12.0,
      LAMBDA: 0.015,
      RD: 0.02,
      RS: 0.02,
      CGS: 1.2e-9,
      CGD: 2.5e-10,
      CDS: 3.5e-10,
      W: 1,
      L: 1,
    },
  },
  'NMOS_STD': {
    name: 'NMOS_STD',
    type: 'NMOS',
    builtIn: true,
    description: 'Generic analog N-channel MOSFET (Vto=0.7V, Kp=200u)',
    params: {
      VTO: 0.7,
      KP: 2e-4,
      LAMBDA: 0.04,
      RD: 0,
      RS: 0,
      CGS: 5e-13,
      CGD: 1e-13,
      CDS: 2e-13,
      W: 10,
      L: 1,
    },
  },

  // PMOS
  'BS250': {
    name: 'BS250',
    type: 'PMOS',
    builtIn: true,
    description: 'Small-signal P-channel enhancement MOSFET (-45V, -180mA)',
    params: {
      VTO: -2.2,
      KP: 0.09,
      LAMBDA: 0.025,
      RD: 1.5,
      RS: 0.8,
      CGS: 25e-12,
      CGD: 8e-12,
      CDS: 12e-12,
      W: 1,
      L: 1,
    },
  },
  'IRF9540N': {
    name: 'IRF9540N',
    type: 'PMOS',
    builtIn: true,
    description: 'Power P-channel MOSFET (-100V, -23A)',
    params: {
      VTO: -3.2,
      KP: 6.5,
      LAMBDA: 0.015,
      RD: 0.05,
      RS: 0.05,
      CGS: 1.0e-9,
      CGD: 3.0e-10,
      CDS: 3.0e-10,
      W: 1,
      L: 1,
    },
  },

  // JFETs
  '2N5457': {
    name: '2N5457',
    type: 'NJF',
    builtIn: true,
    description: 'General-purpose N-channel JFET amplifier',
    params: {
      VTO: -1.5,
      BETA: 1.1e-3,
      LAMBDA: 0.015,
      IS: 1e-14,
      CGS: 4e-12,
      CGD: 2e-12,
    },
  },
  '2N5460': {
    name: '2N5460',
    type: 'PJF',
    builtIn: true,
    description: 'General-purpose P-channel JFET amplifier',
    params: {
      VTO: -2.0,
      BETA: 0.75e-3,
      LAMBDA: 0.02,
      IS: 1e-14,
      CGS: 5e-12,
      CGD: 2.5e-12,
    },
  },

  // Switches
  'SW_STD': {
    name: 'SW_STD',
    type: 'SW',
    builtIn: true,
    description: 'Voltage-controlled switch (Vt=2.5V, Ron=0.1Ω, Roff=10MΩ)',
    params: {
      VT: 2.5,
      VH: 0.2,
      RON: 0.1,
      ROFF: 1e7,
    },
  },

  // Op-Amps
  'OPAMP_IDEAL': {
    name: 'OPAMP_IDEAL',
    type: 'OPAMP',
    builtIn: true,
    description: 'Universal Op-Amp (Aol=100k, GBW=10MHz, ±15V rails)',
    params: {
      AOL: 1e5,
      GBW: 10e6,
      ROUT: 50,
      RIN: 1e9,
      VHIGH: 15,
      VLOW: -15,
    },
  },
  'LM358': {
    name: 'LM358',
    type: 'OPAMP',
    builtIn: true,
    description: 'Dual general-purpose Op-Amp (Aol=100k, GBW=1MHz)',
    params: {
      AOL: 1e5,
      GBW: 1e6,
      ROUT: 75,
      RIN: 2e6,
      VHIGH: 13.5,
      VLOW: -13.5,
    },
  },
  'TL072': {
    name: 'TL072',
    type: 'OPAMP',
    builtIn: true,
    description: 'Low-noise JFET-input Op-Amp (Aol=200k, GBW=3MHz)',
    params: {
      AOL: 2e5,
      GBW: 3e6,
      ROUT: 40,
      RIN: 1e12,
      VHIGH: 14.0,
      VLOW: -14.0,
    },
  },
  'COMP_STD': {
    name: 'COMP_STD',
    type: 'OPAMP',
    builtIn: true,
    description: 'Fast rail-to-rail analog comparator (0V to 5V)',
    params: {
      AOL: 5e5,
      GBW: 50e6,
      ROUT: 20,
      RIN: 1e8,
      VHIGH: 5.0,
      VLOW: 0.0,
    },
  },
};

export function parseSpiceModelCard(line: string): SpiceModelCard | null {
  const trimmed = line.trim();
  const match = trimmed.match(/^\.model\s+(\S+)\s+([a-zA-Z]+)\s*(?:\((.*)\)|(.*))$/i);
  if (!match) return null;

  const name = match[1];
  const rawType = match[2].toUpperCase();
  const body = (match[3] ?? match[4] ?? '').trim();

  const validTypes = new Set(['D', 'NPN', 'PNP', 'NMOS', 'PMOS', 'NJF', 'PJF', 'SW', 'VSWITCH', 'OPAMP']);
  if (!validTypes.has(rawType)) return null;

  const normalizedType = (rawType === 'VSWITCH' ? 'SW' : rawType) as SpiceModelCard['type'];
  const params: Record<string, number> = {};

  // Match KEY=VALUE tokens
  const kvRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([^\s,)]+)/g;
  let kvMatch: RegExpExecArray | null;
  while ((kvMatch = kvRegex.exec(body)) !== null) {
    const key = kvMatch[1].toUpperCase();
    const valStr = kvMatch[2];
    const parsed = parseSpiceNumSimple(valStr);
    if (Number.isFinite(parsed)) {
      params[key] = parsed;
    }
  }

  return {
    name,
    type: normalizedType,
    params,
    rawLine: trimmed,
    builtIn: false,
  };
}

function parseSpiceNumSimple(str: string): number {
  const m = str.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/);
  if (!m) return NaN;
  const v = parseFloat(m[1]);
  const s = m[2].toLowerCase();
  if (!s) return v;
  if (s.startsWith('meg')) return v * 1e6;
  const map: Record<string, number> = { t: 1e12, g: 1e9, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };
  return s[0] in map ? v * map[s[0]] : v;
}
