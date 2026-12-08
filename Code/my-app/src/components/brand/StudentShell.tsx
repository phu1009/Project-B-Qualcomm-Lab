import type { ComponentRef, PropsWithChildren, ReactElement, RefObject } from 'react';
import { ScrollView, StyleSheet, View, type RefreshControlProps } from 'react-native';
import { Brand } from '@/constants/brand';
import { AppHeader } from './AppHeader';
import { BottomNav, type NavTab } from './BottomNav';
import { ProfileCard } from './ProfileCard';

interface StudentShellProps {
  tab: NavTab;
  showProfile?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
}

// Page frame shared by the student screens: black header on top, scrolling
// content, then (optionally) the profile card and the bottom bar.
export function StudentShell({
  tab,
  showProfile = false,
  refreshControl,
  scrollRef,
  children,
}: PropsWithChildren<StudentShellProps>) {
  return (
    <View style={styles.screen}>
      <AppHeader />
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
      >
        {children}
      </ScrollView>
      <View style={styles.footer}>
        {showProfile ? (
          <View style={styles.profile}>
            <ProfileCard />
          </View>
        ) : null}
        <BottomNav active={tab} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Brand.page,
  },
  scroll: {
    flex: 1,
  },
  content: {
    gap: 16,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 24,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  footer: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  profile: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
});
