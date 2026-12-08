import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { Brand, Radius, initialsOf } from '@/constants/brand';
import { pressedLook } from '@/components/ui/pressedLook';

// Black card with the signed-in user and the Log out button (design: Home).
export function ProfileCard() {
  const { user, signOut } = useAuth();

  const logOut = async () => {
    await signOut();
    router.replace('/login');
  };

  return (
    <View style={styles.card}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initialsOf(user?.id)}</Text>
      </View>
      <View style={styles.who}>
        <Text style={styles.name} numberOfLines={1}>{user?.id ?? 'Guest'}</Text>
        <Text style={styles.role}>Role: {(user?.role ?? 'user').toUpperCase()}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Log out"
        onPress={() => void logOut()}
        style={({ pressed }) => [styles.logout, pressed && pressedLook]}
      >
        <Ionicons name="log-out-outline" size={17} color="#D5D5DB" />
        <Text style={styles.logoutText}>Log out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: Radius.lg,
    backgroundColor: Brand.black,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.orange,
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '900',
  },
  who: {
    flex: 1,
  },
  name: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  role: {
    color: '#8C8C96',
    fontSize: 12,
  },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: '#4A4A52',
  },
  logoutText: {
    color: '#D5D5DB',
    fontSize: 13,
    fontWeight: '600',
  },
});
