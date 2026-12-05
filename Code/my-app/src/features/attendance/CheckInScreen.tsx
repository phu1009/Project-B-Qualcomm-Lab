import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import {
  getCurrentCheckIn, isKioskCode, scanKioskCode, type CurrentCheckIn,
} from '@/api/attendance.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useCameraOwnership } from '@/components/cameraOwner';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { Brand, Radius } from '@/constants/brand';
import { labWebUrl } from '@/utils/labWeb';

const POLL_MS = 2000;

const STEPS = [
  {
    title: 'Register your face once',
    text: 'At the lab, open the face registration page, type your ID and follow the arrows (glasses off).',
    path: '/face/register',
  },
  {
    title: 'Scan the kiosk code',
    text: 'Tap Scan kiosk code below and point the camera at the QR on the kiosk screen at the lab door. Check-in opens 10 minutes before your class.',
    path: '/kiosk',
  },
  {
    title: 'Face check at the kiosk',
    text: 'Take off glasses, look at the kiosk camera and follow the arrows. It checks it is you and records your attendance.',
    path: null,
  },
] as const;

const timeOf = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

type Phase = 'idle' | 'scanning' | 'sending' | 'at_kiosk';

// Class check-in: scan the QR on the attendance kiosk's screen. That tells the
// kiosk who is standing at it; the kiosk then checks the face against this account
// and records attendance. While that runs, this screen polls until it is done.
// The camera exists only while scanning, with this screen focused and the app in front.
export default function CheckInScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [current, setCurrent] = useState<CurrentCheckIn | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const handling = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  const refresh = useCallback(() =>
    getCurrentCheckIn()
      .then((value) => { setCurrent(value); return value; })
      .catch((e) => { setNotice({ text: getErrorMessage(e, 'Could not load your check-in.'), tone: 'error' }); return null; }),
  []);

  useEffect(() => {
    if (isFocused) void refresh();
  }, [isFocused, refresh]);

  // After a scan: wait for the kiosk's face check to finish.
  useEffect(() => {
    if (phase !== 'at_kiosk' || !isFocused) return undefined;
    const poll = setInterval(() => {
      void refresh().then((value) => {
        if (!value) return;
        if (value.checked_in) { setPhase('idle'); setNotice(null); }
        else if (!value.at_kiosk) {
          setPhase('idle');
          setNotice({ text: 'Not checked in at the kiosk. Scan the kiosk code to try again.', tone: 'error' });
        }
      });
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [phase, isFocused, refresh]);

  const wantsCamera = permission?.granted === true && isFocused && appActive && phase === 'scanning';
  const cameraVisible = useCameraOwnership(wantsCamera);

  const startScanning = async () => {
    setNotice(null);
    if (!permission?.granted) {
      const answer = await requestPermission();
      if (!answer.granted) {
        setNotice({ text: 'The camera is needed to scan the kiosk code.', tone: 'error' });
        return;
      }
    }
    setPhase('scanning');
  };

  const onScanned = useCallback(async ({ data }: BarcodeScanningResult) => {
    if (handling.current) return;
    if (!isKioskCode(data)) {
      setNotice({ text: 'That is not the kiosk code. Scan the QR on the kiosk screen.', tone: 'info' });
      return;
    }
    handling.current = true;
    setPhase('sending');
    setNotice(null);
    try {
      const result = await scanKioskCode(data);
      if (result.status === 'already') {
        setPhase('idle');
        void refresh();
      } else {
        setPhase('at_kiosk');
        setNotice({ text: result.message, tone: 'info' });
      }
    } catch (e) {
      setPhase('idle');
      setNotice({ text: getErrorMessage(e, 'Could not start your check-in.'), tone: 'error' });
    } finally {
      handling.current = false;
    }
  }, [refresh]);

  const canScan = Boolean(current?.open && !current.checked_in);

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Check in to class</Text>

        {current?.checked_in ? (
          <InlineNotice
            message={`Checked in to ${current.course_name} at ${timeOf(current.checked_in_at)}.`}
            tone="success"
          />
        ) : null}
        {current && !current.open ? (
          <InlineNotice message="No class check-in is open for you right now." tone="info" />
        ) : null}

        {cameraVisible ? (
          <View style={styles.frame}>
            <CameraView
              style={styles.camera}
              active={cameraVisible}
              facing={Platform.OS === 'web' ? 'front' : 'back'}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={phase === 'scanning' ? (r) => void onScanned(r) : undefined}
            />
          </View>
        ) : null}

        {phase === 'at_kiosk' ? (
          <View style={styles.waitCard}>
            <ActivityIndicator color="#ffffff" accessibilityLabel="Waiting for the kiosk" />
            <Text style={styles.waitTitle}>{current?.course_name ?? 'Class'} · at the kiosk</Text>
            <Text style={styles.waitText}>Look at the kiosk camera, take off glasses and follow the arrows.</Text>
          </View>
        ) : null}

        {canScan && phase === 'idle' ? (
          <AppButton label="Scan kiosk code" onPress={() => void startScanning()} />
        ) : null}
        {phase === 'scanning' ? (
          <AppButton label="Close camera" onPress={() => setPhase('idle')} variant="secondary" />
        ) : null}
        {phase === 'sending' ? <ActivityIndicator accessibilityLabel="Starting check-in" /> : null}
        {notice && phase !== 'at_kiosk' ? <InlineNotice message={notice.text} tone={notice.tone} /> : null}

        <View style={styles.steps}>
          {STEPS.map((step, i) => {
            const url = step.path ? labWebUrl(step.path) : null;
            return (
              <View key={step.title} style={styles.step}>
                <View style={styles.stepNum}><Text style={styles.stepNumText}>{i + 1}</Text></View>
                <View style={styles.stepBody}>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  <Text style={styles.stepText}>{step.text}</Text>
                  {url ? <Text style={styles.stepUrl}>{url}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: Radius.lg, backgroundColor: '#111' },
  camera: { width: '100%', height: 300 },
  waitCard: {
    alignItems: 'center',
    gap: 8,
    padding: 16,
    borderRadius: Radius.lg,
    backgroundColor: Brand.black,
  },
  waitTitle: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  waitText: { color: '#B9B9C2', fontSize: 13, textAlign: 'center' },
  steps: {
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    backgroundColor: Brand.black,
  },
  step: { flexDirection: 'row', gap: 12 },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.red,
  },
  stepNumText: { color: '#ffffff', fontWeight: '900' },
  stepBody: { flex: 1, gap: 2 },
  stepTitle: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  stepText: { color: '#B9B9C2', fontSize: 13 },
  stepUrl: { color: '#FF8A92', fontSize: 12, fontWeight: '700' },
});
