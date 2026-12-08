import { useCallback, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

// The id a notification asked this screen to show (`?focus=`), and a scroll to its
// card once that card is laid out. The card must be a direct child of the scroll
// content, with `onLayout={onFocusLayout}`.
export function useFocusTarget() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const focusId = focus && /^\d+$/.test(focus) ? Number(focus) : null;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolledTo = useRef<number | null>(null);

  const onFocusLayout = useCallback((event: LayoutChangeEvent) => {
    if (focusId === null || scrolledTo.current === focusId) return;
    scrolledTo.current = focusId;
    const y = Math.max(0, event.nativeEvent.layout.y - 16);
    scrollRef.current?.scrollTo({ y, animated: true });
  }, [focusId]);

  return { focusId, scrollRef, onFocusLayout };
}
