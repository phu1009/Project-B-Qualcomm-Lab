// "Remember password" and fingerprint / Face ID login.
//
// The student ID and password are kept in the phone's secure storage (Keychain on
// iOS, Keystore-backed on Android) only when "Remember password" is ticked. The
// fingerprint button unlocks them with the phone's biometrics and signs in.
// On the web build nothing is stored and biometrics are not offered.
import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

const KEY = 'labapp.rememberedLogin';

export interface RememberedLogin {
  id: string;
  password: string;
}

export interface BiometricSupport {
  available: boolean;
  label: string;
  reason: string | null;
}

const supported = Platform.OS === 'ios' || Platform.OS === 'android';

export async function loadRememberedLogin(): Promise<RememberedLogin | null> {
  if (!supported) return null;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<RememberedLogin>;
    return typeof value.id === 'string' && typeof value.password === 'string'
      ? { id: value.id, password: value.password }
      : null;
  } catch {
    return null;
  }
}

export async function saveRememberedLogin(login: RememberedLogin): Promise<void> {
  if (!supported) return;
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(login));
  } catch {
    /* secure storage unavailable: just don't remember */
  }
}

export async function forgetRememberedLogin(): Promise<void> {
  if (!supported) return;
  try {
    await SecureStore.deleteItemAsync(KEY);
  } catch {
    /* nothing stored */
  }
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  if (!supported) {
    return { available: false, label: 'Fingerprint', reason: 'Fingerprint login works in the phone app.' };
  }
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)
      && !types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
    const label = face ? 'Face ID' : 'Fingerprint';
    if (!hardware) return { available: false, label, reason: 'This phone has no fingerprint or face sensor.' };
    if (!enrolled) return { available: false, label, reason: `Set up ${label} in the phone settings first.` };
    return { available: true, label, reason: null };
  } catch {
    return { available: false, label: 'Fingerprint', reason: 'Biometrics are not available.' };
  }
}

// Asks for the fingerprint / face; returns the saved login only when it passes.
export async function unlockRememberedLogin(label: string): Promise<RememberedLogin | null> {
  const saved = await loadRememberedLogin();
  if (!saved) return null;
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: `Log in as ${saved.id}`,
    cancelLabel: 'Cancel',
    fallbackLabel: 'Use passcode',
  });
  if (!result.success) {
    throw new Error(result.error === 'user_cancel' || result.error === 'system_cancel'
      ? `${label} login cancelled.`
      : `${label} did not match. Try again or type your password.`);
  }
  return saved;
}
