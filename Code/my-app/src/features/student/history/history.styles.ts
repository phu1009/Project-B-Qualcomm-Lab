import { StyleSheet } from 'react-native';
import { Colors, Spacing } from '@/constants/theme';
import { Brand, Radius } from '@/constants/brand';

const GREEN_LINE = '#7FD6B2';
const RED_LINE = '#EE8A92';
const AMBER_LINE = '#E7BE6A';

export const historyStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Brand.page,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  title: {
    color: Brand.ink,
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  description: {
    color: Brand.muted,
  },
  filters: {
    flexDirection: 'row',
    gap: 8,
  },
  filter: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Brand.line,
    backgroundColor: '#ffffff',
  },
  filterOn: {
    backgroundColor: Brand.black,
    borderColor: Brand.black,
  },
  filterText: {
    color: Brand.ink,
    fontWeight: '700',
    fontSize: 13,
  },
  filterTextOn: {
    color: '#ffffff',
  },
  center: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  emptyText: {
    color: Brand.muted,
    textAlign: 'center',
  },
  card: {
    gap: 10,
    padding: 16,
    borderWidth: 1.5,
    borderRadius: Radius.lg,
    backgroundColor: '#ffffff',
  },
  card_active: { borderColor: RED_LINE },
  // The loan a notification opened.
  card_focused: { borderColor: Brand.red, borderWidth: 2.5 },
  card_overdue: { borderColor: Brand.red, backgroundColor: '#FFF7F8' },
  card_returned: { borderColor: GREEN_LINE },
  card_flagged: { borderColor: AMBER_LINE },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  tag_active: { borderColor: RED_LINE, backgroundColor: Brand.redSoft },
  tag_overdue: { borderColor: Brand.red, backgroundColor: Brand.redSoft },
  tag_returned: { borderColor: GREEN_LINE, backgroundColor: Brand.greenSoft },
  tag_flagged: { borderColor: AMBER_LINE, backgroundColor: Brand.amberSoft },
  tagText: {
    fontSize: 11,
    fontWeight: '800',
  },
  tagText_active: { color: Brand.red },
  tagText_overdue: { color: Brand.redDark },
  tagText_returned: { color: Brand.greenDark },
  tagText_flagged: { color: Brand.amber },
  itemName: {
    color: Brand.ink,
    fontSize: 19,
    fontWeight: '800',
  },
  details: {
    gap: 2,
  },
  detail: {
    color: '#3D3D45',
    fontSize: 13,
  },
  detailLabel: {
    color: Brand.ink,
    fontWeight: '800',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginTop: 4,
  },
  ago: {
    color: Brand.muted,
    fontSize: 12,
  },
  overdue: {
    color: Brand.redDark,
    fontWeight: '600',
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  pagerText: {
    color: Brand.muted,
  },
  modalBackdrop: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: Spacing.three,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  modalCard: {
    gap: Spacing.three,
    padding: Spacing.three,
    backgroundColor: Colors.light.background,
    borderRadius: Radius.lg,
  },
  modalTitle: {
    color: Brand.ink,
    fontSize: 20,
    fontWeight: '800',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Brand.line,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    color: Brand.ink,
    backgroundColor: Brand.field,
  },
  actions: {
    gap: Spacing.two,
  },
});
