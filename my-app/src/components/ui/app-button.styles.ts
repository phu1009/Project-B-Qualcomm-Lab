import { StyleSheet } from 'react-native';
import { Spacing } from '@/constants/theme';
import { Brand, Radius } from '@/constants/brand';

export const buttonStyles = StyleSheet.create({
  button: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderWidth: 1.5,
    borderRadius: Radius.md,
  },
  small: {
    minHeight: 34,
    paddingHorizontal: Spacing.two + 4,
    borderRadius: Radius.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  primary: {
    backgroundColor: Brand.red,
    borderColor: Brand.red,
  },
  secondary: {
    backgroundColor: Brand.white,
    borderColor: Brand.line,
  },
  dark: {
    backgroundColor: Brand.black,
    borderColor: Brand.black,
  },
  'outline-light': {
    backgroundColor: 'transparent',
    borderColor: '#ffffff66',
  },
  text: {
    fontSize: 16,
    fontWeight: '700',
  },
  smallText: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.5,
  },
});
