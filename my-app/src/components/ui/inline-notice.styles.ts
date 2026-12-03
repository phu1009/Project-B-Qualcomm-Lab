import { StyleSheet } from 'react-native';
import { Spacing } from '@/constants/theme';
import { Brand, Radius } from '@/constants/brand';

const box = {
  paddingVertical: Spacing.two + 2,
  paddingHorizontal: Spacing.three,
  borderRadius: Radius.md,
  borderWidth: 1,
  overflow: 'hidden' as const,
  fontWeight: '600' as const,
};

export const noticeStyles = StyleSheet.create({
  error: {
    ...box,
    color: Brand.redDark,
    backgroundColor: Brand.redSoft,
    borderColor: '#F5C2C7',
  },
  success: {
    ...box,
    color: Brand.greenDark,
    backgroundColor: Brand.greenSoft,
    borderColor: '#BFE6D2',
  },
  info: {
    ...box,
    color: '#3D3D45',
    backgroundColor: Brand.field,
    borderColor: Brand.line,
  },
});
