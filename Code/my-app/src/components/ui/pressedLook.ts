import { StyleSheet } from 'react-native';
import { Brand } from '@/constants/brand';

// The app-wide look of anything being pressed: slightly dimmed, with a thin red
// outline. An outline is drawn outside the box, so nothing moves.
//   <Pressable style={({ pressed }) => [styles.x, pressed && pressedLook]}>
export const pressedLook = StyleSheet.create({
  look: {
    opacity: 0.82,
    outlineColor: Brand.red,
    outlineStyle: 'solid',
    outlineWidth: 1.5,
    outlineOffset: 1,
  },
}).look;
