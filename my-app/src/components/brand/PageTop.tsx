import { StyleSheet, View } from 'react-native';
import { BackToHomeButton } from '@/components/ui/BackToHomeButton';
import { AppHeader } from './AppHeader';

// Header bar plus the red "Return to Homepage" pill, for screens opened from Home.
export function PageTop() {
  return (
    <>
      <AppHeader />
      <View style={styles.back}>
        <BackToHomeButton />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  back: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
  },
});
