import { Text, View, type LayoutChangeEvent } from 'react-native';
import { RETURN_FLAG_LABELS, type Reservation } from '@/api/reservation.api';
import { AppButton } from '@/components/ui/AppButton';
import { displayItemName } from '@/constants/brand';
import { fmtRsvId, formatDate, timeAgo } from '@/utils/format';
import { historyStyles as s } from './history.styles';

interface ReservationCardProps {
  reservation: Reservation;
  onReturn: (reservation: Reservation) => void;
  focused?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
}

type Tone = 'active' | 'overdue' | 'returned' | 'flagged';

function toneOf(r: Reservation): Tone {
  if (r.actual_return_date) return r.return_flag ? 'flagged' : 'returned';
  return r.is_overdue ? 'overdue' : 'active';
}

const STATUS_LABEL: Record<Tone, string> = {
  active: 'Borrowing',
  overdue: 'Overdue',
  returned: 'Returned',
  flagged: 'Returned · flagged',
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Text style={s.detail}>
      <Text style={s.detailLabel}>{label}: </Text>
      {value}
    </Text>
  );
}

// History card from the design: coloured border by status, unit and status tags,
// details, time ago and a red "Scan to return" button while it is borrowed.
export function ReservationCard({ reservation: r, onReturn, focused, onLayout }: ReservationCardProps) {
  const tone = toneOf(r);
  const open = !r.actual_return_date;

  return (
    <View style={[s.card, s[`card_${tone}`], focused && s.card_focused]} onLayout={onLayout}>
      <View style={s.cardHeader}>
        <View style={[s.tag, s[`tag_${tone}`]]}>
          <Text style={[s.tagText, s[`tagText_${tone}`]]}>UNIT-{String(r.item_unit_id).padStart(3, '0')}</Text>
        </View>
        <View style={[s.tag, s[`tag_${tone}`]]}>
          <Text style={[s.tagText, s[`tagText_${tone}`]]}>{STATUS_LABEL[tone]}</Text>
        </View>
      </View>

      <Text style={s.itemName}>{displayItemName(r.item_name)}</Text>

      <View style={s.details}>
        <Row label="Group" value={r.course_name ?? 'Approved request'} />
        <Row label="Borrower" value={r.user_id} />
        {r.lab_name ? <Row label="Lab" value={r.lab_name} /> : null}
        <Row label="Borrowed" value={formatDate(r.borrow_date)} />
        {open ? (
          <Row label={r.is_overdue ? 'Overdue since' : 'Item due by'} value={formatDate(r.due_at)} />
        ) : (
          <Row label="Returned" value={formatDate(r.actual_return_date)} />
        )}
        {r.return_flag ? <Row label="Check note" value={RETURN_FLAG_LABELS[r.return_flag]} /> : null}
      </View>

      <View style={s.cardFooter}>
        <Text style={s.ago}>
          {fmtRsvId(r.id)} · {timeAgo(open ? r.borrow_date : r.actual_return_date)}
        </Text>
        {open ? (
          <AppButton label="Scan to return" icon="scan-outline" size="sm" onPress={() => onReturn(r)} />
        ) : null}
      </View>
    </View>
  );
}
