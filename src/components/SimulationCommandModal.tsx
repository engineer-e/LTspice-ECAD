import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { buildSimulationDirectiveString } from '../connectivity/netlistEngine';
import { AnalysisType, SimulationConfig } from '../core/types';

interface Props {
  open: boolean;
  config: SimulationConfig;
  onClose: () => void;
  onSaveAndRun: (cfg: SimulationConfig, runNow: boolean) => void;
}

export const SimulationCommandModal: React.FC<Props> = ({ open, config, onClose, onSaveAndRun }) => {
  const [draft, setDraft] = useState<SimulationConfig>(config);

  useEffect(() => {
    if (open) setDraft(config);
  }, [open, config]);

  if (!open) return null;

  const tabs: Array<{ id: AnalysisType; label: string }> = [
    { id: 'tran', label: 'Transient (.tran)' },
    { id: 'ac', label: 'AC Analysis (.ac)' },
    { id: 'dc', label: 'DC Sweep (.dc)' },
    { id: 'op', label: 'DC op pnt (.op)' },
  ];

  const directivePreview = buildSimulationDirectiveString(draft);

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Edit Simulation Command
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Analysis Tabs */}
        <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex gap-1 bg-slate-50 dark:bg-slate-950/60">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setDraft((d) => ({ ...d, analysis: t.id }))}
              className={`px-3 py-1.5 text-xs font-medium rounded-t border-t border-x transition-colors ${
                draft.analysis === t.id
                  ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-sky-700 dark:text-sky-400 -mb-px'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-4 space-y-4 text-xs">
          {draft.analysis === 'tran' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Stop time</label>
                  <input
                    type="text"
                    value={draft.tranStop}
                    onChange={(e) => setDraft((d) => ({ ...d, tranStop: e.target.value }))}
                    className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Time to start saving</label>
                  <input
                    type="text"
                    value={draft.tranStart}
                    onChange={(e) => setDraft((d) => ({ ...d, tranStart: e.target.value }))}
                    className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Maximum timestep</label>
                  <input
                    type="text"
                    value={draft.tranMaxStep}
                    onChange={(e) => setDraft((d) => ({ ...d, tranMaxStep: e.target.value }))}
                    placeholder="Auto"
                    className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.tranUic}
                  onChange={(e) => setDraft((d) => ({ ...d, tranUic: e.target.checked }))}
                />
                Skip initial operating point solution (uic)
              </label>
            </div>
          )}

          {draft.analysis === 'ac' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Type of sweep</label>
                <select
                  value={draft.acSweep}
                  onChange={(e) => setDraft((d) => ({ ...d, acSweep: e.target.value as 'dec' | 'oct' | 'lin' }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                >
                  <option value="dec">Decade (dec)</option>
                  <option value="oct">Octave (oct)</option>
                  <option value="lin">Linear (lin)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Number of points</label>
                <input
                  type="number"
                  min={5}
                  max={500}
                  value={draft.acPoints}
                  onChange={(e) => setDraft((d) => ({ ...d, acPoints: Number(e.target.value) || 50 }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Start frequency (Hz)</label>
                <input
                  type="text"
                  value={draft.acStartFreq}
                  onChange={(e) => setDraft((d) => ({ ...d, acStartFreq: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Stop frequency (Hz)</label>
                <input
                  type="text"
                  value={draft.acStopFreq}
                  onChange={(e) => setDraft((d) => ({ ...d, acStopFreq: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          )}

          {draft.analysis === 'dc' && (
            <div className="grid grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Source Name</label>
                <input
                  type="text"
                  value={draft.dcSource}
                  onChange={(e) => setDraft((d) => ({ ...d, dcSource: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Start value</label>
                <input
                  type="text"
                  value={draft.dcStart}
                  onChange={(e) => setDraft((d) => ({ ...d, dcStart: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Stop value</label>
                <input
                  type="text"
                  value={draft.dcStop}
                  onChange={(e) => setDraft((d) => ({ ...d, dcStop: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Increment</label>
                <input
                  type="text"
                  value={draft.dcStep}
                  onChange={(e) => setDraft((d) => ({ ...d, dcStep: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>
          )}

          {draft.analysis === 'op' && (
            <p className="text-slate-600 dark:text-slate-400">
              Computes the nonlinear DC operating point (.op) with capacitors opened and inductors shorted, displaying all node voltages and branch currents.
            </p>
          )}

          {/* Parameter / Temperature Sweep */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.stepEnabled}
                  onChange={(e) => setDraft((d) => ({ ...d, stepEnabled: e.target.checked }))}
                />
                Enable Parameter / Temperature Sweep (.step)
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Temp (°C):</span>
                <input
                  type="number"
                  value={draft.tempCelsius}
                  onChange={(e) => setDraft((d) => ({ ...d, tempCelsius: Number(e.target.value) || 27 }))}
                  className="w-16 px-2 py-0.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                />
              </div>
            </div>

            {draft.stepEnabled && (
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-slate-500 mb-0.5">Target (e.g. temp or param Rval)</label>
                  <input
                    type="text"
                    value={draft.stepTarget}
                    onChange={(e) => setDraft((d) => ({ ...d, stepTarget: e.target.value }))}
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-0.5">Start</label>
                  <input
                    type="text"
                    value={draft.stepStart}
                    onChange={(e) => setDraft((d) => ({ ...d, stepStart: e.target.value }))}
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-0.5">Stop</label>
                  <input
                    type="text"
                    value={draft.stepStop}
                    onChange={(e) => setDraft((d) => ({ ...d, stepStop: e.target.value }))}
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-0.5">Step</label>
                  <input
                    type="text"
                    value={draft.stepIncrement}
                    onChange={(e) => setDraft((d) => ({ ...d, stepIncrement: e.target.value }))}
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live SPICE Directive Preview */}
          <div className="p-2.5 bg-slate-900 text-cyan-300 rounded font-mono text-xs whitespace-pre-wrap">
            {directivePreview}
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
            Cancel
          </button>
          <button
            onClick={() => {
              onSaveAndRun(draft, false);
              onClose();
            }}
            className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded text-xs font-medium"
          >
            Save Directive
          </button>
          <button
            onClick={() => {
              onSaveAndRun(draft, true);
              onClose();
            }}
            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-medium"
          >
            Save & Run
          </button>
        </div>
      </div>
    </div>
  );
};
