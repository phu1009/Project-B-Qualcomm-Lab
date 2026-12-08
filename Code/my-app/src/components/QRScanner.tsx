import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { File } from 'expo-file-system';
import {
  CameraView,
  useCameraPermissions,
  type CameraCapturedPicture,
  type BarcodeScanningResult,
} from 'expo-camera';
import { router, useIsFocused } from 'expo-router';
import { ApiError, getErrorMessage } from '@/api/client';
import {
  getAvailableKitsApi,
  resolveUnitApi,
  verifyKitFrameApi,
  verifySingleFrameApi,
  type AvailableKit,
  type KitScanResult,
  type ResolvedUnit,
  type ScanConfirmation,
  type ScanPurpose,
  type SingleScanResult,
} from '@/api/reservation.api';
import { AppButton } from '@/components/ui/AppButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Colors, Spacing } from '@/constants/theme';
import { Brand } from '@/constants/brand';
import { parseQrToken } from '@/utils/qr';
import { useCameraOwnership } from './cameraOwner';
import { pressedLook } from '@/components/ui/pressedLook';

export interface QRScannerHandle {
  // Stops the capture loop, waits for a photo that is still being taken, then
  // turns the camera off. Call before closing the screen that hosts the scanner.
  stop: () => Promise<void>;
}

interface QRScannerProps {
  ref?: Ref<QRScannerHandle>;
  purpose: ScanPurpose;
  // Required for returns: the loan being closed. A single item's scanned QR must be
  // its unit; a kit is checked by contents only, so the camera starts counting at once.
  reservation?: { id: number; itemUnitId: number; isKit: boolean; itemName: string };
  actionLabel: string;
  busy: boolean;
  error: string | null;
  onConfirm: (confirmation: ScanConfirmation) => void;
  // 'dark': full-screen scan page from the design (black, red corner brackets).
  variant?: 'light' | 'dark';
  // Checkout only: the tab to open on, e.g. 'kit' when an approved request is for a kit.
  initialMode?: ScanMode;
}

// Red corner brackets and a moving red line over the camera (design: scan screen).
function ScanFrame() {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(progress, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [progress]);
  const top = useMemo(() => progress.interpolate({ inputRange: [0, 1], outputRange: [0, 236] }), [progress]);
  return (
    <View pointerEvents="none" style={styles.frameBox}>
      <View style={[styles.corner, styles.cornerTL]} />
      <View style={[styles.corner, styles.cornerTR]} />
      <View style={[styles.corner, styles.cornerBL]} />
      <View style={[styles.corner, styles.cornerBR]} />
      <Animated.View style={[styles.scanLine, { transform: [{ translateY: top }] }]} />
    </View>
  );
}

type ScannerPhase = 'scanning' | 'resolving' | 'polling' | 'official' | 'complete';
export type ScanMode = 'single' | 'kit';

interface ScanTarget extends ResolvedUnit {
  // Absent for a kit picked from the list and for kit returns.
  qrText?: string;
  token?: string;
}

function kitReturnTarget(reservation: QRScannerProps['reservation']): ScanTarget | null {
  if (!reservation?.isKit) return null;
  return {
    item_unit_id: reservation.itemUnitId,
    item_id: 0, // not needed for returns
    is_kit: true,
    item_name: reservation.itemName,
    status: 'Borrowed',
    slot_count: null,
  };
}

type FrameResult =
  | { kind: 'kit'; result: KitScanResult }
  | { kind: 'single'; result: SingleScanResult };

