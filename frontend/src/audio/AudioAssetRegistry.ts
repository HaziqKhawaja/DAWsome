import { AudioAsset } from '../types/daw';
import { extractWaveformPeaks } from '../utils/audioUtils';

class AudioAssetRegistry {
  private buffers = new Map<string, AudioBuffer>();

  set(id: string, buffer: AudioBuffer, name: string): AudioAsset {
    this.buffers.set(id, buffer);
    return {
      id,
      name,
      durationSec: buffer.duration,
      sampleRate: buffer.sampleRate,
      numberOfChannels: buffer.numberOfChannels,
      peaks: extractWaveformPeaks(buffer, 640),
    };
  }

  get(id: string): AudioBuffer | undefined {
    return this.buffers.get(id);
  }

  has(id: string): boolean {
    return this.buffers.has(id);
  }

  delete(id: string) {
    this.buffers.delete(id);
  }

  getAllIds(): string[] {
    return Array.from(this.buffers.keys());
  }
}

export const audioAssets = new AudioAssetRegistry();
