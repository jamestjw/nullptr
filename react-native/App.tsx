import Slider from '@react-native-community/slider';
import { requireNativeView } from 'expo';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Touchpad from './src/Touchpad';
import type { InputEvent } from './src/Touchpad';
import { connect, pair, parsePairingQr } from './src/connection';
import type { Computer, ConnectionStatus } from './src/connection';
import { keyboardIssues, keyboardRecords, specialKeys } from './src/keyboard';
import type { KeyboardEvent, KeyboardIssue, KeyboardKey } from './src/keyboard';
import type { MediaKey } from './src/media';
import { microphoneAvailable, startMicrophone, stopMicrophone, useMicrophoneStatus } from './src/microphone';
import { defaultSettings, emptyDevices, load, maxSensitivityProgress, saveDevices, saveSettings } from './src/storage';
import type { Devices, SavedComputer, Settings } from './src/storage';

type Screen = 'loading' | 'pairing' | 'trackpad' | 'devices' | 'settings' | 'error';
type PairingStatus =
  | { kind: 'idle' | 'scanning' }
  | { kind: 'pairing' | 'error'; message: string };

type LiveKeyboardHandle = {
  tap: (key: KeyboardKey) => Promise<void>;
  preparePointerPress: (id: number) => Promise<void>;
};
type LiveKeyboardEvent =
  | { type: 'text'; value: string }
  | { type: 'keyTap'; value: KeyboardKey }
  | { type: 'pointerReady'; value: number };
type PendingPointerPress = { id: number; ready: boolean; events: InputEvent[] };

const desktopKeys: KeyboardKey[] = ['escape', 'tab', 'backspace', 'enter'];
const directionKeys: KeyboardKey[] = ['left', 'up', 'down', 'right'];

const LiveKeyboard = Platform.OS === 'android' ? requireNativeView<ViewProps & {
  ref: React.Ref<LiveKeyboardHandle>;
  active: boolean;
  onInput: (event: { nativeEvent: LiveKeyboardEvent }) => void;
  onDismiss: () => void;
}>('TrackpadKeyboard') : null;

const palette = {
  background: '#11161c',
  accent: '#a8e9ca',
  text: '#ecf3f9',
  muted: '#aab7c3',
  button: '#25303b',
  error: '#ffb3ab',
};

