import { useRef, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import type {
  Reservation,
  ScanConfirmation,
} from '@/api/reservation.api';
import { AppButton } from '@/components/ui/AppButton';
import { QRScanner, type QRScannerHandle } from '@/components/QRScanner';
import { historyStyles } from './history.styles';

interface ReturnItemModalProps {
  reservation: Reservation | null;
  visible: boolean;
  submitting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (confirmation: ScanConfirmation) => void;
}

export function ReturnItemModal({
  reservation,
  visible,
  submitting,
  error,
  onCancel,
  onConfirm,
}: ReturnItemModalProps) {
  const scannerRef = useRef<QRScannerHandle>(null);
  const [closing, setClosing] = useState(false);

  // Let the scanner finish any photo in progress before the modal (and its camera)
  // unmounts; closing mid-capture left the next camera black.
  const close = async () => {
    if (closing || submitting) return;
    setClosing(true);
    try {
      await scannerRef.current?.stop();
    } finally {
      setClosing(false);
      onCancel();
    }
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => void close()}
      transparent
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={historyStyles.modalBackdrop}
        keyboardShouldPersistTaps="handled"
      >
        <View style={historyStyles.modalCard}>
          <Text style={historyStyles.modalTitle}>Return item</Text>
          {reservation ? (
            <Text style={historyStyles.detail}>
              {reservation.kit_type_id !== null
                ? `Open ${reservation.item_name ?? 'the kit'} and show its contents to the camera to return it.`
                : `Scan the QR sticker on ${reservation.item_name ?? 'the item'} to return it.`}
            </Text>
          ) : null}
          {visible && reservation ? (
            <QRScanner
              ref={scannerRef}
              purpose="return"
              reservation={{
                id: reservation.id,
                itemUnitId: reservation.item_unit_id,
                isKit: reservation.kit_type_id !== null,
                itemName: reservation.item_name ?? 'Kit',
              }}
              actionLabel="Confirm return"
              busy={submitting}
              error={error}
              onConfirm={onConfirm}
            />
          ) : null}
          <View style={historyStyles.actions}>
            <AppButton
              label={closing ? 'Closing...' : 'Cancel'}
              onPress={() => void close()}
              disabled={submitting || closing}
              variant="secondary"
            />
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}