const SUCCESS_FRAMES_REQUIRED = 3;
const POLL_DELAY_MS = 400;
// Keep these a little above the backend's SCAN_PREVIEW_TIMEOUT_MS /
// SCAN_OFFICIAL_TIMEOUT_MS (defaults 3 s / 15 s) so the backend answers first.
// EXPO_PUBLIC_* values are inlined at bundle time: restart Expo after changing them.
function timeoutFromEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
const PREVIEW_TIMEOUT_MS = timeoutFromEnv(process.env.EXPO_PUBLIC_SCAN_PREVIEW_TIMEOUT_MS, 4000);
const OFFICIAL_TIMEOUT_MS = timeoutFromEnv(process.env.EXPO_PUBLIC_SCAN_OFFICIAL_TIMEOUT_MS, 17000);
const BORROWABLE = ['Available', 'Needs Checking'];

function parsePictureSize(value: string): { value: string; width: number; height: number } | null {
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (!match) return null;
  return { value, width: Number(match[1]), height: Number(match[2]) };
}

// One size for the whole scan, closest to Full HD. On iOS pictureSize sets the camera
// session preset, so it is also the live preview's resolution: 640x480 made the
// preview blurry and the frames too coarse for a small QR sticker. Not switching
// sizes for the official frame also keeps the camera (and its focus) running.
const SCAN_SIZE = { width: 1920, height: 1080 };

function chooseScanSize(sizes: string[]): string | null {
  const parsed = sizes.map(parsePictureSize).filter((size) => size !== null);
  parsed.sort(
    (left, right) =>
      Math.abs(left.width - SCAN_SIZE.width) - Math.abs(right.width - SCAN_SIZE.width)
      || Math.abs(left.height - SCAN_SIZE.height) - Math.abs(right.height - SCAN_SIZE.height),
  );
  return parsed[0]?.value ?? null;
}

const CAPTURE_SETTLE_LIMIT_MS = 3000;

// Renders nothing; tells the parent when the camera it sits next to unmounts, so a
// remounted camera is never treated as ready before it reports onCameraReady again.
function OnUnmount({ run }: { run: () => void }) {
  useEffect(() => () => run(), [run]);
  return null;
}

async function removeTemporaryCapture(picture: CameraCapturedPicture) {
  if (Platform.OS === 'web' || !picture.uri.startsWith('file://')) return;
  const file = new File(picture.uri);
  if (file.exists) file.delete();
}

function frameMessage(frame: FrameResult, purpose: ScanPurpose): string {
  if (frame.kind === 'kit') {
    const r = frame.result;
    if (r.status === 'unsure') return 'Tilt the box so its contents can be checked clearly.';
    if (r.status === 'wrong') return 'The counts do not match the kit slots. Reframe and scan again.';
    if (purpose === 'checkout' && r.fully_empty) return 'This kit is completely empty and cannot be borrowed.';
    if (purpose === 'return' && r.return_flag === 'count_mismatch')
      return 'The kit contents differ from when you borrowed it.';
    return 'Counts look clear.';
  }
  const r = frame.result;
  if (r.status === 'wrong') return `The camera sees ${r.detected_item_class}, which is not this item.`;
  if (r.status === 'unsure') return 'Keep one item and its QR code clearly in frame.';
  return 'The QR code and the item match.';
}

function scanIdOf(frame: FrameResult): number | null {
  return frame.kind === 'kit' ? frame.result.kit_scan_id : frame.result.single_scan_id;
}

