import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { COMPONENT_CATALOG } from '../components_lib/catalog';
import { BUILTIN_SPICE_MODELS } from '../components_lib/models';
import { formatSourceValue } from '../connectivity/netlistEngine';
import { PlacedComponent, SourceWaveformConfig, SpiceModelCard } from '../core/types';

interface Props {
  component: PlacedComponent | null;
  customModels: Record<string, SpiceModelCard>;
  onClose: () => void;
  onSave: (updated: PlacedComponent) => void;
}

export const AttributeEditorModal: React.FC<Props> = ({ component, customModels, onClose, onSave }) => {
  const [ref, setRef] = useState('');
  const [value, setValue] = useState('');
  const [model, setModel] = useState('');
  const [icVal, setIcVal] = useState('');
  const [mosW, setMosW] = useState('');
  const [mosL, setMosL] = useState('');
  const [labelName, setLabelName] = useState('');

  const [srcCfg, setSrcCfg] = useState<SourceWaveformConfig>({
    mode: 'DC',
    dcValue: '5',
    acMag: '',
    acPhase: '0',
    sineOffset: '0',
    sineAmp: '5',
    sineFreq: '1k',
    sineDelay: '0',
    sineTheta: '0',
    sinePhi: '0',
    pulseV1: '0',
    pulseV2: '5',
    pulseTd: '0',
    pulseTr: '1u',
    pulseTf: '1u',
    pulseTon: '500u',
    pulseTperiod: '1m',
    expV1: '0',
    expV2: '5',
    expTd1: '0',
    expTau1: '1m',
    expTd2: '5m',
    expTau2: '1m',
    pwlPoints: '0 0 1m 5 2m 5 3m 0',
  });

  useEffect(() => {
    if (!component) return;
    setRef(component.ref);
    setValue(component.value);
    setModel(component.model ?? '');
    setIcVal(component.params?.ic ?? '');
    setMosW(component.params?.W ?? '');
    setMosL(component.params?.L ?? '');
    setLabelName(component.labelName ?? component.value);
    if (component.sourceConfig) {
      setSrcCfg((prev) => ({ ...prev, ...component.sourceConfig }));
    } else {
      setSrcCfg((prev) => ({
        ...prev,
        mode: 'DC',
        dcValue: component.value || '5',
      }));
    }
  }, [component]);

  if (!component) return null;

  const def = COMPONENT_CATALOG[component.kind];
  const isSource = component.kind === 'V' || component.kind === 'I';
  const hasModel = Boolean(def.availableModels && def.availableModels.length > 0);
  const allModels = { ...BUILTIN_SPICE_MODELS, ...customModels };

  const compatibleModels = Object.values(allModels).filter((m) => {
    if (component.kind === 'D' || component.kind === 'DZ' || component.kind === 'LED') return m.type === 'D';
    if (component.kind === 'QN') return m.type === 'NPN';
    if (component.kind === 'QP') return m.type === 'PNP';
    if (component.kind === 'MN') return m.type === 'NMOS';
    if (component.kind === 'MP') return m.type === 'PMOS';
    if (component.kind === 'NJF') return m.type === 'NJF';
    if (component.kind === 'PJF') return m.type === 'PJF';
    if (component.kind === 'SW') return m.type === 'SW';
    if (component.kind === 'OPAMP' || component.kind === 'COMP') return m.type === 'OPAMP';
    return false;
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const params: Record<string, string> = { ...(component.params ?? {}) };
    if (icVal.trim()) params.ic = icVal.trim();
    else delete params.ic;
    if (mosW.trim()) params.W = mosW.trim();
    else delete params.W;
    if (mosL.trim()) params.L = mosL.trim();
    else delete params.L;

    if (component.kind === 'LABEL') {
      const cleanLbl = labelName.trim().replace(/\s+/g, '_') || 'NET';
      onSave({
        ...component,
        value: cleanLbl,
        labelName: cleanLbl,
      });
      onClose();
      return;
    }

    if (isSource) {
      const formatted = formatSourceValue(srcCfg, value);
      onSave({
        ...component,
        ref: ref.trim() || component.ref,
        value: formatted,
        sourceConfig: srcCfg,
        params,
      });
      onClose();
      return;
    }

    onSave({
      ...component,
      ref: ref.trim() || component.ref,
      value: hasModel ? model || value : value.trim() || def.defaultValue,
      model: hasModel ? model || value : undefined,
      params,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Component Properties · {def.name} ({component.ref})
          </h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[70vh] overflow-y-auto text-xs">
          {component.kind === 'LABEL' ? (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Net Name</label>
              <input
                type="text"
                autoFocus
                value={labelName}
                onChange={(e) => setLabelName(e.target.value)}
                className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reference Designator
                </label>
                <input
                  type="text"
                  value={ref}
                  onChange={(e) => setRef(e.target.value)}
                  className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>

              {!isSource && !hasModel && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Value {def.unitHint ? `(${def.unitHint})` : ''}
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={def.defaultValue}
                    className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {hasModel && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Device Model (.model)
                  </label>
                  <select
                    value={model || value}
                    onChange={(e) => {
                      setModel(e.target.value);
                      setValue(e.target.value);
                    }}
                    className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                  >
                    {compatibleModels.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Passive Initial Condition */}
          {(component.kind === 'C' || component.kind === 'L') && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Initial Condition IC ({component.kind === 'C' ? 'Voltage V' : 'Current A'}, optional)
              </label>
              <input
                type="text"
                value={icVal}
                onChange={(e) => setIcVal(e.target.value)}
                placeholder="e.g. 0 or 5"
                className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {/* MOSFET geometry */}
          {(component.kind === 'MN' || component.kind === 'MP') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Width W (optional)</label>
                <input
                  type="text"
                  value={mosW}
                  onChange={(e) => setMosW(e.target.value)}
                  placeholder="Default from model"
                  className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Length L (optional)</label>
                <input
                  type="text"
                  value={mosL}
                  onChange={(e) => setMosL(e.target.value)}
                  placeholder="Default from model"
                  className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {/* Model Parameters Readout */}
          {hasModel && allModels[model || value] && (
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded">
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">
                {allModels[model || value].description || allModels[model || value].name}
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-words">
                {Object.entries(allModels[model || value].params)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(' ')}
              </div>
            </div>
          )}

          {/* Independent Source Waveform Wizard */}
          {isSource && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Source Function
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {(['DC', 'SINE', 'PULSE', 'EXP', 'PWL'] as const).map((m) => (
                    <button
                      type="button"
                      key={m}
                      onClick={() => setSrcCfg((p) => ({ ...p, mode: m }))}
                      className={`py-1.5 rounded font-mono text-[11px] font-medium transition-colors ${
                        srcCfg.mode === m
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {srcCfg.mode === 'DC' && (
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">DC Value</label>
                  <input
                    type="text"
                    value={srcCfg.dcValue}
                    onChange={(e) => setSrcCfg((p) => ({ ...p, dcValue: e.target.value }))}
                    className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              )}

              {srcCfg.mode === 'SINE' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-500 mb-0.5">DC Offset</label>
                    <input
                      type="text"
                      value={srcCfg.sineOffset ?? '0'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sineOffset: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">Amplitude</label>
                    <input
                      type="text"
                      value={srcCfg.sineAmp ?? '5'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sineAmp: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">Freq (Hz)</label>
                    <input
                      type="text"
                      value={srcCfg.sineFreq ?? '1k'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sineFreq: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">Tdelay (s)</label>
                    <input
                      type="text"
                      value={srcCfg.sineDelay ?? '0'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sineDelay: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">Theta (1/s)</label>
                    <input
                      type="text"
                      value={srcCfg.sineTheta ?? '0'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sineTheta: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-0.5">Phase (deg)</label>
                    <input
                      type="text"
                      value={srcCfg.sinePhi ?? '0'}
                      onChange={(e) => setSrcCfg((p) => ({ ...p, sinePhi: e.target.value }))}
                      className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                </div>
              )}

              {srcCfg.mode === 'PULSE' && (
                <div className="grid grid-cols-4 gap-2">
                  {[
                    ['Vinitial', 'pulseV1', '0'],
                    ['Von', 'pulseV2', '5'],
                    ['Tdelay', 'pulseTd', '0'],
                    ['Trise', 'pulseTr', '1u'],
                    ['Tfall', 'pulseTf', '1u'],
                    ['Ton', 'pulseTon', '500u'],
                    ['Tperiod', 'pulseTperiod', '1m'],
                  ].map(([lbl, key, defVal]) => (
                    <div key={key}>
                      <label className="block text-slate-500 mb-0.5">{lbl}</label>
                      <input
                        type="text"
                        value={(srcCfg as unknown as Record<string, string>)[key] ?? defVal}
                        onChange={(e) => setSrcCfg((p) => ({ ...p, [key]: e.target.value }))}
                        className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                    </div>
                  ))}
                </div>
              )}

              {srcCfg.mode === 'EXP' && (
                <div className="grid grid-cols-3 gap-2">
                  {[
                    ['V1', 'expV1', '0'],
                    ['V2', 'expV2', '5'],
                    ['Td1', 'expTd1', '0'],
                    ['Tau1', 'expTau1', '1m'],
                    ['Td2', 'expTd2', '5m'],
                    ['Tau2', 'expTau2', '1m'],
                  ].map(([lbl, key, defVal]) => (
                    <div key={key}>
                      <label className="block text-slate-500 mb-0.5">{lbl}</label>
                      <input
                        type="text"
                        value={(srcCfg as unknown as Record<string, string>)[key] ?? defVal}
                        onChange={(e) => setSrcCfg((p) => ({ ...p, [key]: e.target.value }))}
                        className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      />
                    </div>
                  ))}
                </div>
              )}

              {srcCfg.mode === 'PWL' && (
                <div>
                  <label className="block text-slate-500 mb-1">Time-Value Pairs (t1 v1 t2 v2 ...)</label>
                  <input
                    type="text"
                    value={srcCfg.pwlPoints ?? '0 0 1m 5 2m 5 3m 0'}
                    onChange={(e) => setSrcCfg((p) => ({ ...p, pwlPoints: e.target.value }))}
                    className="w-full px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-slate-500 mb-0.5">Small-Signal AC Amplitude</label>
                  <input
                    type="text"
                    value={srcCfg.acMag ?? ''}
                    onChange={(e) => setSrcCfg((p) => ({ ...p, acMag: e.target.value }))}
                    placeholder="e.g. 1 (for .ac)"
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-0.5">AC Phase (deg)</label>
                  <input
                    type="text"
                    value={srcCfg.acPhase ?? '0'}
                    onChange={(e) => setSrcCfg((p) => ({ ...p, acPhase: e.target.value }))}
                    className="w-full px-2 py-1 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium"
          >
            Apply Changes
          </button>
        </div>
      </form>
    </div>
  );
};
