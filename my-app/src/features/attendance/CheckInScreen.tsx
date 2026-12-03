import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import { checkInApi, isAttendanceCode, type CheckInResult } from '@/api/attendance.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useCameraOwnership } from '@/components/cameraOwner';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { Brand, Radius } from '@/constants/brand';
import { labWebUrl } from '@/utils/labWeb';

const STEPS = [
  {
    title: 'Register your face once',
    text: 'At the lab computer, open the face registration page, type your ID and look at the webcam.',
    path: '/face/register',
  },
  {
    title: 'Look at the attendance kiosk',
    text: 'The kiosk screen at the lab door recognises your face and shows a QR code for you.',
    path: '/kiosk',
  },
  {
    title: 'Scan that code here',
    text: 'Point this camera at the kiosk screen within 60 seconds. Check-in opens shortly before your class starts.',
    path: null,
  },
] as const;

// Class check-in: scan the QR the attendance kiosk shows after recognising your
// face. Separate from the item scanner; the camera exists only while this screen
// is focused and the app is in the foreground.
export default function CheckInScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [phase, setPhase] = useState<'scanning' | 'sending' | 'done' | 'failed'>('scanning');
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const handling = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  const wantsCamera = permission?.granted === true && isFocused && appActive && phase === 'scanning';
  const cameraVisible = useCameraOwnership(wantsCamera);

  const onScanned = useCallback(async ({ data }: BarcodeScanningResult) => {
    if (handling.current) return;
    if (!isAttendanceCode(data)) {
      setMessage('That is not a check-in code. Scan the code on the attendance kiosk.');
      return;
    }
    handling.current = true;
    setPhase('sending');
    setMessage(null);
    try {
      setResult(await checkInApi(data.trim()));
      setPhase('done');
    } catch (e) {
      setMessage(getErrorMessage(e, 'Could not check you in.'));
      setPhase('failed');
    } finally {
      handling.current = false;
    }
  }, []);

  const again = () => { setResult(null); setMessage(null); setPhase('scanning'); };

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Check in to class</Text>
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

        {permission === null ? <ActivityIndicator accessibilityLabel="Checking camera permission" /> : null}
        {permission && !permission.granted ? (
          <View style={{ gap: 8 }}>
            <InlineNotice message="The camera is needed to scan the kiosk's code." tone="info" />
            <AppButton label="Allow camera" onPress={() => void requestPermission()} />
          </View>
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

        {phase === 'sending' ? <ActivityIndicator accessibilityLabel="Checking in" /> : null}
        {phase === 'done' && result ? (
          <InlineNotice
            message={`Checked in to ${result.course_name} at ${new Date(result.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`}
            tone="success"
          />
        ) : null}
        {message ? <InlineNotice message={message} tone={phase === 'failed' ? 'error' : 'info'} /> : null}
        {phase === 'done' || phase === 'failed' ? (
          <AppButton label="Scan another code" onPress={again} variant="secondary" />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: Radius.lg, backgroundColor: '#111' },
  camera: { width: '100%', height: 280 },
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
