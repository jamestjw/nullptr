import { NativeModule, requireOptionalNativeModule } from 'expo';

export type MediaKey = 'volumeUp' | 'volumeDown' | 'mute';

export type MediaEvent = { type: 'mediaKey'; key: MediaKey };

declare class VolumeKeysModule extends NativeModule<{ onVolumeKey: (event: { key: MediaKey }) => void }> {
  setVolumeKeysEnabled(enabled: boolean): Promise<void>;
}

const volumeKeys = requireOptionalNativeModule<VolumeKeysModule>('TrackpadKeyboard');

export function listenToVolumeKeys(onKey: (key: MediaKey) => void): () => void {
  if (!volumeKeys) return () => {};
  const subscription = volumeKeys.addListener('onVolumeKey', ({ key }) => onKey(key));
  void volumeKeys.setVolumeKeysEnabled(true);
  return () => {
    subscription.remove();
    void volumeKeys.setVolumeKeysEnabled(false);
  };
}
