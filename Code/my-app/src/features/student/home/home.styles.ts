import { StyleSheet } from 'react-native';
import { Brand, Radius } from '@/constants/brand';

export const homeStyles = StyleSheet.create({
  flex: { flex: 1 },
  hello: {
    color: Brand.ink,
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  helloName: {
    color: Brand.orange,
  },
  lead: {
    marginTop: 4,
    color: Brand.muted,
    fontSize: 13,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    color: Brand.ink,
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  toggle: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: Radius.pill,
    backgroundColor: Brand.black,
  },
  toggleItem: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  toggleItemOn: {
    backgroundColor: Brand.red,
  },
  toggleText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  days: {
    gap: 9,
    paddingVertical: 2,
  },
  day: {
    width: 58,
    height: 64,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.black,
  },
  dayOn: {
    backgroundColor: Brand.red,
  },
  dayName: {
    color: '#D5D5DB',
    fontSize: 12,
    fontWeight: '600',
  },
  dayNum: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  dot: {
    width: 5,
    height: 5,
    marginTop: 3,
    borderRadius: 3,
    backgroundColor: '#ffffff',
  },
  dotHidden: {
    opacity: 0,
  },
  status: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  classCard: {
    gap: 12,
    padding: 16,
    borderRadius: Radius.xl,
    backgroundColor: Brand.black,
  },
  // The class a notification opened.
  classCardFocused: { borderWidth: 2.5, borderColor: Brand.red },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tagRed: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Brand.red,
    backgroundColor: '#2A0E11',
  },
  tagRedText: {
    color: '#FF6B73',
    fontSize: 11,
    fontWeight: '800',
  },
  tagGreen: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Brand.green,
    backgroundColor: '#0D2A1E',
  },
  tagGreenText: {
    color: '#5EE0A4',
    fontSize: 11,
    fontWeight: '700',
  },
  tagGray: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: '#26262D',
  },
  tagGrayText: {
    color: '#A8A8B2',
    fontSize: 11,
    fontWeight: '600',
  },
  classTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '800',
  },
  divider: {
    height: 1,
    backgroundColor: Brand.cardLine,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    color: '#E4E4EA',
    fontSize: 13,
  },
  emptyCard: {
    alignItems: 'center',
    gap: 8,
    padding: 22,
    borderRadius: Radius.xl,
    backgroundColor: Brand.black,
  },
  emptyTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
  },
  emptyText: {
    color: '#A8A8B2',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 6,
  },
  timeline: {
    gap: 7,
    padding: 10,
    borderRadius: Radius.xl,
    backgroundColor: Brand.black,
  },
  slot: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#ffffff',
  },
  slotCurrent: {
    backgroundColor: '#D9D9DE',
  },
  slotText: {
    color: Brand.ink,
    fontSize: 13,
  },
  slotClass: {
    gap: 2,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Brand.red,
    backgroundColor: '#140608',
  },
  slotClassLive: {
    backgroundColor: '#3A0D12',
  },
  slotClassTime: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  slotClassText: {
    color: '#E4E4EA',
    fontSize: 13,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quick: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Brand.line,
    backgroundColor: '#ffffff',
  },
  quickIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.redSoft,
  },
  quickText: {
    color: Brand.ink,
    fontSize: 13,
    fontWeight: '700',
  },
});
