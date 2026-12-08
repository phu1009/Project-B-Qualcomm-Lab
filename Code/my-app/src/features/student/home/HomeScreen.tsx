import { useCallback, useMemo, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { TimetableClass } from '@/api/timetable.api';
import { StudentShell } from '@/components/brand/StudentShell';
import { AppButton } from '@/components/ui/AppButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Brand } from '@/constants/brand';
import { useAuth } from '@/context/AuthContext';
import { homeStyles as s } from './home.styles';
import {
  DAY_SHORT,
  classState,
  classesOn,
  currentWeek,
  fromMinutes,
  hhmm,
  timeline,
} from './schedule';
import { useStudentTimetable } from './useStudentTimetable';
import { useFocusTarget } from '@/features/notifications/useFocusTarget';
import { pressedLook } from '@/components/ui/pressedLook';

type View_ = 'cards' | 'timelines';
type IconName = ComponentProps<typeof Ionicons>['name'];

const STATE_LABEL = { live: 'IN CLASS NOW', upcoming: 'UPCOMING', ended: 'ENDED', 'other-day': 'WEEKLY' } as const;

function ClassCard({ cls, isToday, focused, onLayout }: {
  cls: TimetableClass; isToday: boolean; focused?: boolean; onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const state = isToday ? classState(cls) : 'other-day';
  const live = state === 'live';

  return (
    <View style={[s.classCard, focused && s.classCardFocused]} onLayout={onLayout}>
      <View style={s.tagRow}>
        <View style={s.tagRed}><Text style={s.tagRedText}>{STATE_LABEL[state]}</Text></View>
        {live ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Check in to this class"
            onPress={() => router.push('/check-in')}
            style={({ pressed }) => [s.tagGreen, pressed && pressedLook]}
          >
            <Text style={s.tagGreenText}>Live check-in ready</Text>
          </Pressable>
        ) : null}
        <View style={s.flex} />
        <View style={s.tagGray}><Text style={s.tagGrayText}>Lab class</Text></View>
      </View>
      <Text style={s.classTitle}>{cls.course_name}</Text>
      <View style={s.divider} />
      <View style={s.metaRow}>
        <View style={s.meta}>
          <Ionicons name="time-outline" size={16} color={Brand.red} />
          <Text style={s.metaText}>{hhmm(cls.start_time)} - {hhmm(cls.end_time)}</Text>
        </View>
        {cls.teacher_id ? (
          <View style={s.meta}>
            <Ionicons name="person-outline" size={15} color={Brand.red} />
            <Text style={s.metaText}>Teacher: {cls.teacher_id}</Text>
          </View>
        ) : null}
      </View>
      <AppButton
        label="Borrowing equipment"
        icon="scan-outline"
        onPress={() => router.push('/items')}
      />
    </View>
  );
}

function Timeline({ dayClasses, isToday }: { dayClasses: TimetableClass[]; isToday: boolean }) {
  const entries = timeline(dayClasses, isToday);
  return (
    <View style={s.timeline}>
      {entries.map((entry) => entry.kind === 'slot' ? (
        <View key={`slot-${entry.start}`} style={[s.slot, entry.current && s.slotCurrent]}>
          <Text style={s.slotText}>{fromMinutes(entry.start)}</Text>
        </View>
      ) : (
        <Pressable
          key={`class-${entry.cls.id}`}
          accessibilityRole="button"
          onPress={() => router.push('/items')}
          style={({ pressed }) => [s.slotClass, entry.live && s.slotClassLive, pressed && pressedLook]}
        >
          <Text style={s.slotClassTime}>{hhmm(entry.cls.start_time)} - {hhmm(entry.cls.end_time)}</Text>
          <Text style={s.slotClassText}>Course: {entry.cls.course_name}</Text>
          {entry.cls.teacher_id ? <Text style={s.slotClassText}>Teacher: {entry.cls.teacher_id}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.quick, pressed && pressedLook]}>
      <View style={s.quickIcon}><Ionicons name={icon} size={20} color={Brand.red} /></View>
      <Text style={s.quickText}>{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const { user } = useAuth();
  const { classes, loading, error, refetch } = useStudentTimetable();
  const week = useMemo(() => currentWeek(), []);
  const today = week.find((d) => d.isToday) ?? week[0];
  const [picked, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<View_>('cards');
  const [, setTick] = useState(0);
  // Opened from a class notification: that class's day (until another day is
  // picked), its card outlined and scrolled to.
  const { focusId, scrollRef, onFocusLayout } = useFocusTarget();
  const focusDay = classes.find((c) => c.id === focusId)?.day_of_week;
  const selected = picked ?? focusDay ?? today.dayOfWeek;

  // Re-render on focus so "In class now" / check-in tags follow the clock.
  useFocusEffect(useCallback(() => setTick((n) => n + 1), []));

  const selectedDay = week.find((d) => d.dayOfWeek === selected) ?? today;
  const dayClasses = classesOn(classes, selected);
  const daysWithClasses = new Set(classes.map((c) => c.day_of_week));

  return (
    <StudentShell
      tab="home"
      scrollRef={scrollRef}
      showProfile
      refreshControl={<RefreshControl refreshing={false} onRefresh={refetch} tintColor={Brand.red} />}
    >
      <View>
        <Text style={s.hello}>
          Hello, <Text style={s.helloName}>{user?.id ?? 'there'}!</Text>
        </Text>
        <Text style={s.lead}>Practice schedule & equipment borrowing at the Swinburne Vietnam Qualcomm Lab.</Text>
      </View>

      <View style={s.sectionRow}>
        <View style={s.sectionTitleRow}>
          <Ionicons name="calendar-outline" size={18} color={Brand.red} />
          <Text style={s.sectionTitle}>WEEKLY SCHEDULE</Text>
        </View>
        <View style={s.toggle} accessibilityRole="tablist">
          {(['cards', 'timelines'] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === value }}
              onPress={() => setMode(value)}
              style={({ pressed }) => [s.toggleItem, mode === value && s.toggleItemOn, pressed && pressedLook]}
            >
              <Text style={s.toggleText}>{value === 'cards' ? 'Cards' : 'Timelines'}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.days}>
        {week.map((day) => {
          const on = day.dayOfWeek === selected;
          return (
            <Pressable
              key={day.dayOfWeek}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${DAY_SHORT[day.dayOfWeek]} ${day.date.getDate()}`}
              onPress={() => setSelected(day.dayOfWeek)}
              style={({ pressed }) => [s.day, on && s.dayOn, pressed && pressedLook]}
            >
              <Text style={s.dayName}>{DAY_SHORT[day.dayOfWeek]}</Text>
              <Text style={s.dayNum}>{day.date.getDate()}</Text>
              <View style={[s.dot, !daysWithClasses.has(day.dayOfWeek) && s.dotHidden]} />
            </Pressable>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={s.status}>
          <ActivityIndicator color={Brand.red} accessibilityLabel="Loading weekly timetable" />
          <Text style={s.lead}>Loading your timetable...</Text>
        </View>
      ) : error ? (
        <View style={s.status}>
          <InlineNotice message={error} tone="error" />
          <AppButton label="Retry" onPress={() => void refetch()} variant="secondary" />
        </View>
      ) : mode === 'timelines' ? (
        <Timeline dayClasses={dayClasses} isToday={selectedDay.isToday} />
      ) : dayClasses.length === 0 ? (
        <View style={s.emptyCard}>
          <Ionicons name="cafe-outline" size={26} color="#8C8C96" />
          <Text style={s.emptyTitle}>No class on {DAY_SHORT[selected]}</Text>
          <Text style={s.emptyText}>Outside class time you can still borrow with an approved request.</Text>
          <AppButton label="Request equipment" icon="document-text-outline" variant="outline-light" size="sm"
            onPress={() => router.push('/request-new')} />
        </View>
      ) : (
        dayClasses.map((cls) => (
          <ClassCard
            key={cls.id}
            cls={cls}
            isToday={selectedDay.isToday}
            focused={cls.id === focusId}
            onLayout={cls.id === focusId ? onFocusLayout : undefined}
          />
        ))
      )}

      <View style={s.quickRow}>
        <QuickAction icon="happy-outline" label="Check in" onPress={() => router.push('/check-in')} />
        <QuickAction icon="grid-outline" label="Equipment" onPress={() => router.push('/catalog')} />
        <QuickAction icon="document-text-outline" label="Requests" onPress={() => router.push('/requests')} />
      </View>
    </StudentShell>
  );
}