export function QRScanner({
  ref,
  purpose,
  reservation,
  actionLabel,
  busy,
  error,
  onConfirm,
  variant = 'light',
  initialMode,
}: QRScannerProps) {
  const dark = variant === 'dark';
  const secondary = dark ? 'outline-light' : 'secondary';
  const [permission, requestPermission] = useCameraPermissions();
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  // Outside class without an approved request: offer the request form for this item.
  const [requestItemId, setRequestItemId] = useState<number | null>(null);
  const initialTarget = purpose === 'return' ? kitReturnTarget(reservation) : null;
  const startMode: ScanMode = initialTarget ? 'kit' : purpose === 'checkout' && initialMode ? initialMode : 'single';
  const [mode, setMode] = useState<ScanMode>(startMode);
  const [kits, setKits] = useState<AvailableKit[]>([]);
  const [kitsLoading, setKitsLoading] = useState(purpose === 'checkout' && startMode === 'kit');
  const [kitsError, setKitsError] = useState<string | null>(null);
  const [target, setTarget] = useState<ScanTarget | null>(initialTarget);
  const [phase, setPhase] = useState<ScannerPhase>(initialTarget ? 'polling' : 'scanning');
  const [cameraReady, setCameraReady] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [latest, setLatest] = useState<FrameResult | null>(null);
  const [consecutiveSuccesses, setConsecutiveSuccesses] = useState(0);
  const [confirmation, setConfirmation] = useState<ScanConfirmation | null>(null);
  const [pictureSize, setPictureSize] = useState<string | undefined>();
  const [cameraKey, setCameraKey] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [stopped, setStopped] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  // A photo the native camera is still taking, and the frame request in flight.
  const captureInFlight = useRef<Promise<unknown> | null>(null);
  const frameAbort = useRef<AbortController | null>(null);
  // Set while the loop must not start another capture (cancel, reset, stop).
  const halted = useRef(false);
  const cameraSizesLoaded = useRef(false);
  const permissionRequested = useRef(false);
  const targetRef = useRef<ScanTarget | null>(initialTarget);
  const resolvingRef = useRef(false);
  // Last time a different QR code was seen while checking this target.
  const foreignQrAt = useRef(0);
  const isFocused = useIsFocused();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => subscription.remove();
  }, []);

  const requestCameraPermission = useCallback(async () => {
    setPermissionError(null);
    setCameraError(null);
    try {
      const result = await requestPermission();
      if (!result.granted) setPermissionError('Camera permission was not granted.');
    } catch (requestError) {
      setPermissionError(getErrorMessage(requestError, 'Could not request camera permission.'));
    }
  }, [requestPermission]);

  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || permissionRequested.current) {
      return;
    }
    permissionRequested.current = true;
    void requestCameraPermission();
  }, [permission, requestCameraPermission]);

  const handleCameraReady = useCallback(async () => {
    if (!cameraSizesLoaded.current) {
      cameraSizesLoaded.current = true;
      try {
        const sizes = await cameraRef.current?.getAvailablePictureSizesAsync();
        const scanSize = sizes ? chooseScanSize(sizes) : null;
        if (scanSize && scanSize !== pictureSize) {
          setCameraReady(false);
          setPictureSize(scanSize);
          setCameraKey((key) => key + 1);
          return;
        }
      } catch (sizeError) {
        setCameraError(getErrorMessage(sizeError, 'Could not configure camera resolution.'));
        setCameraReady(false);
        return;
      }
    }
    setCameraReady(true);
  }, [pictureSize]);

  const loadKits = useCallback(async () => {
    setKitsLoading(true);
    setKitsError(null);
    try {
      setKits(await getAvailableKitsApi());
    } catch (loadError) {
      setKitsError(getErrorMessage(loadError, 'Could not load available kits.'));
    } finally {
      setKitsLoading(false);
    }
  }, []);

  // Opened straight on the Kit tab (Scan now on an approved kit request): list the kits at once.
  useEffect(() => {
    if (purpose !== 'checkout' || startMode !== 'kit') return undefined;
    let active = true;
    getAvailableKitsApi()
      .then((list) => { if (active) setKits(list); })
      .catch((loadError) => {
        if (active) setKitsError(getErrorMessage(loadError, 'Could not load available kits.'));
      })
      .finally(() => { if (active) setKitsLoading(false); });
    return () => { active = false; };
    // Only on the first render: later tab changes load the kits themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Kits have no QR sticker: for checkout the student picks the box from the list.
  const kitPickerVisible = purpose === 'checkout' && mode === 'kit' && target === null;

  const selectKit = (kit: AvailableKit) => {
    const next: ScanTarget = {
      item_unit_id: kit.unit_id,
      item_id: kit.item_id,
      is_kit: true,
      item_name: kit.item_name,
      status: kit.status,
      slot_count: kit.slot_count,
    };
    targetRef.current = next;
    foreignQrAt.current = 0;
    setTarget(next);
    setLatest(null);
    setScanError(null);
    setConsecutiveSuccesses(0);
    setPhase('polling');
  };

  const resolveTarget = useCallback(async (qrText: string, token: string) => {
    resolvingRef.current = true;
    setPhase('resolving');
    setScanError(null);
    try {
      const unit = await resolveUnitApi(qrText);
      if (purpose === 'return' && reservation && unit.item_unit_id !== reservation.itemUnitId) {
        throw new Error('This QR code belongs to a different item than the one you are returning.');
      }
      if (unit.is_kit) {
        throw new Error('Kits are not scanned by QR code. Switch to Kit mode and pick it from the list.');
      }
      if (purpose === 'checkout' && !BORROWABLE.includes(unit.status)) {
        throw new Error(`${unit.item_name} is not available to borrow right now.`);
      }
      const next = { ...unit, qrText, token };
      targetRef.current = next;
      foreignQrAt.current = 0;
      setTarget(next);
      setLatest(null);
      setConsecutiveSuccesses(0);
      setPhase('polling');
    } catch (resolveError) {
      setScanError(getErrorMessage(resolveError, 'Could not look up this QR code.'));
      setPhase('scanning');
    } finally {
      resolvingRef.current = false;
    }
  }, [purpose, reservation]);

  const handleBarcodeScanned = useCallback(({ data }: BarcodeScanningResult) => {
    const token = parseQrToken(data);
    const current = targetRef.current;
    if (current) {
      // Another sticker in view while checking: don't count this frame towards the streak.
      if (token && current.token && token !== current.token) foreignQrAt.current = Date.now();
      return;
    }
    if (resolvingRef.current || kitPickerVisible) return;
    if (!token) {
      setScanError('This is not a lab item QR code.');
      return;
    }
    void resolveTarget(data.trim(), token);
  }, [kitPickerVisible, resolveTarget]);

  // Self-throttling capture loop: one request in flight; N clear frames in a row,
  // then one higher-quality official frame (same camera size) that the server saves.
  useEffect(() => {
    if (phase !== 'polling' && phase !== 'official') return;
    if (!target || !cameraReady || !isFocused || !appActive || busy || cameraError) return;

    let cancelled = false;
    let controller: AbortController | null = null;
    let consecutive = 0;
    const official = phase === 'official';

    const captureFrame = async (): Promise<string> => {
      const camera = cameraRef.current;
      if (!camera) throw new Error('Camera is not ready.');
      const pending = camera.takePictureAsync({
        quality: official ? 0.9 : 0.4,
        base64: true,
        exif: false,
        shutterSound: false,
      });
      captureInFlight.current = pending;
      setCapturing(true);
      let picture: CameraCapturedPicture;
      try {
        picture = await pending;
      } finally {
        if (captureInFlight.current === pending) captureInFlight.current = null;
        setCapturing(false);
      }
      try {
        if (!picture.base64) throw new Error('Camera did not provide image data.');
        return picture.base64;
      } finally {
        await removeTemporaryCapture(picture).catch(() => undefined);
      }
    };

    const sendFrame = async (imageB64: string): Promise<FrameResult> => {
      controller = new AbortController();
      frameAbort.current = controller;
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller?.abort();
      }, official ? OFFICIAL_TIMEOUT_MS : PREVIEW_TIMEOUT_MS);
      const pickedKit = purpose === 'checkout' && target.is_kit;
      const request = {
        qrText: target.qrText,
        kitUnitId: pickedKit ? target.item_unit_id : undefined,
        imageB64,
        purpose,
        reservationId: reservation?.id,
        persist: official,
      };
      try {
        return target.is_kit
          ? { kind: 'kit', result: await verifyKitFrameApi(request, controller.signal) }
          : { kind: 'single', result: await verifySingleFrameApi(request, controller.signal) };
      } catch (requestError) {
        if (timedOut) throw new ApiError('The scanner took too long to answer.', 503);
        throw requestError;
      } finally {
        clearTimeout(timeout);
        controller = null;
        frameAbort.current = null;
      }
    };

    const finishOfficial = (frame: FrameResult) => {
      setPhase('complete');
      const scanId = scanIdOf(frame);
      // Borrowing and returning both need a scan that passed.
      if (!frame.result.confirmable || scanId === null) {
        setScanError(frameMessage(frame, purpose));
        return;
      }
      setConfirmation({
        qrText: target.qrText,
        unitId: target.item_unit_id,
        isKit: target.is_kit,
        ...(frame.kind === 'kit' ? { kitScanId: scanId } : { singleScanId: scanId }),
      });
    };

    const run = async () => {
      while (!cancelled && !halted.current) {
        const startedAt = Date.now();
        try {
          const imageB64 = await captureFrame();
          if (cancelled || halted.current) return;
          const frame = await sendFrame(imageB64);
          if (cancelled || halted.current) return;
          setLatest(frame);
          setScanError(null);
          if (official) {
            finishOfficial(frame);
            return;
          }
          const clean = frame.result.confirmable && foreignQrAt.current < startedAt;
          consecutive = clean ? consecutive + 1 : 0;
          setConsecutiveSuccesses(consecutive);
          if (consecutive >= SUCCESS_FRAMES_REQUIRED) {
            setConsecutiveSuccesses(0);
            setPhase('official');
            return;
          }
        } catch (requestError) {
          if (cancelled || halted.current) return;
          if (requestError instanceof ApiError && requestError.code === 'request_required') {
            setRequestItemId(target.item_id);
            setScanError(requestError.message);
            setPhase('complete');
            return;
          }
          consecutive = 0;
          setConsecutiveSuccesses(0);
          setScanError(getErrorMessage(requestError, 'Could not check this frame.'));
          if (official) {
            setPhase('complete');
            return;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_DELAY_MS));
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [
    appActive, busy, cameraError, cameraReady, isFocused,
    phase, purpose, reservation?.id, target,
  ]);

  // Halts the loop and waits (bounded) for a photo the camera is still taking, so the
  // native camera is never torn down mid-capture.
  const haltCapture = useCallback(async () => {
    halted.current = true;
    frameAbort.current?.abort();
    const pending = captureInFlight.current;
    if (pending) {
      await Promise.race([
        pending.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, CAPTURE_SETTLE_LIMIT_MS)),
      ]);
    }
  }, []);

  useImperativeHandle(ref, () => ({
    stop: async () => {
      await haltCapture();
      setStopped(true);
    },
  }), [haltCapture]);

  const markCameraGone = useCallback(() => setCameraReady(false), []);

  const resetScanner = async () => {
    await haltCapture();
    halted.current = false;
    // A kit return goes straight back to counting; everything else back to the QR/list step.
    targetRef.current = initialTarget;
    setTarget(initialTarget);
    setConfirmation(null);
    setLatest(null);
    setConsecutiveSuccesses(0);
    setScanError(null);
    setRequestItemId(null);
    setCameraError(null);
    setCameraReady(false);
    setCameraKey((key) => key + 1); // fresh camera session
    setPhase(initialTarget ? 'polling' : 'scanning');
    if (purpose === 'checkout' && mode === 'kit') void loadKits();
  };

  const switchMode = (next: ScanMode) => {
    if (busy || target !== null) return;
    setMode(next);
    setScanError(null);
    if (next === 'kit') void loadKits();
  };

  const retryCamera = () => {
    setCameraError(null);
    setCameraReady(false);
    setCameraKey((key) => key + 1);
  };

  const wantsCamera =
    permission?.granted === true
    && cameraError === null
    && isFocused
    && appActive
    && !busy
    && !kitPickerVisible
    && phase !== 'complete'
    && !stopped;
  // Keep the camera mounted until a photo in progress has finished, even if the
  // screen just lost focus; then release it.
  const cameraVisible = useCameraOwnership(wantsCamera || capturing);
  const showPermissionFallback =
    permission?.granted !== true || permissionError !== null || cameraError !== null;

  const guideText = !target
    ? 'Center the QR code sticker'
    : target.is_kit
      ? 'Frame the whole open kit'
      : 'Keep the item and its QR code in frame';

  const kitCounts = latest?.kind === 'kit' && latest.result.status !== 'unsure' ? (
    <Text style={[styles.countText, dark && styles.titleDark]}>
      {latest.result.empty_count} empty · {latest.result.sensor_count} sensor
      {' · '}{latest.result.two_sensor_count} 2xsensor
    </Text>
  ) : null;
  const detected = latest?.kind === 'single' && latest.result.detected_item_class ? (
    <Text style={[styles.countText, dark && styles.titleDark]}>Detected: {latest.result.detected_item_class}</Text>
  ) : null;

  return (
    <View style={[styles.container, dark && styles.containerDark]}>
      <Text style={[styles.title, dark && styles.titleDark]}>
        {target ? `${target.item_name} · Unit ${target.item_unit_id}` : 'Scan the QR code'}
      </Text>
      <Text style={[styles.description, dark && styles.descriptionDark]}>
        {target
          ? target.is_kit
            ? 'Open the kit and hold the camera over it until the counts are confirmed.'
            : 'Hold the item with its QR sticker visible until it is confirmed.'
          : kitPickerVisible
            ? 'Choose the kit box you are holding. Check that its unit number matches.'
            : 'Point the camera at the QR sticker on the item.'}
      </Text>

      {purpose === 'checkout' ? (
        <View style={[styles.modeSwitch, dark && styles.modeSwitchDark]} accessibilityRole="tablist">
          {(['single', 'kit'] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === value }}
              disabled={busy || target !== null}
              onPress={() => switchMode(value)}
              style={({ pressed }) => [styles.modeButton, mode === value && (dark ? styles.modeButtonSelectedDark : styles.modeButtonSelected), pressed && pressedLook]}
            >
              <Text style={[styles.modeText, mode === value && (dark ? styles.modeTextSelectedDark : styles.modeTextSelected)]}>
                {value === 'single' ? 'Single item' : 'Kit'}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {kitPickerVisible ? (
        <View style={styles.panel}>
          {kitsLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator accessibilityLabel="Loading available kits" />
              <Text style={styles.description}>Loading available kits...</Text>
            </View>
          ) : null}
          {kitsError ? <InlineNotice message={kitsError} tone="error" /> : null}
          {!kitsLoading && !kitsError && kits.length === 0 ? (
            <InlineNotice message="No kits are available to borrow right now." tone="info" />
          ) : null}
          {kits.map((kit) => (
            <Pressable
              key={kit.unit_id}
              accessibilityRole="button"
              disabled={busy || kitsLoading}
              onPress={() => selectKit(kit)}
              style={({ pressed }) => [styles.kitOption, dark && styles.kitOptionDark, pressed && pressedLook]}
            >
              <Text style={[styles.kitOptionTitle, dark && styles.titleDark]}>{kit.item_name} · Unit {kit.unit_id}</Text>
              <Text style={[styles.description, dark && styles.descriptionDark]}>
                {kit.kit_type_name} · {kit.slot_count} slots · {kit.status}
              </Text>
            </Pressable>
          ))}
          <AppButton
            label="Refresh kits"
            onPress={() => void loadKits()}
            busy={kitsLoading}
            disabled={kitsLoading}
            variant={secondary}
          />
        </View>
      ) : null}

      {kitPickerVisible ? null : permission === null ? (
        <View style={styles.loading}>
          <ActivityIndicator accessibilityLabel="Checking camera permission" />
          <Text style={styles.description}>Checking camera permission...</Text>
        </View>
      ) : cameraVisible ? (
        <View style={[styles.cameraFrame, dark && styles.cameraFrameDark]}>
          <CameraView
            key={cameraKey}
            ref={cameraRef}
            active={cameraVisible}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            // The loop takes a photo every ~0.5 s: no screen flash, no torch.
            animateShutter={false}
            flash="off"
            // iOS defaults to fixed focus; keep refocusing as the item moves.
            autofocus="on"
            facing={Platform.OS === 'web' ? 'front' : 'back'}
            onBarcodeScanned={handleBarcodeScanned}
            onCameraReady={() => void handleCameraReady()}
            onMountError={({ message }) => {
              setCameraReady(false);
              setCameraError(message);
            }}
            pictureSize={pictureSize}
            style={[styles.camera, dark && styles.cameraDark]}
          >
            <View pointerEvents="none" style={styles.guideLayer}>
              {dark ? <ScanFrame /> : <View style={styles.guideOutline} />}
              <Text style={styles.guideText}>{guideText}</Text>
            </View>
          </CameraView>
          <OnUnmount key={`unmount-${cameraKey}`} run={markCameraGone} />
          {!cameraReady || phase === 'resolving' ? (
            <View style={[styles.cameraLoading, dark && styles.cameraLoadingDark]}>
              <ActivityIndicator accessibilityLabel="Preparing camera" />
              <Text style={styles.loadingText}>
                {phase === 'resolving' ? 'Looking up QR code...' : 'Preparing camera...'}
              </Text>
            </View>
          ) : null}
        </View>
      ) : showPermissionFallback ? (
        <View style={styles.panel}>
          <InlineNotice
            message={
              permissionError
              || cameraError
              || (permission && !permission.granted && !permission.canAskAgain
                ? 'Allow camera access in your device settings, then retry.'
                : 'Camera permission is needed to scan QR codes.')
            }
            tone="error"
          />
          {permission?.granted ? (
            <AppButton label="Retry camera" onPress={retryCamera} variant={secondary} />
          ) : (
            <AppButton label="Allow camera" onPress={() => void requestCameraPermission()} variant={secondary} />
          )}
        </View>
      ) : null}

      {phase === 'polling' || phase === 'official' ? (
        <View style={styles.panel}>
          {latest ? (
            <InlineNotice
              message={phase === 'official' ? 'Looks good. Taking the final photo...' : frameMessage(latest, purpose)}
              tone={latest.result.confirmable ? 'success' : 'info'}
            />
          ) : (
            <InlineNotice message="Checking..." tone="info" />
          )}
          {kitCounts}
          {detected}
          <Text style={[styles.progressText, dark && styles.descriptionDark]}>
            Clear frames: {consecutiveSuccesses} of {SUCCESS_FRAMES_REQUIRED}
          </Text>
          {scanError ? <InlineNotice message={scanError} tone="error" /> : null}
          <AppButton label="Cancel" onPress={() => void resetScanner()} disabled={busy} variant={secondary} />
        </View>
      ) : null}

      {phase === 'complete' ? (
        <View style={styles.panel}>
          {confirmation ? (
            <InlineNotice
              message={purpose === 'return' ? 'Scan confirmed. You can return it now.' : 'Scan confirmed. You can borrow it now.'}
              tone="success"
            />
          ) : (
            <InlineNotice message={scanError || 'The scan did not pass. Scan again.'} tone="error" />
          )}
          {kitCounts}
          {detected}
          {error ? <InlineNotice message={error} tone="error" /> : null}
          {confirmation ? (
            <AppButton
              label={actionLabel}
              onPress={() => onConfirm(confirmation)}
              busy={busy}
              disabled={busy}
            />
          ) : null}
          {requestItemId ? (
            <AppButton
              label="Request permission"
              onPress={() => router.push({ pathname: './request-new', params: { item: String(requestItemId) } })}
            />
          ) : null}
          <AppButton label="Scan again" onPress={() => void resetScanner()} disabled={busy} variant={secondary} />
        </View>
      ) : null}

      {scanError && phase === 'scanning' ? <InlineNotice message={scanError} tone="error" /> : null}
      {error && phase !== 'complete' ? <InlineNotice message={error} tone="error" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderWidth: 1,
    borderColor: Colors.light.backgroundSelected,
    borderRadius: 12,
    backgroundColor: Colors.light.background,
  },
  title: {
    color: Colors.light.text,
    fontSize: 18,
    fontWeight: '700',
  },
  description: {
    color: Colors.light.textSecondary,
  },
  loading: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  camera: {
    width: '100%',
    height: 260,
    borderRadius: 8,
    overflow: 'hidden',
  },
  cameraFrame: {
    position: 'relative',
    minHeight: 220,
    overflow: 'hidden',
    borderRadius: 8,
    backgroundColor: '#111',
  },
  guideLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideOutline: {
    width: '84%',
    height: '72%',
    borderWidth: 2,
    borderColor: '#ffffff',
    borderRadius: 12,
  },
  guideText: {
    position: 'absolute',
    bottom: 12,
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#00000099',
    color: '#ffffff',
    fontWeight: '600',
  },
  cameraLoading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: Colors.light.backgroundElement,
  },
  loadingText: {
    color: Colors.light.textSecondary,
  },
  panel: {
    gap: Spacing.two,
  },
  modeSwitch: {
    flexDirection: 'row',
    gap: Spacing.one,
    padding: 4,
    borderRadius: 10,
    backgroundColor: Colors.light.backgroundElement,
  },
  modeButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: 8,
  },
  modeButtonSelected: {
    backgroundColor: Colors.light.background,
  },
  modeText: {
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  modeTextSelected: {
    color: Colors.light.text,
  },
  kitOption: {
    gap: 4,
    padding: Spacing.two,
    borderRadius: 8,
    backgroundColor: Colors.light.backgroundElement,
  },
  kitOptionTitle: {
    color: Colors.light.text,
    fontWeight: '600',
  },
  countText: {
    color: Colors.light.text,
    fontWeight: '600',
  },
  containerDark: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    gap: Spacing.three,
  },
  titleDark: {
    color: '#ffffff',
  },
  descriptionDark: {
    color: '#A8A8B2',
  },
  modeSwitchDark: {
    backgroundColor: '#1A1A1F',
  },
  modeButtonSelectedDark: {
    backgroundColor: Brand.red,
  },
  modeTextSelectedDark: {
    color: '#ffffff',
  },
  kitOptionDark: {
    backgroundColor: '#1A1A1F',
  },
  cameraFrameDark: {
    height: 360,
    borderRadius: 22,
    backgroundColor: '#000',
  },
  cameraDark: {
    height: 360,
    borderRadius: 22,
  },
  cameraLoadingDark: {
    backgroundColor: '#0B0B0F',
  },
  frameBox: {
    width: 260,
    height: 260,
  },
  corner: {
    position: 'absolute',
    width: 46,
    height: 46,
    borderColor: Brand.red,
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 6, borderLeftWidth: 6, borderTopLeftRadius: 22 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 6, borderRightWidth: 6, borderTopRightRadius: 22 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 6, borderLeftWidth: 6, borderBottomLeftRadius: 22 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 6, borderRightWidth: 6, borderBottomRightRadius: 22 },
  scanLine: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: Brand.red,
    shadowColor: Brand.red,
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  progressText: {
    color: Colors.light.textSecondary,
  },
});
