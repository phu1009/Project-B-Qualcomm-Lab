import { Linking, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppHeader } from '@/components/brand/AppHeader';
import { ProfileCard } from '@/components/brand/ProfileCard';
import { AppButton } from '@/components/ui/AppButton';
import { Brand, Radius } from '@/constants/brand';
import { labWebUrl } from '@/utils/labWeb';

// The lab admin works on the web dashboard; the phone app only borrows and returns.
export default function AdminHomeScreen() {
  const url = labWebUrl('/admin/dashboard');

  return (
    <View style={styles.screen}>
      <AppHeader />
      <View style={styles.content}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <Ionicons name="desktop-outline" size={30} color={Brand.red} />
          </View>
          <Text style={styles.title}>Admin account</Text>
          <Text style={styles.text}>
            Inventory, QR stickers, returns and reports are managed on the web dashboard.
            Open it on the lab computer:
          </Text>
          <Text style={styles.url}>https://localhost:5173/admin</Text>
          {url ? (
            <>
              <Text style={styles.text}>or from another device on the same Wi-Fi:</Text>
              <Text style={styles.url}>{url}</Text>
              <AppButton label="Open web dashboard" icon="open-outline" onPress={() => void Linking.openURL(url)} />
            </>
          ) : null}
        </View>
        <ProfileCard />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Brand.page },
  content: {
    flex: 1,
    justifyContent: 'center',
    gap: 16,
    padding: 16,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  card: {
    alignItems: 'center',
    gap: 10,
    padding: 22,
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    borderColor: Brand.line,
  },
  icon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.redSoft,
  },
  title: { color: Brand.ink, fontSize: 22, fontWeight: '900' },
  text: { color: Brand.muted, textAlign: 'center' },
  url: { color: Brand.ink, fontWeight: '700', textAlign: 'center' },
});
