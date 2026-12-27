import { NativeModule, requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Computer } from './connection';

export type MicrophoneStatus = { state: 'off' | 'connecting' | 'on'; error: string | null };

const off: MicrophoneStatus = { state: 'off', error: null };

declare class TrackpadMicrophone extends NativeModule<{ onStatus: (status: MicrophoneStatus) => void }> {
  getStatus(): MicrophoneStatus;
  start(address: string, token: string, name: string): void;
  stop(): void;
}

const native = requireOptionalNativeModule<TrackpadMicrophone>('TrackpadMicrophone');

export const microphoneAvailable = native !== null;

export function useMicrophoneStatus() {
  const [status, setStatus] = useState(off);
  useEffect(() => {
    if (!native) return;
    const subscription = native.addListener('onStatus', setStatus);
    setStatus(native.getStatus());
    return () => subscription.remove();
  }, []);
  return status;
}

export async function startMicrophone(computer: Computer, name: string): Promise<boolean> {
  const { RECORD_AUDIO, POST_NOTIFICATIONS } = PermissionsAndroid.PERMISSIONS;
  const granted = await PermissionsAndroid.requestMultiple(
    Number(Platform.Version) >= 33 ? [RECORD_AUDIO, POST_NOTIFICATIONS] : [RECORD_AUDIO],
  );
  if (granted[RECORD_AUDIO] !== PermissionsAndroid.RESULTS.GRANTED) return false;
  native?.start(computer.address, computer.token, name);
  return true;
}

export function stopMicrophone() {
  native?.stop();
}
