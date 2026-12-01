import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { NumberField } from '@/components/number-field';
import { RangeCalendar, type DateRange } from '@/components/range-calendar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { db } from '@/db/client';
import { formatReps, periodDays } from '@/features/challenges/progress';
import {
  ChallengeValidationError,
  createChallenge,
  deleteChallenge,
  getChallenge,
  updateChallenge,
} from '@/features/challenges/repository';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDate, todayKey } from '@/lib/date';
import { pluralWith } from '@/lib/number';

const EXERCISES = ['Podciąganie na drążku', 'Pompki', 'Przysiady', 'Brzuszki', 'Dipy'];
const TARGETS = [500, 1000, 2000, 3000];
const LENGTHS = [7, 30, 100];

export default function ChallengeFormScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined ? null : Number(params.id);
  const existing = id === null ? undefined : getChallenge(db, id);
  const today = todayKey();

  const [title, setTitle] = useState(existing?.title ?? '');
  const [target, setTarget] = useState<number | null>(existing?.targetReps ?? 1000);
  // Pole trzyma własny tekst; wybór z chipów musi je odświeżyć, a pisanie — już nie.
  const [targetField, setTargetField] = useState(0);
  const [range, setRange] = useState<DateRange>(
    existing === undefined
      ? { from: today, to: addDays(today, 29) }
      : { from: existing.startDate, to: existing.endDate },
  );

  const days = periodDays(range.from, range.to);

  const save = () => {
    const input = { title, startDate: range.from, endDate: range.to, targetReps: target ?? 0 };
    try {
      if (id === null) {
        const created = createChallenge(db, input);
        router.replace({ pathname: '/challenge/[id]', params: { id: created } });
      } else {
        updateChallenge(db, id, input);
        router.back();
      }
    } catch (e) {
      Alert.alert(
        'Nie udało się zapisać',
        e instanceof ChallengeValidationError ? e.message : 'Nieznany błąd.',
      );
    }
  };

  const remove = () => {
    if (id === null) return;
    Alert.alert('Usunąć wyzwanie?', 'Znikną też wszystkie zapisane serie.', [
      { text: 'Anuluj', style: 'cancel' },
      {
        text: 'Usuń',
        style: 'destructive',
        onPress: () => {
          deleteChallenge(db, id);
          router.dismissTo('/challenge');
        },
      },
    ]);
  };

  return (
    <ThemedView style={styles.flex}>
      <Stack.Screen options={{ title: id === null ? 'Nowe wyzwanie' : 'Zmień wyzwanie' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            ĆWICZENIE
          </ThemedText>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="np. Podciąganie na drążku"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }]}
          />
          <View style={styles.chips}>
            {EXERCISES.map((name) => (
              <Chip key={name} label={name} selected={title.trim() === name} onPress={() => setTitle(name)} />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            SUMA POWTÓRZEŃ
          </ThemedText>
          <View style={styles.chips}>
            {TARGETS.map((value) => (
              <Chip key={value} label={String(value)} selected={target === value} onPress={() => {
                  setTarget(value);
                  setTargetField((n) => n + 1);
                }}
              />
            ))}
          </View>
          <NumberField key={targetField} label="Ile powtórzeń w całym okresie" value={target} onChange={setTarget} />
        </View>

        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            OKRES
          </ThemedText>
          <View style={styles.chips}>
            {LENGTHS.map((length) => (
              <Chip
                key={length}
                label={`${length} dni`}
                selected={days === length}
                onPress={() => setRange({ from: range.from, to: addDays(range.from, length - 1) })}
              />
            ))}
          </View>
          <RangeCalendar range={range} onChange={setRange} />
          <ThemedText type="small" themeColor="textSecondary">
            {formatDate(range.from)} – {formatDate(range.to)} · {pluralWith(days, 'dzień', 'dni', 'dni')}
            {target !== null && target > 0 ? ` · średnio ${formatReps(Math.ceil(target / days))} dziennie` : ''}
          </ThemedText>
        </View>

        <Button label="Zapisz" icon="check" onPress={save} />
        {id !== null && <Button label="Usuń wyzwanie" icon="delete" variant="danger" onPress={remove} />}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.four, paddingBottom: Spacing.six },
  section: { gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  input: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
