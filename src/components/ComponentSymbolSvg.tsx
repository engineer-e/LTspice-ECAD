import React from 'react';
import { ComponentKind } from '../core/types';

interface Props {
  kind: ComponentKind;
  labelName?: string;
  strokeColor?: string;
  fillColor?: string;
  accentColor?: string;
  strokeWidth?: number;
}

/**
 * Renders vector schematic symbols in local grid units scaled by G = 16px.
 * Every pin lands at exact integer multiples of 16px matching COMPONENT_CATALOG.
 */
export const ComponentSymbolSvg: React.FC<Props> = ({
  kind,
  labelName = 'NET',
  strokeColor = 'currentColor',
  fillColor = 'none',
  accentColor = '#0284c7',
  strokeWidth = 1.8,
}) => {
  const G = 16;

  switch (kind) {
    case 'R':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-1.15 * G} />
          <polyline
            points={`0,${-1.15 * G} ${-6},${-0.9 * G} ${6},${-0.55 * G} ${-6},${-0.2 * G} ${6},${0.15 * G} ${-6},${0.5 * G} ${6},${0.85 * G} 0,${1.15 * G}`}
          />
          <line x1={0} y1={1.15 * G} x2={0} y2={2 * G} />
        </g>
      );

    case 'C':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-0.25 * G} />
          <line x1={-11} y1={-0.25 * G} x2={11} y2={-0.25 * G} strokeWidth={2.2} />
          <line x1={-11} y1={0.25 * G} x2={11} y2={0.25 * G} strokeWidth={2.2} />
          <line x1={0} y1={0.25 * G} x2={0} y2={2 * G} />
        </g>
      );

    case 'L':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-1.2 * G} />
          <path d={`M 0 ${-1.2 * G} A 6 6 0 0 1 0 ${-0.4 * G}`} />
          <path d={`M 0 ${-0.4 * G} A 6 6 0 0 1 0 ${0.4 * G}`} />
          <path d={`M 0 ${0.4 * G} A 6 6 0 0 1 0 ${1.2 * G}`} />
          <line x1={0} y1={1.2 * G} x2={0} y2={2 * G} />
        </g>
      );

    case 'XFMR':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round">
          {/* Primary */}
          <line x1={-2 * G} y1={-2 * G} x2={-12} y2={-2 * G} />
          <line x1={-12} y1={-2 * G} x2={-12} y2={-1.2 * G} />
          <path d={`M -12 ${-1.2 * G} A 5 5 0 0 1 -12 ${-0.4 * G}`} />
          <path d={`M -12 ${-0.4 * G} A 5 5 0 0 1 -12 ${0.4 * G}`} />
          <path d={`M -12 ${0.4 * G} A 5 5 0 0 1 -12 ${1.2 * G}`} />
          <line x1={-12} y1={1.2 * G} x2={-12} y2={2 * G} />
          <line x1={-12} y1={2 * G} x2={-2 * G} y2={2 * G} />
          {/* Core */}
          <line x1={-3} y1={-1.3 * G} x2={-3} y2={1.3 * G} strokeDasharray="3 2" />
          <line x1={3} y1={-1.3 * G} x2={3} y2={1.3 * G} strokeDasharray="3 2" />
          {/* Secondary */}
          <line x1={2 * G} y1={-2 * G} x2={12} y2={-2 * G} />
          <line x1={12} y1={-2 * G} x2={12} y2={-1.2 * G} />
          <path d={`M 12 ${-1.2 * G} A 5 5 0 0 0 12 ${-0.4 * G}`} />
          <path d={`M 12 ${-0.4 * G} A 5 5 0 0 0 12 ${0.4 * G}`} />
          <path d={`M 12 ${0.4 * G} A 5 5 0 0 0 12 ${1.2 * G}`} />
          <line x1={12} y1={1.2 * G} x2={12} y2={2 * G} />
          <line x1={12} y1={2 * G} x2={2 * G} y2={2 * G} />
          {/* Polarity dots */}
          <circle cx={-18} cy={-24} r={2} fill={strokeColor} />
          <circle cx={18} cy={-24} r={2} fill={strokeColor} />
        </g>
      );

    case 'V':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-16} />
          <circle cx={0} cy={0} r={16} fill={fillColor} />
          <line x1={0} y1={16} x2={0} y2={2 * G} />
          {/* Plus / Minus */}
          <line x1={-4} y1={-7} x2={4} y2={-7} strokeWidth={1.6} />
          <line x1={0} y1={-11} x2={0} y2={-3} strokeWidth={1.6} />
          <line x1={-4} y1={8} x2={4} y2={8} strokeWidth={1.6} />
        </g>
      );

    case 'I':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-16} />
          <circle cx={0} cy={0} r={16} fill={fillColor} />
          <line x1={0} y1={16} x2={0} y2={2 * G} />
          {/* Arrow pointing down (+ to -) */}
          <line x1={0} y1={-9} x2={0} y2={9} />
          <polyline points="-4,4 0,10 4,4" />
        </g>
      );

    case 'D':
    case 'LED':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-9} />
          <polygon points="-10,-9 10,-9 0,9" fill={fillColor} />
          <line x1={-10} y1={9} x2={10} y2={9} strokeWidth={2.2} />
          <line x1={0} y1={9} x2={0} y2={2 * G} />
          {kind === 'LED' && (
            <g stroke={accentColor} strokeWidth={1.3}>
              <line x1={12} y1={-4} x2={20} y2={-10} />
              <polyline points="16,-10 20,-10 19,-6" />
              <line x1={13} y1={3} x2={21} y2={-3} />
              <polyline points="17,-3 21,-3 20,1" />
            </g>
          )}
        </g>
      );

    case 'DZ':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Cathode K at top (0,-2G), Anode A at bottom (0,2G) */}
          <line x1={0} y1={-2 * G} x2={0} y2={-9} />
          <polyline points="-12,-5 -9,-9 9,-9 12,-13" strokeWidth={2.0} />
          <polygon points="-10,9 10,9 0,-9" fill={fillColor} />
          <line x1={0} y1={9} x2={0} y2={2 * G} />
        </g>
      );

    case 'QN':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={4} cy={0} r={19} strokeWidth={1.3} opacity={0.55} />
          {/* Base */}
          <line x1={-2 * G} y1={0} x2={-4} y2={0} />
          <line x1={-4} y1={-12} x2={-4} y2={12} strokeWidth={2.6} />
          {/* Collector */}
          <line x1={-4} y1={-5} x2={14} y2={-18} />
          <line x1={14} y1={-18} x2={2 * G} y2={-2 * G} />
          {/* Emitter */}
          <line x1={-4} y1={5} x2={14} y2={18} />
          <line x1={14} y1={18} x2={2 * G} y2={2 * G} />
          {/* NPN emitter arrow pointing out */}
          <polygon points="14,18 6,16 10,10" fill={strokeColor} stroke="none" />
        </g>
      );

    case 'QP':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={4} cy={0} r={19} strokeWidth={1.3} opacity={0.55} />
          <line x1={-2 * G} y1={0} x2={-4} y2={0} />
          <line x1={-4} y1={-12} x2={-4} y2={12} strokeWidth={2.6} />
          {/* Emitter at top */}
          <line x1={-4} y1={-5} x2={14} y2={-18} />
          <line x1={14} y1={-18} x2={2 * G} y2={-2 * G} />
          {/* PNP emitter arrow pointing in */}
          <polygon points="-1,-7 7,-9 3,-15" fill={strokeColor} stroke="none" />
          {/* Collector at bottom */}
          <line x1={-4} y1={5} x2={14} y2={18} />
          <line x1={14} y1={18} x2={2 * G} y2={2 * G} />
        </g>
      );

    case 'MN':
    case 'MP':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Gate */}
          <line x1={-2 * G} y1={0} x2={-8} y2={0} />
          <line x1={-8} y1={-12} x2={-8} y2={12} strokeWidth={2} />
          {/* Channel broken segments */}
          <line x1={-2} y1={-13} x2={-2} y2={-6} strokeWidth={2} />
          <line x1={-2} y1={-3} x2={-2} y2={3} strokeWidth={2} />
          <line x1={-2} y1={6} x2={-2} y2={13} strokeWidth={2} />
          {/* Top lead */}
          <line x1={-2} y1={-10} x2={16} y2={-10} />
          <line x1={16} y1={-10} x2={2 * G} y2={-2 * G} />
          {/* Bottom lead */}
          <line x1={-2} y1={10} x2={16} y2={10} />
          <line x1={16} y1={10} x2={2 * G} y2={2 * G} />
          {/* Body tie */}
          <line x1={-2} y1={0} x2={16} y2={0} />
          <line x1={16} y1={0} x2={16} y2={kind === 'MN' ? 10 : -10} />
          {kind === 'MN' ? (
            <polygon points="-1,0 6,-3.5 6,3.5" fill={strokeColor} stroke="none" />
          ) : (
            <polygon points="9,0 2,-3.5 2,3.5" fill={strokeColor} stroke="none" />
          )}
        </g>
      );

    case 'NJF':
    case 'PJF':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={4} cy={0} r={19} strokeWidth={1.3} opacity={0.55} />
          <line x1={-2 * G} y1={0} x2={-4} y2={0} />
          <line x1={-4} y1={-13} x2={-4} y2={13} strokeWidth={2.4} />
          <line x1={-4} y1={-9} x2={16} y2={-9} />
          <line x1={16} y1={-9} x2={2 * G} y2={-2 * G} />
          <line x1={-4} y1={9} x2={16} y2={9} />
          <line x1={16} y1={9} x2={2 * G} y2={2 * G} />
          {kind === 'NJF' ? (
            <polygon points="-5,0 -13,-3.5 -13,3.5" fill={strokeColor} stroke="none" />
          ) : (
            <polygon points="-14,0 -6,-3.5 -6,3.5" fill={strokeColor} stroke="none" />
          )}
        </g>
      );

    case 'OPAMP':
    case 'COMP':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="-28,-28 -28,28 28,0" fill={fillColor} />
          {/* INP (-3,-1) */}
          <line x1={-3 * G} y1={-1 * G} x2={-28} y2={-16} />
          {/* INN (-3, 1) */}
          <line x1={-3 * G} y1={1 * G} x2={-28} y2={16} />
          {/* OUT (3, 0) */}
          <line x1={28} y1={0} x2={3 * G} y2={0} />
          {/* + and - glyphs */}
          <line x1={-22} y1={-16} x2={-16} y2={-16} strokeWidth={1.4} />
          <line x1={-19} y1={-19} x2={-19} y2={-13} strokeWidth={1.4} />
          <line x1={-22} y1={16} x2={-16} y2={16} strokeWidth={1.4} />
          {kind === 'COMP' && (
            <polyline points="-8,4 -2,4 -2,-4 4,-4" strokeWidth={1.2} stroke={accentColor} />
          )}
        </g>
      );

    case 'SW':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <rect x={-22} y={-24} width={44} height={48} rx={3} strokeDasharray="3 2" opacity={0.55} />
          {/* Control pins */}
          <line x1={-2 * G} y1={-2 * G} x2={-14} y2={-2 * G} />
          <line x1={-14} y1={-2 * G} x2={-14} y2={-10} />
          <line x1={-2 * G} y1={2 * G} x2={-14} y2={2 * G} />
          <line x1={-14} y1={2 * G} x2={-14} y2={10} />
          <text x={-17} y={-6} fontSize={9} fill={strokeColor} stroke="none">+</text>
          <text x={-17} y={14} fontSize={9} fill={strokeColor} stroke="none">-</text>
          {/* Switch terminals */}
          <line x1={2 * G} y1={-2 * G} x2={12} y2={-2 * G} />
          <line x1={12} y1={-2 * G} x2={12} y2={-10} />
          <circle cx={12} cy={-10} r={2.2} fill={strokeColor} />
          <line x1={2 * G} y1={2 * G} x2={12} y2={2 * G} />
          <line x1={12} y1={2 * G} x2={12} y2={10} />
          <circle cx={12} cy={10} r={2.2} fill={strokeColor} />
          <line x1={12} y1={10} x2={2} y2={-9} />
        </g>
      );

    case 'E':
    case 'G':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="10,-22 26,0 10,22 -6,0" fill={fillColor} />
          <line x1={2 * G} y1={-2 * G} x2={10} y2={-2 * G} />
          <line x1={10} y1={-2 * G} x2={10} y2={-22} />
          <line x1={2 * G} y1={2 * G} x2={10} y2={2 * G} />
          <line x1={10} y1={2 * G} x2={10} y2={22} />
          <line x1={-2 * G} y1={-2 * G} x2={-14} y2={-2 * G} />
          <line x1={-14} y1={-2 * G} x2={-14} y2={-10} />
          <line x1={-2 * G} y1={2 * G} x2={-14} y2={2 * G} />
          <line x1={-14} y1={2 * G} x2={-14} y2={10} />
          <text x={6} y={4} fontSize={11} fontWeight="bold" fill={strokeColor} stroke="none">
            {kind}
          </text>
        </g>
      );

    case 'F':
    case 'H':
    case 'B':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={0} y1={-2 * G} x2={0} y2={-18} />
          <polygon points="0,-18 16,0 0,18 -16,0" fill={fillColor} />
          <line x1={0} y1={18} x2={0} y2={2 * G} />
          <text x={-4} y={4} fontSize={11} fontWeight="bold" fill={strokeColor} stroke="none">
            {kind}
          </text>
        </g>
      );

    case 'GND':
      return (
        <g stroke={strokeColor} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={0} y1={0} x2={0} y2={10} />
          <polygon points="-10,10 10,10 0,22" fill={fillColor} />
        </g>
      );

    case 'LABEL':
      return (
        <g stroke={accentColor} strokeWidth={1.6} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={0} cy={0} r={3} fill={accentColor} />
          <line x1={0} y1={0} x2={0} y2={-10} />
          <rect x={-22} y={-28} width={Math.max(44, labelName.length * 8 + 12)} height={18} rx={3} fill="rgba(2,132,199,0.10)" />
          <text
            x={-16}
            y={-15}
            fontSize={11}
            fontFamily="IBM Plex Mono, monospace"
            fontWeight="600"
            fill={accentColor}
            stroke="none"
          >
            {labelName}
          </text>
        </g>
      );
  }
};
