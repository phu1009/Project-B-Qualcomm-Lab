import { StyleSheet } from 'react-native';
import { Spacing } from '@/constants/theme';
import { Brand } from '@/constants/brand';

export const borrowStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Brand.black,
  },
  top: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: Spacing.three,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  hint: {
    color: '#8C8C96',
    fontSize: 15,
    textAlign: 'center',
  },
  success: {
    alignItems: 'center',
    gap: 10,
  },
  checkRing: {
    width: 190,
    height: 190,
    marginBottom: 18,
    borderRadius: 95,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16231E',
  },
  checkCircle: {
    width: 130,
    height: 130,
    borderRadius: 65,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#3DDC97',
    backgroundColor: '#0B1712',
  },
  successTitle: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '800',
  },
  successText: {
    color: '#A8A8B2',
    fontSize: 14,
    textAlign: 'center',
  },
  successActions: {
    alignSelf: 'stretch',
    gap: 12,
    marginTop: 24,
  },
});
