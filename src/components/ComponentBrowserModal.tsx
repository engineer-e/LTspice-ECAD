import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { COMPONENT_LIST } from '../components_lib/catalog';
import { ComponentCategory, ComponentKind } from '../core/types';
import { ComponentSymbolSvg } from './ComponentSymbolSvg';

interface Props {
  open: boolean;
  onClose: () => void;
  onSelectKind: (kind: ComponentKind) => void;
}

const CATEGORIES: Array<'All' | ComponentCategory> = [
  'All',
  'Passive',
  'Sources',
  'Semiconductors',
  'Analog & Logic',
  'Controlled & Behavioral',
  'Schematic',
];

export const ComponentBrowserModal: React.FC<Props> = ({ open, onClose, onSelectKind }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ComponentCategory>('All');
  const [focusedKind, setFocusedKind] = useState<ComponentKind>('R');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMPONENT_LIST.filter((c) => {
      if (category !== 'All' && c.category !== category) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        (c.availableModels?.some((m) => m.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [query, category]);

  const focusedDef = COMPONENT_LIST.find((c) => c.kind === focusedKind) ?? filtered[0] ?? COMPONENT_LIST[0];

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Select Component Symbol (F2)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 bg-slate-50 dark:bg-slate-950/60">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search components, SPICE prefixes, or device models (e.g. 2N2222, MOSFET, OpAmp)..."
              className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                  category === cat
                    ? 'bg-sky-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Body Split */}
        <div className="flex-1 min-h-0 flex">
          {/* Component Grid/List */}
          <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 sm:grid-cols-3 gap-2 content-start">
            {filtered.map((def) => {
              const active = focusedDef.kind === def.kind;
              return (
                <button
                  key={def.kind}
                  onClick={() => setFocusedKind(def.kind)}
                  onDoubleClick={() => {
                    onSelectKind(def.kind);
                    onClose();
                  }}
                  className={`text-left p-2.5 rounded border transition-colors flex flex-col gap-1 ${
                    active
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-slate-900 dark:text-slate-100'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{def.name}</span>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">{def.prefix}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {def.category}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Symbol Preview & Specs */}
          <div className="w-64 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="h-36 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-center">
                <svg viewBox="-64 -52 128 104" className="w-40 h-32 text-slate-900 dark:text-slate-100">
                  <ComponentSymbolSvg kind={focusedDef.kind} strokeColor="currentColor" accentColor="#0284c7" />
                </svg>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {focusedDef.name}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {focusedDef.description}
                </p>
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>SPICE Prefix: {focusedDef.spicePrefix || 'Label'}</div>
                <div>Pins: {focusedDef.pins.map((p) => p.label).join(', ')}</div>
                <div>Default: {focusedDef.defaultValue}</div>
              </div>
            </div>

            <button
              onClick={() => {
                onSelectKind(focusedDef.kind);
                onClose();
              }}
              className="w-full py-2 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium transition-colors"
            >
              Place {focusedDef.name}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
