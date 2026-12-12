import React, { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { inspectVstPlugin } from '../../api/backendClient';
import { useDawStore } from '../../state/useDawStore';
import { VST3Device } from '../../types/daw';
import { Knob } from '../common/Knob';

export const VSTPluginUI: React.FC<{ trackId: string; device: VST3Device }> = ({
  trackId,
  device,
}) => {
  const vstPlugins = useDawStore((s) => s.vstPlugins);
  const selectedClipId = useDawStore((s) => s.selectedClipId);
  const updateDeviceParams = useDawStore((s) => s.updateDeviceParams);
  const updateDevice = useDawStore((s) => s.updateDevice);
  const applyVstToClip = useDawStore((s) => s.applyVstToClip);
  const notify = useDawStore((s) => s.notify);

  const [loadingParams, setLoadingParams] = useState(false);
  const p = device.params;

  const loadParams = async (pluginPath: string, pluginName: string, format: 'VST3' | 'AU') => {
    setLoadingParams(true);
    try {
      const parameters = await inspectVstPlugin(pluginPath);
      updateDevice(trackId, device.id, { name: pluginName });
      updateDeviceParams(trackId, device.id, {
        pluginPath,
        pluginName,
        format,
        parameters,
      });
    } catch (err: any) {
      notify(`Could not inspect ${pluginName}: ${err?.message || err}`, 'error');
    } finally {
      setLoadingParams(false);
    }
  };

  useEffect(() => {
    if (p.pluginPath && p.parameters.length === 0 && !loadingParams) {
      loadParams(p.pluginPath, p.pluginName, p.format);
    }
  }, [p.pluginPath]);

  const updateParamValue = (paramName: string, val: number) => {
    updateDeviceParams(trackId, device.id, {
      parameters: p.parameters.map((param) =>
        param.name === paramName ? { ...param, value: val, rawValue: val } : param
      ),
    });
  };

  return (
    <div className="flex flex-col gap-2 w-[310px]">
      <div className="flex items-center gap-1.5">
        <select
          value={p.pluginPath}
          onChange={(e) => {
            const chosen = vstPlugins.find((x) => x.path === e.target.value);
            if (chosen) loadParams(chosen.path, chosen.name, chosen.format);
          }}
          className="flex-1 bg-[#0b101b] border border-amber-500/40 rounded px-2 py-1 text-[11px] text-amber-100 truncate"
        >
          <option value="">Select Installed macOS VST3 / AU...</option>
          {vstPlugins.map((vp) => (
            <option key={vp.path} value={vp.path}>
              [{vp.format}] {vp.name}
            </option>
          ))}
        </select>

        <button
          onClick={() => {
            if (selectedClipId) {
              applyVstToClip(trackId, selectedClipId, device.id);
            } else {
              notify('Select a clip on this track first to process with VST3/AU.', 'error');
            }
          }}
          disabled={!p.pluginPath}
          className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-[10px] font-semibold disabled:opacity-40 whitespace-nowrap"
          title="Render selected clip through this native VST3/AU plugin via Pedalboard"
        >
          <Sparkles className="w-3 h-3" /> Render Clip
        </button>
      </div>

      {loadingParams ? (
        <div className="flex items-center justify-center gap-2 h-[106px] text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          Loading native plugin parameters...
        </div>
      ) : p.parameters.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-[106px] text-center px-3 bg-[#090d16] rounded border border-slate-800/80">
          <p className="text-[11px] text-slate-400">
            {vstPlugins.length > 0
              ? `${vstPlugins.length} macOS VST3/AU plugins detected.`
              : 'No macOS VST3/AU plugins detected or backend offline.'}
          </p>
          <p className="text-[10px] text-slate-500 mt-1">
            Native plugins process offline via Spotify Pedalboard when rendering, freezing, or clicking Render Clip.
          </p>
        </div>
      ) : (
        <div className="flex gap-2 items-center">
          <div className="grid grid-cols-4 gap-2 overflow-y-auto max-h-[112px] flex-1 pr-1">
            {p.parameters.slice(0, 16).map((param) => (
              <Knob
                key={param.name}
                label={param.displayName}
                value={param.value}
                min={param.minValue}
                max={param.maxValue > param.minValue ? param.maxValue : param.minValue + 1}
                unit={param.unit}
                color="#f59e0b"
                size={32}
                onChange={(v) => updateParamValue(param.name, v)}
              />
            ))}
          </div>
          <div className="pl-2 border-l border-slate-800">
            <Knob
              label="Wet Mix"
              value={p.mix}
              min={0}
              max={1}
              defaultValue={1}
              color="#22d3ee"
              size={36}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(mix) => updateDeviceParams(trackId, device.id, { mix })}
            />
          </div>
        </div>
      )}
    </div>
  );
};
