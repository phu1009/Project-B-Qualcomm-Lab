import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { getErrorMessage } from '@/api/client';
import { useAuth } from '@/context/AuthContext';
import { Brand } from '@/constants/brand';
import {
  forgetRememberedLogin,
  getBiometricSupport,
  loadRememberedLogin,
  saveRememberedLogin,
  unlockRememberedLogin,
  type BiometricSupport,
} from '@/utils/rememberedLogin';
import { authStyles } from './auth.styles';
import { pressedLook } from '@/components/ui/pressedLook';

export default function LoginScreen() {
  const { user, status, error: sessionError, signIn, refreshUser } = useAuth();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [biometric, setBiometric] = useState<BiometricSupport | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const passwordInputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (status === 'authenticated' && user) {
      router.replace(user.role === 'admin' ? '../dashboard' : '../home');
    }
  }, [status, user]);

  useEffect(() => {
    let active = true;
    void Promise.all([loadRememberedLogin(), getBiometricSupport()]).then(([saved, support]) => {
      if (!active) return;
      setBiometric(support);
      if (saved) {
        setId(saved.id);
        setPassword(saved.password);
        setRemember(true);
        setHasSaved(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const finishLogin = async (credentials: { id: string; password: string }, keep: boolean) => {
    await signIn(credentials);
    if (keep) await saveRememberedLogin(credentials);
    else await forgetRememberedLogin();
  };

  const handleSubmit = async () => {
    if (submitting) return;

    setError(null);
    setHint(null);
    if (!id.trim() || !password) {
      setError('Enter both your student ID and password.');
      return;
    }

    setSubmitting(true);
    try {
      await finishLogin({ id: id.trim(), password }, remember);
    } catch (loginError) {
      setError(getErrorMessage(loginError, 'Login failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometric = async () => {
    if (submitting) return;
    setError(null);
    setHint(null);
    if (!biometric?.available) {
      setHint(biometric?.reason ?? 'Biometrics are not available on this device.');
      return;
    }
    if (!hasSaved) {
      setHint(`Tick "Remember password" and log in once to turn on ${biometric.label} login.`);
      return;
    }
    setSubmitting(true);
    try {
      const saved = await unlockRememberedLogin(biometric.label);
      if (saved) await finishLogin(saved, true);
    } catch (unlockError) {
      setError(getErrorMessage(unlockError, `${biometric.label} login failed.`));
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'loading' || status === 'authenticated') {
    return (
      <View style={authStyles.statusScreen}>
        <ActivityIndicator color={Brand.red} accessibilityLabel="Loading sign-in status" />
        <Text style={authStyles.statusMessage}>
          {status === 'authenticated' ? 'Opening your account...' : 'Checking sign-in status...'}
        </Text>
      </View>
    );
  }

  const biometricLabel = biometric?.label ?? 'Fingerprint';
  const biometricReady = Boolean(biometric?.available && hasSaved);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={authStyles.screen}
    >
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={authStyles.form} keyboardShouldPersistTaps="handled">
        <Text style={authStyles.title}>Login</Text>

        {sessionError ? (
          <View style={authStyles.sessionBox}>
            <Text style={authStyles.errorText}>
              Could not reach the server: {sessionError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refreshUser()}
              style={({ pressed }) => [{ borderRadius: 4 }, pressed && pressedLook]}
            >
              <Text style={authStyles.link}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={authStyles.field}>
          <Text style={authStyles.label}>STUDENT ID</Text>
          <View style={authStyles.inputRow}>
            <Ionicons name="person-outline" size={20} color={Brand.ink} />
            <TextInput
              accessibilityLabel="Student ID"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!submitting}
              onChangeText={setId}
              onSubmitEditing={() => passwordInputRef.current?.focus()}
              placeholder="SWH00000"
              placeholderTextColor="#9A9AA3"
              returnKeyType="next"
              style={authStyles.input}
              value={id}
            />
          </View>
        </View>

        <View style={authStyles.field}>
          <Text style={authStyles.label}>PASSWORD</Text>
          <View style={authStyles.inputRow}>
            <Ionicons name="lock-closed-outline" size={20} color={Brand.ink} />
            <TextInput
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!submitting}
              ref={passwordInputRef}
              onChangeText={setPassword}
              onSubmitEditing={() => void handleSubmit()}
              placeholder="••••••••••"
              placeholderTextColor="#9A9AA3"
              returnKeyType="done"
              secureTextEntry={!showPassword}
              style={authStyles.input}
              value={password}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              hitSlop={10}
              onPress={() => setShowPassword((value) => !value)}
              style={({ pressed }) => [{ borderRadius: 4 }, pressed && pressedLook]}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={Brand.muted} />
            </Pressable>
          </View>
        </View>

        <View style={authStyles.optionsRow}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: remember }}
            onPress={() => setRemember((value) => !value)}
            style={({ pressed }) => [authStyles.checkRow, pressed && pressedLook]}
          >
            <View style={[authStyles.checkbox, remember && authStyles.checkboxOn]}>
              {remember ? <Ionicons name="checkmark" size={14} color="#ffffff" /> : null}
            </View>
            <Text style={authStyles.optionText}>Remember password</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Log in with ${biometricLabel}`}
            onPress={() => void handleBiometric()}
            style={({ pressed }) => [authStyles.checkRow, pressed && pressedLook]}
          >
            <Ionicons
              name={biometricLabel === 'Face ID' ? 'scan-outline' : 'finger-print'}
              size={20}
              color={biometricReady ? Brand.red : '#B9B9C0'}
            />
            <Text style={[authStyles.optionText, !biometricReady && authStyles.optionMuted]}>
              {biometricLabel}
            </Text>
          </Pressable>
        </View>

        {error ? (
          <Text accessibilityRole="alert" style={authStyles.errorText}>{error}</Text>
        ) : null}
        {hint ? <Text style={authStyles.hintText}>{hint}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: submitting }}
          disabled={submitting}
          onPress={() => void handleSubmit()}
          style={({ pressed }) => [authStyles.button, pressed && pressedLook]}
        >
          {submitting ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={authStyles.buttonText}>Login</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