function Button({
  label,
  onPress,
  primary = false,
  disabled = false,
  accessibilityLabel = label,
  style,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        style,
        primary && styles.primary,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

function VolumeSegment({
  label,
  accessibilityLabel,
  disabled,
  repeats,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  repeats: boolean;
  onPress: () => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const repeated = useRef(false);
  const press = useRef(onPress);
  press.current = onPress;
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);

  function start() {
    repeated.current = false;
    const schedule = (delay: number) => {
      timer.current = setTimeout(() => {
        repeated.current = true;
        press.current();
        schedule(150);
      }, delay);
    };
    schedule(400);
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={repeats ? start : undefined}
      onPressOut={repeats ? stop : undefined}
      onPress={() => {
        if (!repeated.current) onPress();
      }}
      style={({ pressed }) => [styles.volumeSegment, (pressed || disabled) && styles.dimmed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function VolumeControls({ disabled, send }: { disabled: boolean; send: (key: MediaKey) => void }) {
  return (
    <View style={styles.volumeControls}>
      <VolumeSegment label="−" accessibilityLabel="Volume down" disabled={disabled} repeats onPress={() => send('volumeDown')} />
      <View style={styles.volumeDivider} />
      <VolumeSegment label="Mute" accessibilityLabel="Mute computer" disabled={disabled} repeats={false} onPress={() => send('mute')} />
      <View style={styles.volumeDivider} />
      <VolumeSegment label="+" accessibilityLabel="Volume up" disabled={disabled} repeats onPress={() => send('volumeUp')} />
    </View>
  );
}

function Heading({ title }: { title: string }) {
  return (
    <View style={styles.heading}>
      <Text style={styles.brand}>NULLPTR</Text>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    </View>
  );
}

function PairingScreen({
  savedAddress,
  canCancel,
  onPaired,
  onCancel,
}: {
  savedAddress: string | null;
  canCancel: boolean;
  onPaired: (computer: Computer) => Promise<void>;
  onCancel: () => void;
}) {
  const [address, setAddress] = useState(savedAddress ?? '');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<PairingStatus>({ kind: 'idle' });
  const [permission, requestPermission] = useCameraPermissions();
  const operation = useRef(false);
  const scanning = useRef(false);
  const busy = status.kind === 'scanning' || status.kind === 'pairing';

  async function scan() {
    if (operation.current) return;
    operation.current = true;
    Keyboard.dismiss();
    try {
      if (!(permission?.granted || (await requestPermission()).granted)) {
        setStatus({ kind: 'error', message: 'Allow camera access in your phone settings, or pair manually.' });
        return;
      }
      scanning.current = true;
      setStatus({ kind: 'scanning' });
    } catch {
      setStatus({ kind: 'error', message: 'Could not open the QR scanner.' });
    } finally {
      operation.current = false;
    }
  }

  async function submit(qr?: string) {
    if (operation.current || (qr !== undefined && !scanning.current)) return;
    scanning.current = false;
    operation.current = true;
    try {
      Keyboard.dismiss();
      const details = qr === undefined ? { address, code, fallback: undefined } : parsePairingQr(qr);
      if (qr !== undefined) {
        setAddress(details.address);
        setCode(details.code);
      }
      setStatus({ kind: 'pairing', message: `Pairing with ${details.address.trim()}…` });
      const computer = await pair(details.address, details.code, details.fallback);
      await onPaired(computer);
    } catch (error) {
      setStatus({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not pair with the computer.',
      });
    } finally {
      operation.current = false;
    }
  }

  useEffect(() => {
    if (!canCancel) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!operation.current) onCancel();
      return true;
    });
    return () => back.remove();
  }, [canCancel, onCancel]);

  function closeScanner(next: PairingStatus) {
    if (!scanning.current) return;
    scanning.current = false;
    setStatus(next);
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Heading title="Pair a computer" />
      <Text style={styles.muted}>Run the companion on your computer with Tailscale connected.</Text>
      <Button label="Scan pairing QR" onPress={scan} disabled={busy} />
      {status.kind === 'scanning' && (
        <Modal onRequestClose={() => closeScanner({ kind: 'idle' })}>
          <SafeAreaView style={[styles.root, styles.content]}>
            <Text style={styles.label}>Scan the QR code printed by the companion</Text>
            <CameraView
              style={styles.pad}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => { void submit(data); }}
              onMountError={() => closeScanner({ kind: 'error', message: 'Could not open the QR scanner.' })}
            />
            <Button label="Cancel" onPress={() => closeScanner({ kind: 'idle' })} />
          </SafeAreaView>
        </Modal>
      )}
      <Text style={styles.muted}>Or enter the details manually</Text>
      <View style={styles.field}>
        <Text style={styles.label}>Tailscale address</Text>
        <TextInput
          accessibilityLabel="Tailscale address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          keyboardType="url"
          onChangeText={setAddress}
          placeholder="computer.tailnet.ts.net"
          placeholderTextColor={palette.muted}
          style={styles.input}
          value={address}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Pairing code</Text>
        <TextInput
          accessibilityLabel="Pairing code"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          keyboardType="visible-password"
          maxLength={12}
          onChangeText={setCode}
          onSubmitEditing={() => submit()}
          placeholder="12 characters"
          placeholderTextColor={palette.muted}
          style={styles.input}
          value={code}
        />
      </View>
      {'message' in status && (
        <Text accessibilityLiveRegion="polite" style={[styles.muted, status.kind === 'error' && styles.error]}>
          {status.message}
        </Text>
      )}
      <Button label="Pair computer" primary onPress={() => submit()} disabled={busy} />
      {canCancel && <Button label="Back to devices" onPress={onCancel} disabled={busy} />}
    </ScrollView>
  );
}

function DevicesScreen({
  devices, onAdd, onUse, onRename, onForget, onBack,
}: {
  devices: Devices;
  onAdd: (address?: string) => void;
  onUse: (address: string) => Promise<void>;
  onRename: (address: string, name: string) => Promise<void>;
  onForget: (address: string) => Promise<void>;
  onBack: () => void;
}) {
  const [editing, setEditing] = useState<{ computer: SavedComputer; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy.current) {
        if (editing) setEditing(null);
        else onBack();
      }
      return true;
    });
    return () => back.remove();
  }, [editing, onBack]);

  async function persist(change: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(false);
    try {
      await change();
      setEditing(null);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function manage(computer: SavedComputer) {
    const label = computer.name ?? computer.address;
    Alert.alert(label, undefined, [
      { text: 'Rename', onPress: () => setEditing({ computer, name: computer.name ?? '' }) },
      { text: 'Pair again', onPress: () => onAdd(computer.address) },
      {
        text: 'Forget', style: 'destructive', onPress: () => {
          Alert.alert(`Forget ${label}?`, "You'll need a new pairing code to use this computer again.", [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Forget', style: 'destructive', onPress: () => { void persist(() => onForget(computer.address)); } },
          ]);
        },
      },
    ], { cancelable: true });
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
      <Heading title="Devices" />
      <Button label="Add computer" primary disabled={saving} onPress={() => onAdd()} />
      {error && <Text accessibilityLiveRegion="polite" style={styles.error}>Could not save your devices.</Text>}
      {devices.computers.map(computer => {
        const active = devices.selected === computer.address;
        const label = computer.name ?? computer.address;
        return (
          <View key={computer.address} style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            {computer.name && <Text style={styles.muted}>{computer.address}</Text>}
            {active && <Text style={styles.connected}>Current computer</Text>}
            {editing?.computer.address === computer.address ? (
              <>
                <TextInput
                  accessibilityLabel="Computer name"
                  autoFocus
                  maxLength={48}
                  editable={!saving}
                  placeholder={computer.address}
                  placeholderTextColor={palette.muted}
                  style={styles.input}
                  value={editing.name}
                  onChangeText={name => setEditing({ computer, name })}
                />
                <View style={styles.row}>
                  <Button label="Save" disabled={saving} onPress={() => persist(() => onRename(computer.address, editing.name))} />
                  <Button label="Cancel" disabled={saving} onPress={() => setEditing(null)} />
                </View>
              </>
            ) : (
              <View style={styles.row}>
                {!active && <Button label="Use" accessibilityLabel={`Use ${label}`} disabled={saving} onPress={() => persist(() => onUse(computer.address))} />}
                <Button label="Manage" accessibilityLabel={`Manage ${label}`} disabled={saving} onPress={() => manage(computer)} />
              </View>
            )}
          </View>
        );
      })}
      <Button label="Back to trackpad" disabled={saving} onPress={onBack} />
    </ScrollView>
  );
}

function SettingsScreen({
  settings,
  onChange,
  onBack,
}: {
  settings: Settings;
  onChange: (update: (previous: Settings) => Settings) => void;
  onBack: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Heading title="Settings" />
      <Text style={styles.label}>Pointer sensitivity · {40 + settings.sensitivity * 2}%</Text>
      <Slider
        accessibilityLabel="Pointer sensitivity"
        minimumValue={0}
        maximumValue={maxSensitivityProgress}
        step={1}
        value={settings.sensitivity}
        minimumTrackTintColor={palette.accent}
        maximumTrackTintColor={palette.button}
        thumbTintColor={palette.accent}
        onValueChange={sensitivity => onChange(previous => ({ ...previous, sensitivity }))}
      />
      <View style={styles.row}>
        <Text style={styles.label}>Invert scroll</Text>
        <Switch
          accessibilityLabel="Invert scroll"
          value={settings.invertScroll}
          onValueChange={invertScroll => onChange(previous => ({ ...previous, invertScroll }))}
        />
      </View>
      <Text style={styles.muted}>Reverse the direction of two-finger scrolling.</Text>
      <Button label="Back to trackpad" onPress={onBack} />
    </ScrollView>
  );
}

export default function App() {
  useKeepAwake();
  const [screen, setScreen] = useState<Screen>('loading');
  const [devices, setDevices] = useState(emptyDevices);
  const [pairingAddress, setPairingAddress] = useState<string | null>(null);
  const [settings, setSettings] = useState(defaultSettings);
  const [settingsError, setSettingsError] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>({ kind: 'IDLE' });
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [keyboardNotice, setKeyboardNotice] = useState<string | null>(null);
  const microphone = useMicrophoneStatus();
  const [microphoneDenied, setMicrophoneDenied] = useState(false);
  const connection = useRef<ReturnType<typeof connect> | null>(null);
  const liveKeyboard = useRef<LiveKeyboardHandle | null>(null);
  const pendingPointer = useRef<PendingPointerPress[]>([]);
  const pointerPressId = useRef(0);
  const settingsWrites = useRef(Promise.resolve());
  const computer = devices.computers.find(item => item.address === devices.selected);
  const address = computer?.address;
  const token = computer?.token;
  const label = computer?.name ?? address;
  const wantsConnection = screen === 'trackpad' || screen === 'settings' || screen === 'devices';
  const keyboardReady = status.kind === 'CONNECTED' && status.keyboard;
  const mediaReady = status.kind === 'CONNECTED' && status.media;
  const microphoneRunning = microphone.state !== 'off';
  const microphoneSupport = status.kind === 'CONNECTED' ? status.microphone : null;
  const showMicrophone = microphoneAvailable && (microphoneRunning || microphoneSupport !== false);
  const liveKeyboardOpen = !!LiveKeyboard && keyboardOpen && keyboardReady;

  const setLiveKeyboard = useCallback((view: LiveKeyboardHandle | null) => {
    liveKeyboard.current = view;
    if (!view) pendingPointer.current = [];
  }, []);

  function releasePointerPress(id: number) {
    const queue = pendingPointer.current;
    const press = queue.find(item => item.id === id);
    if (!press) return;
    press.ready = true;
    while (queue[0]?.ready) {
      for (const event of queue.shift()!.events) connection.current?.send(event);
    }
  }

  function sendPointer(event: InputEvent) {
    const keyboard = liveKeyboard.current;
    const queue = pendingPointer.current;
    if (keyboard && event.type === 'button' && event.down) {
      // Keep the click and any following drag events behind the IME's final text.
      const id = ++pointerPressId.current;
      queue.push({ id, ready: false, events: [event] });
      keyboard.preparePointerPress(id).catch(() => releasePointerPress(id));
    } else if (queue.length) {
      queue[queue.length - 1].events.push(event);
    } else {
      connection.current?.send(event);
    }
  }

  function handleLiveInput({ nativeEvent }: { nativeEvent: LiveKeyboardEvent }) {
    const { type, value } = nativeEvent;
    if (type === 'pointerReady') {
      releasePointerPress(value);
      return;
    }
    const event: KeyboardEvent = type === 'text' ? { type, text: value } : { type, key: value };
    if (!connection.current?.send(event)) {
      setKeyboardNotice('Input was not sent. Reconnect and type it again.');
    }
  }

  function tapSpecialKey(key: KeyboardKey) {
    const keyboard = liveKeyboard.current;
    if (keyboard) {
      keyboard.tap(key).catch(() => setKeyboardNotice('Input was not sent. Try again.'));
    } else {
      connection.current?.send({ type: 'keyTap', key });
    }
  }

  async function toggleMicrophone() {
    setMicrophoneDenied(false);
    if (microphoneRunning) {
      stopMicrophone();
    } else if (address && token) {
      setMicrophoneDenied(!await startMicrophone({ address, token }, computer.name ?? address));
    }
  }

  function renderSpecialKey(key: KeyboardKey) {
    return (
      <Button
        key={key}
        label={specialKeys[key]}
        accessibilityLabel={key}
        onPress={() => tapSpecialKey(key)}
        style={keyboardOpen ? styles.keyboardKey : undefined}
      />
    );
  }

  function sendDraft() {
    let end = 0;
    for (const record of keyboardRecords(draft)) {
      if (!connection.current?.send(record.event)) {
        setDraft(draft.slice(end));
        setKeyboardNotice('The remaining text was kept. Reconnect and tap Send to try again.');
        return;
      }
      end = record.end;
    }
    setDraft('');
  }

  useEffect(() => {
    let active = true;
    load().then(saved => {
      if (!active) return;
      setDevices(saved.devices);
      setSettings(saved.settings);
      setScreen(saved.devices.selected ? 'trackpad' : 'pairing');
    }).catch(() => {
      if (active) setScreen('error');
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!wantsConnection || !address || !token) return;
    const paired = { address, token };
    function update(state: string | null) {
      if (state === 'active') {
        connection.current ??= connect(paired, setStatus, (issue: KeyboardIssue) => {
          setKeyboardNotice(keyboardIssues[issue]);
        });
      } else {
        connection.current?.stop();
        connection.current = null;
        setStatus({ kind: 'IDLE' });
      }
    }
    const subscription = AppState.addEventListener('change', update);
    update(AppState.currentState);
    return () => {
      subscription.remove();
      connection.current?.stop();
      connection.current = null;
    };
  }, [address, token, wantsConnection]);

  async function updateDevices(next: Devices) {
    await saveDevices(next);
    if (next.selected !== devices.selected ||
        next.computers.find(item => item.address === next.selected)?.token !== token) {
      connection.current?.stop();
      connection.current = null;
      stopMicrophone();
      setStatus({ kind: 'IDLE' });
      setDraft('');
      setKeyboardNotice(null);
      setKeyboardOpen(false);
    }
    setDevices(next);
  }

  function showPairing(target?: string) {
    connection.current?.stop();
    connection.current = null;
    stopMicrophone();
    setStatus({ kind: 'IDLE' });
    setPairingAddress(target ?? null);
    setScreen('pairing');
  }

  useEffect(() => {
    if (screen === 'trackpad' && keyboardReady) return;
    setKeyboardOpen(false);
  }, [screen, keyboardReady]);

  useEffect(() => {
    if (!keyboardNotice) return;
    const timeout = setTimeout(() => setKeyboardNotice(null), 5000);
    return () => clearTimeout(timeout);
  }, [keyboardNotice]);

  useEffect(() => {
    if (!wantsConnection) return;
    settingsWrites.current = settingsWrites.current.then(async () => {
      try {
        await saveSettings(settings);
        setSettingsError(false);
      } catch {
        setSettingsError(true);
      }
    });
  }, [settings, wantsConnection]);

  useEffect(() => {
    if (screen !== 'settings') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen('trackpad');
      return true;
    });
    return () => back.remove();
  }, [screen]);

  const outdated = [
    !keyboardReady && 'Keyboard',
    !mediaReady && 'volume control',
    microphoneAvailable && microphoneSupport === null && "your phone's microphone",
  ].filter(Boolean);
  const microphoneNotice = microphoneDenied ? 'Allow microphone access in your phone settings.' : {
    off: microphone.error,
    connecting: 'Connecting the microphone…',
    on: 'Microphone on. Choose “nullptr phone microphone” as the input on your computer.',
  }[microphone.state];
  const statusText: Record<ConnectionStatus['kind'], string> = {
    IDLE: label ? `Saved computer · ${label}` : 'No computer paired',
    CONNECTING: `Connecting to ${label}…`,
    CONNECTED: outdated.length ? `Connected · ${label}\nUpdate the companion to use ${outdated.join(' and ')}.`
      : `Connected · ${label}`,
    RETRYING: 'Connection lost. Retrying…',
    UNPAIRED: 'Pairing expired or was replaced. Pair again.',
    UPDATE_REQUIRED: 'Update the companion on your computer.',
  };

  return (
    <SafeAreaProvider style={styles.root}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <SafeAreaView
          style={[styles.content, liveKeyboardOpen && styles.typingContent]}
          edges={liveKeyboardOpen ? ['top', 'left', 'right'] : undefined}
        >
          {settingsError && <Text style={styles.error}>Could not save trackpad settings.</Text>}
          {screen === 'error' && <Text style={styles.error}>Could not load the saved trackpad settings.</Text>}
          {screen === 'pairing' && (
            <PairingScreen
              savedAddress={pairingAddress}
              canCancel={devices.selected !== null}
              onPaired={async pairedComputer => {
                const existing = devices.computers.find(item => item.address === pairedComputer.address);
                const computers = existing
                  ? devices.computers.map(item => item === existing ? { ...pairedComputer, name: item.name } : item)
                  : [...devices.computers, pairedComputer];
                await updateDevices({ computers, selected: pairedComputer.address });
                setScreen('trackpad');
              }}
              onCancel={() => setScreen('devices')}
            />
          )}
          {screen === 'devices' && (
            <DevicesScreen
              devices={devices}
              onBack={() => setScreen('trackpad')}
              onAdd={showPairing}
              onUse={async selected => {
                await updateDevices({ ...devices, selected });
                setScreen('trackpad');
              }}
              onRename={(address, name) => updateDevices({
                ...devices,
                computers: devices.computers.map(item =>
                  item.address === address ? { ...item, name: name.trim() || undefined } : item),
              })}
              onForget={async address => {
                const computers = devices.computers.filter(item => item.address !== address);
                const selected = devices.selected === address ? computers[0]?.address ?? null : devices.selected;
                await updateDevices({ computers, selected });
                if (!selected) showPairing();
              }}
            />
          )}
          {screen === 'trackpad' && (
            <>
              {!liveKeyboardOpen && (
                <>
                  <View style={styles.row}>
                    <Heading title="Trackpad" />
                    <Button label="Devices" onPress={() => setScreen('devices')} />
                    <Button label="Settings" onPress={() => setScreen('settings')} />
                  </View>
                  <Text accessibilityLiveRegion="polite" style={[styles.muted, status.kind === 'CONNECTED' && styles.connected]}>
                    {statusText[status.kind]}
                  </Text>
                  {showMicrophone && (
                    <View style={styles.row}>
                      <Button
                        label={microphoneRunning ? 'Turn mic off' : 'Use as mic'}
                        primary={microphoneRunning}
                        disabled={!microphoneRunning && !microphoneSupport}
                        onPress={() => { void toggleMicrophone(); }}
                      />
                      {microphoneNotice && (
                        <Text accessibilityLiveRegion="polite" style={[styles.hint, styles.flexible]}>{microphoneNotice}</Text>
                      )}
                    </View>
                  )}
                </>
              )}
              <View style={[styles.pad, liveKeyboardOpen && styles.typingPad]}>
                <Touchpad
                  enabled={status.kind === 'CONNECTED'}
                  sensitivity={0.4 + settings.sensitivity / 50}
                  invertScroll={settings.invertScroll}
                  send={sendPointer}
                />
              </View>
              {!liveKeyboardOpen && (
                <Text style={styles.hint}>Tap to click · Hold to drag · Two fingers to scroll or right-click</Text>
              )}
              {keyboardOpen && keyboardReady ? (
                <View style={styles.keyboardRows}>
                  <View style={styles.keyboardRow}>{desktopKeys.map(renderSpecialKey)}</View>
                  <View style={styles.keyboardRow}>
                    <Button
                      label="Hide"
                      accessibilityLabel="Hide keyboard"
                      onPress={() => setKeyboardOpen(false)}
                      style={styles.keyboardKey}
                    />
                    {directionKeys.map(renderSpecialKey)}
                  </View>
                </View>
              ) : (
                <View style={styles.row}>
                  <Button
                    label="Keyboard"
                    disabled={!keyboardReady}
                    onPress={() => setKeyboardOpen(true)}
                  />
                  <VolumeControls
                    disabled={!mediaReady}
                    send={key => connection.current?.send({ type: 'mediaKey', key })}
                  />
                  {keyboardReady && (
                    <ScrollView
                      horizontal
                      accessibilityLabel="Special keys"
                      keyboardShouldPersistTaps="always"
                      contentContainerStyle={styles.row}
                    >
                      {(Object.keys(specialKeys) as KeyboardKey[]).map(renderSpecialKey)}
                    </ScrollView>
                  )}
                </View>
              )}
              {LiveKeyboard && keyboardReady && (
                <LiveKeyboard
                  ref={setLiveKeyboard}
                  style={styles.liveKeyboard}
                  active={keyboardOpen}
                  onInput={handleLiveInput}
                  onDismiss={() => setKeyboardOpen(false)}
                />
              )}
              {!LiveKeyboard && keyboardOpen && keyboardReady && (
                <View style={styles.row}>
                  <TextInput
                    accessibilityLabel="Text to send to the desktop"
                    autoFocus
                    multiline
                    placeholder="Type text to send"
                    placeholderTextColor={palette.muted}
                    style={[styles.input, styles.draft]}
                    value={draft}
                    onChangeText={setDraft}
                  />
                  <Button label="Send" primary disabled={!draft} onPress={sendDraft} />
                </View>
              )}
              {keyboardNotice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{keyboardNotice}</Text>}
            </>
          )}
          {screen === 'settings' && (
            <SettingsScreen settings={settings} onChange={setSettings} onBack={() => setScreen('trackpad')} />
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  content: { flex: 1, paddingHorizontal: 20, paddingVertical: 16, gap: 10 },
  typingContent: { paddingVertical: 8, gap: 8 },
  form: { gap: 14, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  keyboardRows: { gap: 6 },
  keyboardRow: { flexDirection: 'row', gap: 6 },
  keyboardKey: { flex: 1, minHeight: 44, paddingHorizontal: 4 },
  heading: { flexGrow: 1, flexShrink: 1 },
  brand: { color: palette.accent, fontSize: 12, fontWeight: '700' },
  title: { color: palette.text, fontSize: 28, fontWeight: '700', marginTop: 4 },
  label: { color: palette.text, fontSize: 16, flexShrink: 1 },
  muted: { color: palette.muted, fontSize: 14 },
  hint: { color: palette.muted, fontSize: 13 },
  flexible: { flex: 1 },
  connected: { color: palette.accent },
  error: { color: palette.error },
  notice: { color: '#ffcd8e', fontSize: 13 },
  liveKeyboard: { position: 'absolute', width: 1, height: 1 },
  draft: { flex: 1, maxHeight: 100 },
  field: { gap: 4 },
  input: {
    color: palette.text,
    backgroundColor: palette.button,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 48,
    fontSize: 16,
  },
  button: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: palette.button,
  },
  volumeControls: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: palette.button,
  },
  volumeSegment: { minHeight: 48, minWidth: 52, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14 },
  volumeDivider: { width: 1, marginVertical: 12, backgroundColor: palette.background },
  buttonText: { color: palette.text, fontSize: 14 },
  primary: { backgroundColor: palette.accent },
  primaryText: { color: palette.background, fontWeight: '700' },
  dimmed: { opacity: 0.6 },
  pad: { flex: 1, marginTop: 4 },
  typingPad: { marginTop: 0 },
});
