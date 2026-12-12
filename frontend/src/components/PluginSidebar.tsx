import React, { useState } from 'react';
import { Layers, Plus, Power, Snowflake, Trash2 } from 'lucide-react';
import { useDawStore } from '../state/useDawStore';
import { Device, DeviceType } from '../types/daw';

const QUICK_FX: Array<{ type: DeviceType; label: string }> = [
  { type: 'lfotool', label: 'LFO Tool' },
  { type: 'grossbeat', label: 'Gross Beat' },
  { type: 'eq3', label: 'EQ Three' },
  { type: 'filter', label: 'Auto Filter' },
  { type: 'delay', label: 'Ping-Pong Delay' },
  { type: 'reverb', label: 'Nebula Reverb' },
  { type: 'compressor', label: 'Glue Compressor' },
  { type: 'vst3', label: 'VST3 / AU Host' },
];

function badgeForDevice(dev: Device): { text: string; cls: string } {
  switch (dev.type) {
    case 'polysynth':
      return { text: 'SYNTH', cls: 'bg-violet-500/20 text-violet-300 border-violet-500/35' };
    case 'drumrack':
      return { text: 'DRUMS', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/35' };
    case 'lfotool':
      return { text: 'LFO', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35' };
    case 'grossbeat':
      return { text: 'GB', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/35' };
    case 'vst3':
      return { text: dev.params.format || 'VST3', cls: 'bg-orange-500/20 text-orange-300 border-orange-500/35' };
    case 'eq3':
      return { text: 'EQ', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/35' };
    case 'compressor':
      return { text: 'COMP', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35' };
    default:
      return { text: 'FX', cls: 'bg-slate-800 text-slate-300 border-slate-700' };
  }
}

export const PluginSidebar: React.FC = () => {
  const {
    pluginSidebarOpen,
    tracks,
    masterTrack,
    selectedTrackId,
    selectTrack,
    setBottomTab,
    updateDevice,
    removeDeviceFromTrack,
    addDeviceToTrack,
  } = useDawStore();

  const [addingForTrackId, setAddingForTrackId] = useState<string | null>(null);

  if (!pluginSidebarOpen) return null;

  const renderDeviceRow = (trackId: string, dev: Device, frozen = false) => {
    const badge = badgeForDevice(dev);
    return (
      <div
        key={dev.id}
        onClick={(e) => {
          e.stopPropagation();
          selectTrack(trackId);
          setBottomTab('devices');
        }}
        className={`group flex items-center gap-1.5 px-1.5 py-1 rounded text-[11px] cursor-pointer transition-colors ${
          dev.enabled
            ? 'bg-[#0b101c] hover:bg-[#162036] text-slate-200'
            : 'bg-[#090d16]/70 hover:bg-[#131a2c] text-slate-500'
        } ${frozen ? 'opacity-50' : ''}`}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (!frozen) updateDevice(trackId, dev.id, { enabled: !dev.enabled });
          }}
          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
            dev.enabled
              ? 'bg-cyan-400/20 border-cyan-400/70 text-cyan-300'
              : 'bg-slate-900 border-slate-700 text-slate-600'
          }`}
          title={dev.enabled ? 'Bypass plugin' : 'Enable plugin'}
        >
          <Power className="w-2.5 h-2.5" />
        </button>

        <span
          className={`flex-1 truncate font-medium ${!dev.enabled ? 'line-through' : ''}`}
          title={dev.name}
        >
          {dev.name}
        </span>

        <span
          className={`text-[8px] font-mono px-1 py-0.2 rounded border shrink-0 ${badge.cls}`}
        >
          {badge.text}
        </span>

        {!frozen && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              removeDeviceFromTrack(trackId, dev.id);
            }}
            className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5 shrink-0 transition-opacity"
            title="Remove plugin"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
    );
  };

  const renderQuickAddDropdown = (trackId: string) => {
    if (addingForTrackId !== trackId) return null;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-1 p-1 rounded bg-[#090d16] border border-cyan-500/40 grid grid-cols-2 gap-0.5"
      >
        {QUICK_FX.map((fx) => (
          <button
            key={fx.type}
            onClick={() => {
              addDeviceToTrack(trackId, fx.type);
              setAddingForTrackId(null);
            }}
            className="text-left px-1.5 py-0.5 rounded text-[10px] text-slate-300 hover:bg-cyan-500/20 hover:text-cyan-200 truncate"
          >
            + {fx.label}
          </button>
        ))}
      </div>
    );
  };

  return (
    <aside className="w-[232px] bg-[#0e1421] border-l border-slate-800/90 flex flex-col shrink-0 select-none">
      {/* Header */}
      <div className="h-9 px-3 border-b border-slate-800 flex items-center justify-between shrink-0 bg-[#101727]">
        <div className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-200">
            Track Plugins
          </span>
        </div>
        <span className="text-[10px] font-mono text-slate-500">
          {tracks.reduce((sum, t) => sum + t.devices.length, 0) + masterTrack.devices.length} FX
        </span>
      </div>

      {/* Track List */}
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-2">
        {tracks.map((track) => {
          const isSelected = track.id === selectedTrackId;
          return (
            <div
              key={track.id}
              onClick={() => {
                selectTrack(track.id);
                setBottomTab('devices');
              }}
              className={`rounded-lg border p-1.5 transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#151f34] border-cyan-500/50 shadow-[0_0_12px_rgba(34,211,238,0.12)]'
                  : 'bg-[#111726] border-slate-800/80 hover:border-slate-700'
              }`}
            >
              {/* Track Header */}
              <div className="flex items-center justify-between gap-1.5 mb-1.5 px-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: track.frozen ? '#38bdf8' : track.color,
                      boxShadow: `0 0 6px ${track.color}aa`,
                    }}
                  />
                  <span className="text-[11px] font-semibold text-slate-100 truncate">
                    {track.name}
                  </span>
                  {track.frozen && <Snowflake className="w-3 h-3 text-sky-400 shrink-0" />}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {track.muted && (
                    <span className="text-[8px] font-bold px-1 rounded bg-amber-500/25 text-amber-300">
                      M
                    </span>
                  )}
                  {track.solo && (
                    <span className="text-[8px] font-bold px-1 rounded bg-cyan-500/25 text-cyan-300">
                      S
                    </span>
                  )}
                  {!track.frozen && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setAddingForTrackId((curr) => (curr === track.id ? null : track.id));
                      }}
                      className="p-0.5 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800"
                      title="Quick add plugin to track"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Plugin Chain */}
              <div className="flex flex-col gap-1">
                {track.devices.length === 0 ? (
                  <span className="text-[10px] text-slate-600 px-1.5 py-0.5 italic">
                    No plugins
                  </span>
                ) : (
                  track.devices.map((dev) => renderDeviceRow(track.id, dev, track.frozen))
                )}
              </div>

              {renderQuickAddDropdown(track.id)}
            </div>
          );
        })}
      </div>

      {/* Pinned Master Bus Plugins Card */}
      <div className="p-2 border-t border-amber-500/35 bg-[#121320] shrink-0">
        <div
          onClick={() => {
            selectTrack('trk_master');
            setBottomTab('devices');
          }}
          className={`rounded-lg border p-1.5 cursor-pointer transition-colors ${
            selectedTrackId === 'trk_master'
              ? 'bg-[#1e1b2c] border-amber-400/60 shadow-[0_0_12px_rgba(245,158,11,0.18)]'
              : 'bg-[#151626] border-amber-500/30 hover:border-amber-400/50'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5 mb-1.5 px-0.5">
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.2 rounded bg-amber-500/25 border border-amber-400/50 text-[8px] font-bold tracking-wider text-amber-300">
                MASTER
              </span>
              <span className="text-[11px] font-semibold text-amber-100">Main Bus</span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setAddingForTrackId((curr) => (curr === 'trk_master' ? null : 'trk_master'));
              }}
              className="p-0.5 rounded text-amber-300/70 hover:text-amber-200 hover:bg-slate-800"
              title="Quick add plugin to Master Bus"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div className="flex flex-col gap-1 max-h-[116px] overflow-y-auto">
            {masterTrack.devices.length === 0 ? (
              <span className="text-[10px] text-slate-500 px-1.5 py-0.5 italic">
                No master FX
              </span>
            ) : (
              masterTrack.devices.map((dev) => renderDeviceRow('trk_master', dev, false))
            )}
          </div>

          {renderQuickAddDropdown('trk_master')}
        </div>
      </div>
    </aside>
  );
};
