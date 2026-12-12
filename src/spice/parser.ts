import { BUILTIN_SPICE_MODELS, parseSpiceModelCard } from '../components_lib/models';
import { parseEngineeringValue } from '../core/units';
import { DiagnosticMessage, SpiceModelCard } from '../core/types';
import { evaluateMathExpression, parseSourceSpec, ParsedSourceSpec } from './sources';

export type SpiceElement =
  | { kind: 'R'; ref: string; n1: string; n2: string; value: number }
  | { kind: 'C'; ref: string; n1: string; n2: string; value: number; ic?: number }
  | { kind: 'L'; ref: string; n1: string; n2: string; value: number; ic?: number }
  | { kind: 'V'; ref: string; n1: string; n2: string; spec: ParsedSourceSpec }
  | { kind: 'I'; ref: string; n1: string; n2: string; spec: ParsedSourceSpec }
  | { kind: 'D'; ref: string; n1: string; n2: string; model: string }
  | { kind: 'Q'; ref: string; nc: string; nb: string; ne: string; model: string; polarity: 'NPN' | 'PNP' }
  | {
      kind: 'M';
      ref: string;
      nd: string;
      ng: string;
      ns: string;
      nb: string;
      model: string;
      polarity: 'NMOS' | 'PMOS';
      w?: number;
      l?: number;
    }
  | { kind: 'J'; ref: string; nd: string; ng: string; ns: string; model: string; polarity: 'NJF' | 'PJF' }
  | { kind: 'E'; ref: string; n1: string; n2: string; nc1: string; nc2: string; gain: number }
  | { kind: 'G'; ref: string; n1: string; n2: string; nc1: string; nc2: string; gm: number }
  | { kind: 'F'; ref: string; n1: string; n2: string; vref: string; gain: number }
  | { kind: 'H'; ref: string; n1: string; n2: string; vref: string; rm: number }
  | { kind: 'B'; ref: string; n1: string; n2: string; expr: string }
  | { kind: 'S'; ref: string; n1: string; n2: string; nc1: string; nc2: string; model: string }
  | { kind: 'OPAMP'; ref: string; inp: string; inn: string; out: string; model: string }
  | { kind: 'XFMR'; ref: string; p1: string; p2: string; s1: string; s2: string; ratio: number };

export interface ParsedDirective {
  type: 'op' | 'dc' | 'ac' | 'tran' | 'step' | 'temp' | 'ic';
  raw: string;
  args: string[];
}

export interface ParsedNetlist {
  title: string;
  elements: SpiceElement[];
  models: Record<string, SpiceModelCard>;
  params: Record<string, number>;
  directives: ParsedDirective[];
  icNodes: Record<string, number>;
  diagnostics: DiagnosticMessage[];
}

interface SubcktDef {
  name: string;
  ports: string[];
  bodyLines: string[];
}

function substituteParams(line: string, params: Record<string, number>): string {
  return line.replace(/\{([^}]+)\}/g, (_, expr) => {
    const val = evaluateMathExpression(expr, {}, params, 0);
    return Number.isFinite(val) ? String(val) : '0';
  });
}

function resolveNumber(token: string, params: Record<string, number>, fallback = 0): number {
  const sub = substituteParams(token, params);
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(sub) && sub in params) {
    return params[sub];
  }
  const direct = parseEngineeringValue(sub, NaN);
  if (Number.isFinite(direct)) return direct;
  const evald = evaluateMathExpression(sub, {}, params, 0);
  return Number.isFinite(evald) ? evald : fallback;
}

