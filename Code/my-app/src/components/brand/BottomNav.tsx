import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Brand, Radius } from '@/constants/brand';
import { pressedLook } from '@/components/ui/pressedLook';

export type NavTab = 'home' | 'history' | null;

type IconName = ComponentProps<typeof Ionicons>['name'];

function Tab({ label, icon, active, onPress }: {
  label: string; icon: IconName; active: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.tab, active && styles.tabActive, pressed && pressedLook]}
    >
      <Ionicons name={icon} size={22} color={active ? '#ffffff' : '#8C8C96'} />
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

// Black bottom bar from the design: Homepage, History and the red scan button.
export function BottomNav({ active }: { active: NavTab }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        <Tab
          label="HOMEPAGE"
          icon="home-outline"
          active={active === 'home'}
          onPress={() => active !== 'home' && router.replace('/home')}
        />
        <View style={styles.gap} />
        <Tab
          label="History"
          icon="time-outline"
          active={active === 'history'}
          onPress={() => active !== 'history' && router.replace('/history')}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Scan a QR code to borrow"
        onPress={() => router.push('/items')}
        style={({ pressed }) => [styles.scan, pressed && pressedLook]}
      >
        <Ionicons name="scan-outline" size={30} color="#ffffff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 12,
    paddingTop: 22,
    backgroundColor: 'transparent',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 7,
    borderRadius: Radius.xl,
    backgroundColor: Brand.black,
  },
  tab: {
    flex: 1,
    minHeight: 62,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: 18,
  },
  tabActive: {
    backgroundColor: Brand.red,
  },
  tabText: {
    color: '#8C8C96',
    fontSize: 13,
    fontWeight: '700',
  },
  tabTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },
  gap: {
    width: 70,
  },
  scan: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.red,
    borderWidth: 5,
    borderColor: Brand.black,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
