import { useState } from 'react';
import { Keyboard, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { QRScanner, type ScanMode } from '@/components/QRScanner';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { AppButton } from '@/components/ui/AppButton';
import { BackToHomeButton } from '@/components/ui/BackToHomeButton';
import { getErrorMessage } from '@/api/client';
import { borrowItemApi, type ScanConfirmation } from '@/api/reservation.api';
import { borrowStyles as s } from './borrow.styles';

// Full-screen scan page from the design: black background, red brackets, and a
// "QR scan successful" screen once the loan is recorded.
export default function BorrowScreen() {
  const insets = useSafeAreaInsets();
  // Opened with Scan now from an approved request: start on the right tab and say what to scan.
  const params = useLocalSearchParams<{ mode?: string; scan?: string }>();
  const startMode: ScanMode | undefined = params.mode === 'kit' || params.mode === 'single' ? params.mode : undefined;
  const scanFor = typeof params.scan === 'string' && params.scan.trim() ? params.scan.trim() : null;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrowed, setBorrowed] = useState<ScanConfirmation | null>(null);
  const [scannerKey, setScannerKey] = useState(0);

  const handleBorrow = async (confirmation: ScanConfirmation) => {
    if (submitting) return;

    Keyboard.dismiss();
    setSubmitting(true);
    setError(null);
    try {
      await borrowItemApi(confirmation);
      setBorrowed(confirmation);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not borrow this item.'));
    } finally {
      setSubmitting(false);
    }
  };

  const scanAnother = () => {
    setBorrowed(null);
    setError(null);
    setScannerKey((key) => key + 1);
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top + 12 }]}>
      <StatusBar style="light" />
      <View style={s.top}>
        <BackToHomeButton />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={s.scroll}
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}
      >
        {borrowed ? (
          <View style={s.success}>
            <View style={s.checkRing}>
              <View style={s.checkCircle}>
                <Ionicons name="checkmark" size={64} color="#3DDC97" />
              </View>
            </View>
            <Text style={s.successTitle}>QR scan successful</Text>
            <Text style={s.successText}>
              Your borrow of {borrowed.isKit ? 'kit' : 'item'} unit #{borrowed.unitId} has been approved.
            </Text>
            <Text style={s.successText}>You can now continue.</Text>
            <View style={s.successActions}>
              <AppButton label="Continue" onPress={() => router.replace('/history')} />
              <AppButton label="Scan another item" variant="outline-light" onPress={scanAnother} />
            </View>
          </View>
        ) : (
          <>
            {scanFor ? <InlineNotice message={`Approved request: ${scanFor}`} tone="info" /> : null}
            <QRScanner
              key={scannerKey}
              initialMode={startMode}
              variant="dark"
              purpose="checkout"
              actionLabel="Confirm borrow"
              busy={submitting}
              error={error}
              onConfirm={(confirmation) => void handleBorrow(confirmation)}
            />
            <Text style={s.hint}>Point your camera at the QR code</Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}