export function parseSpiceNetlist(
  rawNetlist: string,
  extraModels: Record<string, SpiceModelCard> = {},
  paramOverrides: Record<string, number> = {}
): ParsedNetlist {
  const diagnostics: DiagnosticMessage[] = [];
  const models: Record<string, SpiceModelCard> = { ...BUILTIN_SPICE_MODELS, ...extraModels };
  const params: Record<string, number> = { ...paramOverrides };
  const directives: ParsedDirective[] = [];
  const icNodes: Record<string, number> = {};
  const subckts: Record<string, SubcktDef> = {};

  // Join continuation lines starting with '+'
  const rawLines = rawNetlist.split(/\r?\n/);
  const joinedLines: string[] = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith(';')) continue;
    // Strip inline semicolon comments
    const clean = trimmed.replace(/\s*;.*$/, '').trim();
    if (!clean) continue;
    if (clean.startsWith('+') && joinedLines.length > 0) {
      joinedLines[joinedLines.length - 1] += ' ' + clean.slice(1).trim();
    } else {
      joinedLines.push(clean);
    }
  }

  // First pass: collect .param, .model, .subckt blocks
  const mainLines: string[] = [];
  let activeSubckt: SubcktDef | null = null;

  for (const line of joinedLines) {
    if (activeSubckt) {
      if (/^\.ends\b/i.test(line)) {
        subckts[activeSubckt.name.toUpperCase()] = activeSubckt;
        activeSubckt = null;
      } else {
        activeSubckt.bodyLines.push(line);
      }
      continue;
    }

    if (/^\.subckt\b/i.test(line)) {
      const tokens = line.split(/\s+/);
      const name = tokens[1] || 'SUB';
      const ports = tokens.slice(2);
      activeSubckt = { name, ports, bodyLines: [] };
      continue;
    }

    if (/^\.param\b/i.test(line)) {
      const body = line.replace(/^\.param\b/i, '').trim();
      const kvRegex = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([^\s]+)/g;
      let m: RegExpExecArray | null;
      while ((m = kvRegex.exec(body)) !== null) {
        const k = m[1];
        if (!(k in paramOverrides)) {
          params[k] = resolveNumber(m[2], params, 0);
        }
      }
      continue;
    }

    if (/^\.model\b/i.test(line)) {
      const card = parseSpiceModelCard(line);
      if (card) {
        models[card.name] = card;
        models[card.name.toUpperCase()] = card;
      } else {
        diagnostics.push({
          id: `parse_mdl_${diagnostics.length}`,
          severity: 'warning',
          source: 'parser',
          message: `Could not parse .model card: ${line}`,
        });
      }
      continue;
    }

    if (/^\.end\b/i.test(line)) {
      break;
    }

    mainLines.push(line);
  }

  // Expand .subckt instances if any
  const expandedLines: string[] = [];
  const expandLine = (line: string, prefix: string, depth = 0) => {
    if (depth > 8) return;
    if (line.startsWith('.')) {
      expandedLines.push(line);
      return;
    }
    const tokens = line.split(/\s+/);
    const ref = tokens[0];
    if (ref.toUpperCase().startsWith('X')) {
      const lastTok = tokens[tokens.length - 1];
      const sub = subckts[lastTok.toUpperCase()];
      if (sub) {
        const instNodes = tokens.slice(1, tokens.length - 1);
        const portMap: Record<string, string> = {};
        sub.ports.forEach((p, idx) => {
          portMap[p] = instNodes[idx] ?? '0';
        });
        for (const subLine of sub.bodyLines) {
          const subToks = subLine.split(/\s+/);
          const sRef = `${prefix}${ref}_${subToks[0]}`;
          const mappedToks = subToks.slice(1).map((t) => (t in portMap ? portMap[t] : t === '0' ? '0' : `${prefix}${ref}_${t}`));
          expandLine(`${sRef} ${mappedToks.join(' ')}`, `${prefix}${ref}_`, depth + 1);
        }
        return;
      }
    }
    expandedLines.push(line);
  };

  for (const l of mainLines) expandLine(l, '');

  const elements: SpiceElement[] = [];

  for (const rawLine of expandedLines) {
    const line = substituteParams(rawLine, params);
    const tokens = line.split(/\s+/);
    if (tokens.length === 0) continue;

    const head = tokens[0].toUpperCase();

    // Directives
    if (head.startsWith('.')) {
      const cmd = head.slice(1).toLowerCase();
      if (cmd === 'op' || cmd === 'dc' || cmd === 'ac' || cmd === 'tran' || cmd === 'step' || cmd === 'temp') {
        directives.push({ type: cmd, raw: line, args: tokens.slice(1) });
      } else if (cmd === 'ic' || cmd === 'nodeset') {
        const body = line.replace(/^\.(ic|nodeset)\b/i, '');
        const icRegex = /V\s*\(\s*([^)]+)\s*\)\s*=\s*([^\s]+)/gi;
        let m: RegExpExecArray | null;
        while ((m = icRegex.exec(body)) !== null) {
          icNodes[m[1].trim()] = resolveNumber(m[2], params, 0);
        }
      }
      continue;
    }

    const ref = tokens[0];
    const kindChar = ref[0].toUpperCase();

    try {
      if (ref.toUpperCase().startsWith('XFMR_')) {
        const [, p1, p2, s1, s2, ratioTok] = tokens;
        let ratio = 1;
        if (ratioTok && ratioTok.includes(':')) {
          const [np, ns] = ratioTok.split(':').map((x) => parseFloat(x));
          if (np > 0 && ns > 0) ratio = ns / np;
        } else {
          ratio = resolveNumber(ratioTok || '1', params, 1);
        }
        elements.push({ kind: 'XFMR', ref, p1, p2, s1, s2, ratio });
      } else if (ref.toUpperCase().startsWith('XU_')) {
        const [, inp, inn, out, mdlName] = tokens;
        elements.push({ kind: 'OPAMP', ref, inp, inn, out, model: mdlName || 'OPAMP_IDEAL' });
      } else if (kindChar === 'R') {
        const val = resolveNumber(tokens[3], params, 1000);
        elements.push({ kind: 'R', ref, n1: tokens[1], n2: tokens[2], value: Math.max(1e-6, val) });
      } else if (kindChar === 'C') {
        const val = resolveNumber(tokens[3], params, 1e-6);
        const icMatch = line.match(/\bIC\s*=\s*([^\s]+)/i);
        elements.push({
          kind: 'C',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          value: Math.max(1e-18, val),
          ic: icMatch ? resolveNumber(icMatch[1], params, 0) : undefined,
        });
      } else if (kindChar === 'L') {
        const val = resolveNumber(tokens[3], params, 1e-3);
        const icMatch = line.match(/\bIC\s*=\s*([^\s]+)/i);
        elements.push({
          kind: 'L',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          value: Math.max(1e-15, val),
          ic: icMatch ? resolveNumber(icMatch[1], params, 0) : undefined,
        });
      } else if (kindChar === 'V' || kindChar === 'I') {
        const rest = tokens.slice(3).join(' ');
        const spec = parseSourceSpec(rest);
        elements.push({ kind: kindChar, ref, n1: tokens[1], n2: tokens[2], spec });
      } else if (kindChar === 'D') {
        elements.push({ kind: 'D', ref, n1: tokens[1], n2: tokens[2], model: tokens[3] || '1N4148' });
      } else if (kindChar === 'Q') {
        const mdlName = tokens[4] || '2N2222';
        const mdl = models[mdlName] || models[mdlName.toUpperCase()];
        const polarity = mdl?.type === 'PNP' ? 'PNP' : 'NPN';
        elements.push({ kind: 'Q', ref, nc: tokens[1], nb: tokens[2], ne: tokens[3], model: mdlName, polarity });
      } else if (kindChar === 'M') {
        // Mname nd ng ns nb model [W=..] [L=..]
        const hasBulk = tokens.length >= 6 && !tokens[4].includes('=') && !tokens[5].includes('=');
        const nd = tokens[1];
        const ng = tokens[2];
        const ns = tokens[3];
        const nb = hasBulk ? tokens[4] : ns;
        const mdlName = hasBulk ? tokens[5] : tokens[4];
        const mdl = models[mdlName] || models[mdlName?.toUpperCase()];
        const polarity = mdl?.type === 'PMOS' ? 'PMOS' : 'NMOS';
        const wMatch = line.match(/\bW\s*=\s*([^\s]+)/i);
        const lMatch = line.match(/\bL\s*=\s*([^\s]+)/i);
        elements.push({
          kind: 'M',
          ref,
          nd,
          ng,
          ns,
          nb,
          model: mdlName || '2N7000',
          polarity,
          w: wMatch ? resolveNumber(wMatch[1], params, 1) : undefined,
          l: lMatch ? resolveNumber(lMatch[1], params, 1) : undefined,
        });
      } else if (kindChar === 'J') {
        const mdlName = tokens[4] || '2N5457';
        const mdl = models[mdlName] || models[mdlName.toUpperCase()];
        const polarity = mdl?.type === 'PJF' ? 'PJF' : 'NJF';
        elements.push({ kind: 'J', ref, nd: tokens[1], ng: tokens[2], ns: tokens[3], model: mdlName, polarity });
      } else if (kindChar === 'E') {
        elements.push({
          kind: 'E',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          nc1: tokens[3],
          nc2: tokens[4],
          gain: resolveNumber(tokens[5], params, 1),
        });
      } else if (kindChar === 'G') {
        elements.push({
          kind: 'G',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          nc1: tokens[3],
          nc2: tokens[4],
          gm: resolveNumber(tokens[5], params, 1e-3),
        });
      } else if (kindChar === 'F') {
        elements.push({
          kind: 'F',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          vref: tokens[3],
          gain: resolveNumber(tokens[4], params, 1),
        });
      } else if (kindChar === 'H') {
        elements.push({
          kind: 'H',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          vref: tokens[3],
          rm: resolveNumber(tokens[4], params, 1000),
        });
      } else if (kindChar === 'B') {
        const expr = tokens.slice(3).join(' ');
        elements.push({ kind: 'B', ref, n1: tokens[1], n2: tokens[2], expr });
      } else if (kindChar === 'S') {
        elements.push({
          kind: 'S',
          ref,
          n1: tokens[1],
          n2: tokens[2],
          nc1: tokens[3],
          nc2: tokens[4],
          model: tokens[5] || 'SW_STD',
        });
      } else if (kindChar === 'X') {
        // Fallback: 3-pin opamp subcircuit instance
        if (tokens.length >= 5) {
          elements.push({
            kind: 'OPAMP',
            ref,
            inp: tokens[1],
            inn: tokens[2],
            out: tokens[3],
            model: tokens[4],
          });
        }
      }
    } catch (err) {
      diagnostics.push({
        id: `parse_el_${diagnostics.length}`,
        severity: 'error',
        source: 'parser',
        ref,
        message: `Failed to parse line "${rawLine}": ${(err as Error).message}`,
      });
    }
  }

  return {
    title: rawLines[0] || 'Circuit',
    elements,
    models,
    params,
    directives,
    icNodes,
    diagnostics,
  };
}
