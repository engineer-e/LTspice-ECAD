import React from 'react';
import { X } from 'lucide-react';
import { AppPreferences } from '../core/types';

interface Props {
  open: boolean;
  prefs: AppPreferences;
  onChange: (next: AppPreferences) => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<Props> = ({ open, prefs, onChange, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            SPICE Engine & Editor Preferences
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="space-y-2">
            <div className="font-semibold text-slate-700 dark:text-slate-300">Schematic Display</div>
            <label className="flex items-center justify-between">
              <span>Color Theme</span>
              <select
                value={prefs.theme}
                onChange={(e) => onChange({ ...prefs, theme: e.target.value as 'light' | 'dark' })}
                className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              >
                <option value="light">Precision Lab Light</option>
                <option value="dark">Engineering Dark</option>
              </select>
            </label>
            <label className="flex items-center justify-between">
              <span>Show Schematic Grid</span>
              <input
                type="checkbox"
                checked={prefs.showGrid}
                onChange={(e) => onChange({ ...prefs, showGrid: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between">
              <span>Show Pin Anchor Dots</span>
              <input
                type="checkbox"
                checked={prefs.showPinDots}
                onChange={(e) => onChange({ ...prefs, showPinDots: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between">
              <span>Annotate .op Voltages on Canvas</span>
              <input
                type="checkbox"
                checked={prefs.showOpLabels}
                onChange={(e) => onChange({ ...prefs, showOpLabels: e.target.checked })}
              />
            </label>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="font-semibold text-slate-700 dark:text-slate-300">Numerical Solver Options</div>
            <label className="flex items-center justify-between">
              <span>Integration Method</span>
              <select
                value={prefs.integrationMethod}
                onChange={(e) =>
                  onChange({
                    ...prefs,
                    integrationMethod: e.target.value as 'trapezoidal' | 'backward_euler',
                  })
                }
                className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
              >
                <option value="trapezoidal">Trapezoidal (Modified)</option>
                <option value="backward_euler">Backward Euler</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-0.5">RELTOL</label>
                <input
                  type="number"
                  step="0.0001"
                  value={prefs.reltol}
                  onChange={(e) => onChange({ ...prefs, reltol: Number(e.target.value) || 1e-3 })}
                  className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-0.5">GMIN (S)</label>
                <input
                  type="text"
                  value={String(prefs.gmin)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v > 0) onChange({ ...prefs, gmin: v });
                  }}
                  className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-0.5">VNTOL (V)</label>
                <input
                  type="text"
                  value={String(prefs.vntol)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v > 0) onChange({ ...prefs, vntol: v });
                  }}
                  className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-0.5">ITL1 Max NR Iters</label>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={prefs.maxIterations}
                  onChange={(e) => onChange({ ...prefs, maxIterations: Number(e.target.value) || 80 })}
                  className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
