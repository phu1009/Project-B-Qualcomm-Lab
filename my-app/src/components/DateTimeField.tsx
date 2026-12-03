import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Colors, Spacing } from '@/constants/theme';

interface DateTimeFieldProps {
  label: string;
  value: Date;
  onChange: (value: Date) => void;
  minimumDate?: Date;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const display = (d: Date) => d.toLocaleString(undefined, {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

// Native date + time pickers (Android: two dialogs, iOS: one inline picker).
// The picker has no web version, so web gets a "YYYY-MM-DD HH:MM" text field.
export function DateTimeField({ label, value, onChange, minimumDate }: DateTimeFieldProps) {
  const [iosOpen, setIosOpen] = useState(false);
  const [webText, setWebText] = useState(toLocalInput(value));

  const openAndroid = () => {
    DateTimePickerAndroid.open({
      value, mode: 'date', minimumDate,
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        DateTimePickerAndroid.open({
          value: date, mode: 'time', is24Hour: true,
          onChange: (timeEvent, time) => {
            if (timeEvent.type === 'set' && time) onChange(time);
          },
        });
      },
    });
  };

  if (Platform.OS === 'web') {
    return (
      <View style={styles.field}>
        <Text style={styles.label}>{label}</Text>
        <TextInput
          style={styles.input}
          value={webText}
          placeholder="YYYY-MM-DD HH:MM"
          onChangeText={(text) => {
            setWebText(text);
            const parsed = new Date(text.replace(' ', 'T'));
            if (!Number.isNaN(parsed.getTime())) onChange(parsed);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${display(value)}. Change`}
        onPress={() => (Platform.OS === 'android' ? openAndroid() : setIosOpen((open) => !open))}
        style={styles.input}
      >
        <Text style={styles.value}>{display(value)}</Text>
      </Pressable>
      {Platform.OS === 'ios' && iosOpen ? (
        <DateTimePicker
          value={value}
          mode="datetime"
          display="inline"
          minimumDate={minimumDate}
          onChange={(_event, date) => { if (date) onChange(date); }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  label: { color: Colors.light.textSecondary, fontWeight: '600' },
  input: {
    minHeight: 48,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.light.textSecondary,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    color: Colors.light.text,
  },
  value: { color: Colors.light.text },
});
