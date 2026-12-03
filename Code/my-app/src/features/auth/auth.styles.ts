import { StyleSheet } from 'react-native';
import { Spacing } from '@/constants/theme';
import { Brand, Radius } from '@/constants/brand';

export const authStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Brand.page,
  },
  form: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: Spacing.four,
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    paddingHorizontal: Spacing.five,
    paddingVertical: Spacing.six,
  },
  title: {
    color: Brand.ink,
    fontSize: 44,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: Spacing.five,
  },
  sessionBox: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Radius.md,
    backgroundColor: Brand.redSoft,
  },
  field: {
    gap: Spacing.two,
  },
  label: {
    color: Brand.ink,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderBottomWidth: 1.5,
    borderBottomColor: '#3A3A42',
    paddingBottom: Spacing.one,
  },
  input: {
    flex: 1,
    minHeight: 40,
    color: Brand.ink,
    fontSize: 16,
    paddingVertical: Spacing.one,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.two,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#9A9AA3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    backgroundColor: Brand.red,
    borderColor: Brand.red,
  },
  optionText: {
    color: Brand.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  optionMuted: {
    color: '#9A9AA3',
  },
  button: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.three,
    backgroundColor: Brand.red,
    borderRadius: Radius.lg,
  },
  buttonPressed: {
    backgroundColor: Brand.redDark,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 19,
    fontWeight: '800',
  },
  link: {
    color: Brand.red,
    fontWeight: '700',
  },
  errorText: {
    color: Brand.redDark,
    fontWeight: '600',
  },
  hintText: {
    color: Brand.muted,
  },
  statusScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
    backgroundColor: Brand.page,
  },
  statusMessage: {
    color: Brand.muted,
    textAlign: 'center',
  },
});
