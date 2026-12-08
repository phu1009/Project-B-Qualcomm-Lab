import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Brand, Radius } from '@/constants/brand';
import { useUnreadCount } from '@/features/notifications/useUnreadCount';
import { pressedLook } from '@/components/ui/pressedLook';

// Official Swinburne logo (black + red block), cropped from the university's logo.
const SWINBURNE_LOGO = require('../../../assets/images/swinburne-logo.png');

// Black top bar from the design: logo, app name, red bell with the unread count.
export function AppHeader() {
  const insets = useSafeAreaInsets();
  const unread = useUnreadCount();

  return (
    <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
      <StatusBar style="light" />
      <View style={styles.brand}>
        <Image
          source={SWINBURNE_LOGO}
          style={styles.logo}
          accessibilityLabel="Swinburne University of Technology"
        />
        <View style={styles.titles}>
          <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            SWINBURNE VIETNAM
          </Text>
          <Text style={styles.sub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            Qualcomm Lab Management
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        onPress={() => router.push('/notifications')}
        style={({ pressed }) => [styles.bell, pressed && pressedLook]}
      >
        <Ionicons name="notifications-outline" size={22} color="#ffffff" />
        {unread > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 14,
    backgroundColor: Brand.black,
  },
  brand: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 12,
  },
  titles: {
    flexShrink: 1,
  },
  logo: {
    width: 81,
    height: 41,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  name: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  sub: {
    color: '#8C8C96',
    fontSize: 12,
  },
  bell: {
    width: 46,
    height: 46,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.red,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.red,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
});
