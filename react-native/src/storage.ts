import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { parseAddress, parseComputer } from './connection';
import type { Computer } from './connection';

export type Settings = { sensitivity: number; invertScroll: boolean };
export type SavedComputer = Computer & { name?: string };
export type Devices = { computers: SavedComputer[]; selected: string | null };

export const maxSensitivityProgress = 80;
export const defaultSettings: Settings = { sensitivity: 30, invertScroll: false };
export const emptyDevices: Devices = { computers: [], selected: null };
const devicesKey = 'saved-computers';
const legacyComputerKey = 'paired-computer';
const settingsKey = 'trackpad-settings';

function decode(stored: string | null): unknown {
  try {
    return stored === null ? null : JSON.parse(stored);
  } catch {
    return null;
  }
}

function parseDevices(value: unknown): Devices {
  if (!value || typeof value !== 'object' || !('computers' in value) || !Array.isArray(value.computers)) {
    return emptyDevices;
  }
  const byAddress = new Map<string, SavedComputer>();
  for (const entry of value.computers) {
    const computer = parseComputer(entry);
    if (computer) {
      const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 48) : '';
      byAddress.set(computer.address, { ...computer, name: name || undefined });
    }
  }
  const computers = [...byAddress.values()];
  const selected = 'selected' in value && typeof value.selected === 'string' ? parseAddress(value.selected) : null;
  return {
    computers,
    selected: selected && byAddress.has(selected) ? selected : computers[0]?.address ?? null,
  };
}

async function loadDevices() {
  const stored = await SecureStore.getItemAsync(devicesKey);
  if (stored !== null) return parseDevices(decode(stored));
  const legacy = parseComputer(decode(await SecureStore.getItemAsync(legacyComputerKey)));
  if (!legacy) return emptyDevices;
  const migrated = { computers: [legacy], selected: legacy.address };
  await saveDevices(migrated);
  await SecureStore.deleteItemAsync(legacyComputerKey).catch(() => {});
  return migrated;
}

export async function load() {
  const [devices, settings] = await Promise.all([
    loadDevices(),
    AsyncStorage.getItem(settingsKey),
  ]);
  const value = decode(settings);
  const saved = value && typeof value === 'object' ? value : {};
  const sensitivity = 'sensitivity' in saved ? saved.sensitivity : null;
  return {
    devices,
    settings: {
      sensitivity: typeof sensitivity === 'number' && Number.isInteger(sensitivity) && sensitivity >= 0 && sensitivity <= 100
        ? Math.min(sensitivity, maxSensitivityProgress) : defaultSettings.sensitivity,
      invertScroll: 'invertScroll' in saved && saved.invertScroll === true,
    },
  };
}

export function saveDevices(devices: Devices) {
  return SecureStore.setItemAsync(devicesKey, JSON.stringify(devices));
}

export function saveSettings(settings: Settings) {
  return AsyncStorage.setItem(settingsKey, JSON.stringify(settings));
}
