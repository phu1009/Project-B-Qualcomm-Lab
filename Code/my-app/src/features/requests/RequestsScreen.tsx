import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import {
  cancelRequestApi, decideRequestApi, getMyRequestsApi, getRequestsToApproveApi,
  type LabRequest,
} from '@/api/request.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useAuth } from '@/context/AuthContext';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { useFocusTarget } from '@/features/notifications/useFocusTarget';

const TYPE_LABEL: Record<string, string> = {
  personal: 'personal project', coursework: 'coursework', extracurricular: 'extracurricular', teacher: 'teacher',
};
const when = (iso: string) => new Date(iso).toLocaleString(undefined, {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
const title = (r: LabRequest) => (r.kind === 'lab_usage'
  ? `Use ${r.lab_name ?? 'the lab'}`
  : `Borrow ${r.item_name ?? 'an item'}${r.borrow_type ? ` (${TYPE_LABEL[r.borrow_type]})` : ''}`);
const statusStyle = (status: string) =>
  status === 'approved' ? s.approved : status === 'denied' ? s.denied : s.pending;

function RequestCard({ request, focused, onLayout, children }: {
  request: LabRequest; focused?: boolean; onLayout?: (event: LayoutChangeEvent) => void; children?: React.ReactNode;
}) {
  const denial = request.approvals.find((a) => a.status === 'denied');
  return (
    <View style={[s.card, focused && s.cardFocused]} onLayout={onLayout}>
      <Text style={s.cardTitle}>{title(request)}</Text>
      <Text style={s.detail}>{when(request.starts_at)} – {when(request.ends_at)}</Text>
      {request.requester_id ? <Text style={s.detail}>By {request.requester_id}</Text> : null}
      {request.course_name ? <Text style={s.detail}>Class: {request.course_name}</Text> : null}
      {request.note ? <Text style={s.detail}>Note: {request.note}</Text> : null}
      {request.video_url ? (
        // Opened only by the person tapping it; the server never fetches it.
        <Text style={s.link} accessibilityRole="link" onPress={() => void Linking.openURL(request.video_url!)}>
          Demo video
        </Text>
      ) : null}
      {request.attachment_name ? <Text style={s.detail}>PDF: {request.attachment_name}</Text> : null}
      <Text style={[s.status, statusStyle(request.status)]}>{request.status.toUpperCase()}</Text>
      {request.approvals.map((a) => (
        <Text key={a.role} style={s.detail}>
          {a.role === 'admin' ? 'Lab admin' : `Teacher ${a.approver_id}`}: {a.status}
        </Text>
      ))}
      {denial?.reason ? <Text style={[s.detail, s.denied]}>Reason: {denial.reason}</Text> : null}
      {children}
    </View>
  );
}

// An approved request is a time window in which its requester may borrow. Scan now opens
// the scanner straight away (on the Kit tab for a kit box) instead of going back home first.
function ScanNow({ request, now }: { request: LabRequest; now: number }) {
  if (request.status !== 'approved' || now >= Date.parse(request.ends_at)) return null;
  const upcoming = now < Date.parse(request.starts_at);
  const scanFor = request.kind === 'lab_usage'
    ? `any item in ${request.lab_name ?? 'the lab'}`
    : request.item_name ?? 'the requested item';
  const open = () => router.push({
    pathname: '/items',
    params: { mode: request.item_is_kit ? 'kit' : 'single', scan: scanFor },
  });
  return (
    <View style={{ gap: 6 }}>
      <AppButton label="Scan now" icon="scan-outline" onPress={open} disabled={upcoming} />
      {upcoming ? <Text style={s.detail}>You can borrow from {when(request.starts_at)}.</Text> : null}
    </View>
  );
}

function DecisionBox({ request, onDone }: { request: LabRequest; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = async (decision: 'approve' | 'deny') => {
    if (decision === 'deny' && !reason.trim()) {
      setError('Write a reason before denying.');
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      await decideRequestApi(request.id, decision, reason.trim() || undefined);
      onDone();
    } catch (e) {
      setError(getErrorMessage(e, 'Could not save your decision.'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <TextInput
        style={[s.input, s.multiline]}
        value={reason}
        onChangeText={setReason}
        placeholder="Reason (required to deny)"
        multiline
      />
      {error ? <InlineNotice message={error} tone="error" /> : null}
      <View style={s.row}>
        <AppButton label="Approve" onPress={() => void decide('approve')} busy={busy === 'approve'} disabled={busy !== null} />
        <AppButton label="Deny" onPress={() => void decide('deny')} busy={busy === 'deny'} disabled={busy !== null} variant="secondary" />
      </View>
    </View>
  );
}

export default function RequestsScreen() {
  const { user } = useAuth();
  const isTeacher = user?.role === 'teacher';
  const [mine, setMine] = useState<LabRequest[] | null>(null);
  const [toApprove, setToApprove] = useState<LabRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  // When the list was loaded: decides which approved requests can be scanned now.
  const [loadedAt, setLoadedAt] = useState(0);
  // Opened from a notification: that request is outlined and scrolled to.
  const { focusId, scrollRef, onFocusLayout } = useFocusTarget();
  const focusProps = (r: LabRequest) =>
    (r.id === focusId ? { focused: true, onLayout: onFocusLayout } : {});

  const load = useCallback(async () => {
    setError(null);
    try {
      const [own, waiting] = await Promise.all([
        getMyRequestsApi(),
        isTeacher ? getRequestsToApproveApi() : Promise.resolve({ data: [], total: 0 }),
      ]);
      setMine(own.data);
      setLoadedAt(Date.now());
      setToApprove(waiting.data);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not load requests.'));
    }
  }, [isTeacher]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const cancel = async (id: number) => {
    try { await cancelRequestApi(id); await load(); }
    catch (e) { setError(getErrorMessage(e, 'Could not cancel the request.')); }
  };

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView ref={scrollRef} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Requests</Text>
        <AppButton label="New request" onPress={() => router.push('./request-new')} />
        {error ? <InlineNotice message={error} tone="error" /> : null}

        {isTeacher ? (
          <>
            <Text style={s.subtitle}>Waiting for your approval</Text>
            {toApprove.length === 0 ? <Text style={s.description}>Nothing to decide right now.</Text> : null}
            {toApprove.map((r) => (
              <RequestCard key={`a${r.id}`} request={r} {...focusProps(r)}>
                <DecisionBox request={r} onDone={() => void load()} />
              </RequestCard>
            ))}
          </>
        ) : null}

        <Text style={s.subtitle}>My requests</Text>
        {mine === null && !error ? <ActivityIndicator accessibilityLabel="Loading requests" /> : null}
        {mine?.length === 0 ? <Text style={s.description}>You have not made any requests.</Text> : null}
        {mine?.map((r) => (
          <RequestCard key={r.id} request={r} {...focusProps(r)}>
            {r.status === 'pending' ? (
              <AppButton label="Cancel request" onPress={() => void cancel(r.id)} variant="secondary" />
            ) : null}
            <ScanNow request={r} now={loadedAt} />
          </RequestCard>
        ))}
        <Text style={s.description}>
          For a note, complaint or other feedback, use Feedback in History.
        </Text>
      </ScrollView>
    </View>
  );
}
