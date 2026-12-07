import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { getErrorMessage } from '@/api/client';
import {
  createRequestApi, getFreeTeachersApi, getRequestOptionsApi, uploadPdfApi,
  type FreeTeacher, type NewRequest, type RequestOptions,
} from '@/api/request.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { DateTimeField } from '@/components/DateTimeField';
import { useAuth } from '@/context/AuthContext';
import { screenStyles as s } from '@/features/shared/screen.styles';

type Kind = 'lab_usage' | 'borrow';
type StudentBorrowType = 'personal' | 'coursework' | 'extracurricular';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function Chip({ label, selected, disabled, onPress }: {
  label: string; selected: boolean; disabled?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.chip, selected && s.chipSelected, disabled && { opacity: 0.45 }]}
    >
      <Text style={[s.chipText, selected && s.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const roundedSoon = () => {
  const d = new Date(Date.now() + 10 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return d;
};

export default function NewRequestScreen() {
  const { user } = useAuth();
  const isTeacher = user?.role === 'teacher';
  const params = useLocalSearchParams<{ item?: string }>();
  const preselectedItem = params.item ? Number(params.item) : null;

  const [options, setOptions] = useState<RequestOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>(preselectedItem ? 'borrow' : 'lab_usage');
  const [borrowType, setBorrowType] = useState<StudentBorrowType>('coursework');
  const [itemId, setItemId] = useState<number | null>(preselectedItem);
  const [labId, setLabId] = useState<number | null>(null);
  const [classId, setClassId] = useState<number | null>(null);
  const [teacherId, setTeacherId] = useState<string | null>(null);
  const [starts, setStarts] = useState(roundedSoon);
  const [ends, setEnds] = useState(() => new Date(roundedSoon().getTime() + 2 * 3600_000));
  const [note, setNote] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [pdf, setPdf] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [freeTeachers, setFreeTeachers] = useState<FreeTeacher[] | null>(null);
  const [checkingTeachers, setCheckingTeachers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getRequestOptionsApi()
      .then((result) => {
        if (!active) return;
        setOptions(result);
        // Not in any class: coursework is impossible, start on a reason that works.
        if (result.classes.length === 0) setBorrowType('extracurricular');
      })
      .catch((e) => { if (active) setLoadError(getErrorMessage(e, 'Could not load the form.')); });
    return () => { active = false; };
  }, []);

  const needsFreeTeacher = !isTeacher && kind === 'lab_usage';
  const findFreeTeachers = useCallback(async () => {
    setCheckingTeachers(true);
    setError(null);
    try {
      setFreeTeachers(await getFreeTeachersApi(starts.toISOString(), ends.toISOString()));
      setTeacherId(null);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not check which teachers are free.'));
    } finally {
      setCheckingTeachers(false);
    }
  }, [starts, ends]);

  const changeTime = (setter: (d: Date) => void) => (value: Date) => {
    setter(value);
    setFreeTeachers(null); // the free list depends on the window
    if (needsFreeTeacher) setTeacherId(null);
  };

  const pickPdf = async () => {
    setError(null);
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const max = (options?.pdf_max_mb ?? 10) * 1024 * 1024;
    if (asset.size && asset.size > max) {
      setError(`That PDF is larger than ${options?.pdf_max_mb ?? 10} MB.`);
      return;
    }
    setPdf(asset);
  };

  const missing = useMemo(() => {
    if (ends <= starts) return 'The end must be after the start.';
    if (kind === 'lab_usage' && !labId) return 'Choose a lab.';
    if (kind === 'borrow' && !itemId) return 'Choose an item.';
    if (needsFreeTeacher && !teacherId) return 'Find and choose a free teacher.';
    if (!isTeacher && kind === 'borrow') {
      if (borrowType === 'coursework' && !classId) return 'Choose the class this is for.';
      if (borrowType === 'extracurricular' && !teacherId) return 'Choose the supervising teacher.';
      if (borrowType === 'personal' && !videoUrl.trim()) return 'Add the YouTube link to your demo video.';
      if (borrowType === 'personal' && !pdf) return 'Attach your literature review (PDF).';
    }
    return null;
  }, [borrowType, classId, ends, isTeacher, itemId, kind, labId, needsFreeTeacher, pdf, starts, teacherId, videoUrl]);

  const submit = async () => {
    if (missing || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const request: NewRequest = {
        kind, starts_at: starts.toISOString(), ends_at: ends.toISOString(),
        note: note.trim() || undefined,
      };
      if (kind === 'lab_usage') {
        request.lab_id = labId ?? undefined;
        if (needsFreeTeacher) request.chosen_teacher_id = teacherId ?? undefined;
      } else {
        request.item_id = itemId ?? undefined;
        if (!isTeacher) {
          request.borrow_type = borrowType;
          if (borrowType === 'coursework') request.timetable_id = classId ?? undefined;
          if (borrowType === 'extracurricular') request.chosen_teacher_id = teacherId ?? undefined;
          if (borrowType === 'personal') {
            request.video_url = videoUrl.trim();
            request.attachment_id = pdf ? await uploadPdfApi(pdf) : undefined;
          }
        }
      }
      await createRequestApi(request);
      router.replace('./requests');
    } catch (e) {
      setError(getErrorMessage(e, 'Could not send the request.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!options) {
    return (
      <View style={s.screen}>
        <PageTop />
        {loadError ? <InlineNotice message={loadError} tone="error" /> : <ActivityIndicator accessibilityLabel="Loading form" />}
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>New request</Text>
        <Text style={s.description}>
          Ask to use the lab or to borrow outside your class times. You will get a notification when it is decided.
        </Text>

        <Text style={s.label}>What do you need?</Text>
        <View style={s.row} accessibilityRole="radiogroup">
          <Chip label="Use the lab" selected={kind === 'lab_usage'} onPress={() => setKind('lab_usage')} />
          <Chip label="Borrow outside class" selected={kind === 'borrow'} onPress={() => setKind('borrow')} />
        </View>

        {kind === 'borrow' && !isTeacher ? (
          <>
            <Text style={s.label}>Why?</Text>
            <View style={s.row} accessibilityRole="radiogroup">
              <Chip label="Coursework" selected={borrowType === 'coursework'} onPress={() => { setBorrowType('coursework'); setTeacherId(null); }} />
              <Chip label="Extracurricular" selected={borrowType === 'extracurricular'} onPress={() => { setBorrowType('extracurricular'); setTeacherId(null); }} />
              <Chip label="Personal project" selected={borrowType === 'personal'} onPress={() => { setBorrowType('personal'); setTeacherId(null); }} />
            </View>
            <Text style={s.description}>
              {borrowType === 'coursework'
                ? 'The teacher of the class you pick approves, then the lab admin.'
                : borrowType === 'extracurricular'
                  ? 'You pick the supervising teacher (they are told); the lab admin approves.'
                  : 'The lab admin approves.'}
            </Text>
          </>
        ) : null}

        {kind === 'lab_usage' ? (
          <>
            <Text style={s.label}>Lab</Text>
            <View style={s.row}>
              {options.labs.map((lab) => (
                <Chip key={lab.id} label={lab.name ?? `Lab ${lab.id}`} selected={labId === lab.id} onPress={() => setLabId(lab.id)} />
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={s.label}>Item</Text>
            <View style={s.row}>
              {options.items.map((item) => (
                <Chip key={item.id} label={item.name} selected={itemId === item.id} onPress={() => setItemId(item.id)} />
              ))}
            </View>
          </>
        )}

        <DateTimeField label="From" value={starts} onChange={changeTime(setStarts)} minimumDate={new Date()} />
        <DateTimeField label="Until" value={ends} onChange={changeTime(setEnds)} minimumDate={starts} />

        {needsFreeTeacher ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Teacher who approves (must be free then)</Text>
            <AppButton label="Find free teachers" onPress={() => void findFreeTeachers()} busy={checkingTeachers} variant="secondary" />
            {freeTeachers && !freeTeachers.some((t) => !t.busy && t.has_account) ? (
              <InlineNotice message="No teacher who has signed in is free at that time. Try another time." tone="info" />
            ) : null}
            <View style={s.row}>
              {freeTeachers?.map((t) => (
                <Chip
                  key={t.id}
                  label={t.busy ? `${t.id} (has a class then)` : t.has_account ? t.id : `${t.id} (not signed in yet)`}
                  selected={teacherId === t.id}
                  disabled={t.busy || !t.has_account}
                  onPress={() => setTeacherId(t.id)}
                />
              ))}
            </View>
          </View>
        ) : null}

        {kind === 'borrow' && !isTeacher && borrowType === 'coursework' ? (
          <>
            <Text style={s.label}>Class (its teacher approves)</Text>
            <View style={s.row}>
              {options.classes.length === 0 ? (
                <Text style={s.description}>
                  You are not in any class. For a club or your own project, choose Extracurricular or Personal project.
                </Text>
              ) : null}
              {options.classes.map((c) => (
                <Chip
                  key={c.id}
                  label={`${c.course_name} · ${DAYS[c.day_of_week]} ${c.start_time.slice(0, 5)} · ${c.teacher_id ?? 'no teacher yet'}`}
                  selected={classId === c.id}
                  disabled={!c.teacher_id}
                  onPress={() => setClassId(c.id)}
                />
              ))}
            </View>
          </>
        ) : null}

        {kind === 'borrow' && !isTeacher && borrowType === 'extracurricular' ? (
          <>
            <Text style={s.label}>Supervising teacher (told about it; the admin approves)</Text>
            <View style={s.row}>
              {options.teachers.map((t) => (
                <Chip key={t.id} label={t.id} selected={teacherId === t.id} onPress={() => setTeacherId(t.id)} />
              ))}
            </View>
          </>
        ) : null}

        {kind === 'borrow' && !isTeacher && borrowType === 'personal' ? (
          <View style={{ gap: 8 }}>
            <Text style={s.label}>Demo video (YouTube link)</Text>
            <TextInput
              style={s.input}
              value={videoUrl}
              onChangeText={setVideoUrl}
              placeholder="https://youtu.be/..."
              autoCapitalize="none"
              keyboardType="url"
            />
            <Text style={s.description}>Make sure the video is public or unlisted so the admin can watch it.</Text>
            <Text style={s.label}>Literature review (PDF, max {options.pdf_max_mb} MB)</Text>
            <AppButton label={pdf ? `PDF: ${pdf.name}` : 'Choose PDF'} onPress={() => void pickPdf()} variant="secondary" />
          </View>
        ) : null}

        <Text style={s.label}>Note (optional)</Text>
        <TextInput
          style={[s.input, s.multiline]}
          value={note}
          onChangeText={setNote}
          placeholder="What is it for?"
          multiline
          maxLength={2000}
        />

        {error ? <InlineNotice message={error} tone="error" /> : null}
        {missing ? <Text style={s.description}>{missing}</Text> : null}
        <AppButton label="Send request" onPress={() => void submit()} busy={submitting} disabled={Boolean(missing)} />
        <AppButton label="My requests" onPress={() => router.replace('./requests')} variant="secondary" />
      </ScrollView>
    </View>
  );
}
