import { Pressable, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '@/constants/theme';
import { Brand, Radius } from '@/constants/brand';
import { pressedLook } from './pressedLook';

// Red "Return to Homepage" pill from the design's scan screen.
export function BackToHomeButton({ label = 'Return to Homepage' }: { label?: string }) {
  return (
    <Pressable
      accessibilityLabel="Return to Homepage"
      accessibilityRole="button"
      onPress={() => router.replace('/home')}
      style={({ pressed }) => [styles.button, pressed && pressedLook]}
    >
      <Ionicons name="arrow-back" size={18} color="#ffffff" />
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    backgroundColor: Brand.red,
  },
  label: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
