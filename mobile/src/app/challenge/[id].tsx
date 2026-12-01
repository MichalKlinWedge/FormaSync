import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { db } from '@/db/client';
import { formatTime } from '@/features/hydration/day';
import { AddSet } from '@/features/challenges/add-set';
import { ChallengeBar } from '@/features/challenges/challenge-bar';
import { describeProgress, formatReps } from '@/features/challenges/progress';
import {
  ChallengeValidationError,
  logChallengeSet,
  removeChallengeSet,
} from '@/features/challenges/repository';
import { useChallenge } from '@/features/challenges/use-challenges';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDate, formatDayWithWeekday, todayKey } from '@/lib/date';
import { formatNumber, pluralWith } from '@/lib/number';

export default function ChallengeScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string }>();
  const id = Number(params.id);
  const today = todayKey();
  // Dzień, do którego dopisujemy. Zwykle dziś; dotknięcie dnia na liście pozwala dopisać
  // serię zapomnianą wcześniej.
  const [picked, setPicked] = useState<string | null>(null);
  const details = useChallenge(id, today, picked ?? today);

  if (details === null) {
    return (
      <ThemedView style={[styles.flex, styles.content]}>
        <ThemedText type="small" themeColor="textSecondary">
          Tego wyzwania już nie ma.
        </ThemedText>
      </ThemedView>
    );
  }

  const { challenge, progress, recent, sets, days } = details;
  const inPeriod = (key: string) => key >= challenge.startDate && key <= challenge.endDate;
  const dayKey = picked !== null && inPeriod(picked) ? picked : inPeriod(today) ? today : null;
  const maxDay = Math.max(progress.basePace, ...days.map((day) => day.reps), 1);

  const add = (reps: number) => {
    if (dayKey === null) return;
    try {
      logChallengeSet(db, id, reps, dayKey);
    } catch (e) {
      Alert.alert('Nie zapisano serii', e instanceof ChallengeValidationError ? e.message : 'Nieznany błąd.');
    }
  };

  const dayLabel = (key: string) =>
    key === today ? 'dziś' : key === addDays(today, -1) ? 'wczoraj' : formatDayWithWeekday(key);

  return (
    <ThemedView style={styles.flex}>
      <Stack.Screen options={{ title: challenge.title }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.group}>
          <View style={styles.header}>
            <ThemedText type="title">{formatNumber(progress.done)}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              z {formatReps(challenge.targetReps)}
            </ThemedText>
          </View>
          <ChallengeBar
            done={progress.done}
            target={challenge.targetReps}
            expected={progress.phase === 'ACTIVE' ? progress.expected : null}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {describeProgress(progress)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {formatDate(challenge.startDate)} – {formatDate(challenge.endDate)}
            {progress.phase === 'ACTIVE' ? ` · dzień ${progress.dayNumber} z ${progress.totalDays}` : ''}
          </ThemedText>
        </View>

        <View style={styles.stats}>
          <Stat label="Dziś" value={formatNumber(progress.doneToday)} />
          <Stat label="Norma dziś" value={progress.phase === 'ACTIVE' ? formatNumber(progress.todayNeed) : '—'} />
          <Stat label="Zostało" value={formatNumber(progress.remaining)} />
          <Stat label="Seria dni" value={formatNumber(progress.streak)} />
        </View>

        {dayKey !== null && (
          <View style={styles.group}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              DOPISZ SERIĘ · {dayLabel(dayKey).toUpperCase()}
            </ThemedText>
            <AddSet key={recent[0] ?? 0} recent={recent} onAdd={add} />
            {dayKey !== today && inPeriod(today) && (
              <Button label="Wróć do dziś" icon="undo" variant="secondary" onPress={() => setPicked(null)} />
            )}
          </View>
        )}

        {dayKey !== null && (
          <View style={styles.group}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              SERIE · {dayLabel(dayKey).toUpperCase()}
            </ThemedText>
            {sets.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Jeszcze ani jednej serii.
              </ThemedText>
            ) : (
              sets.map((set) => {
                const at = new Date(set.loggedAt);
                const time = formatTime(at.getHours() * 60 + at.getMinutes());
                return (
                  <View key={set.id} style={styles.setRow}>
                    <ThemedText type="small" themeColor="textSecondary" style={styles.setTime}>
                      {time}
                    </ThemedText>
                    <ThemedText type="small" style={styles.flex}>
                      {formatReps(set.reps)}
                    </ThemedText>
                    <Pressable
                      accessibilityLabel={`Usuń serię z ${time}`}
                      hitSlop={8}
                      onPress={() => removeChallengeSet(db, set.id)}>
                      <Icon name="close" size={20} color={theme.textSecondary} />
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>
        )}

        {days.length > 0 && (
          <View style={styles.group}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              DZIEŃ PO DNIU
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Kreska to równe tempo: {formatReps(progress.basePace)} dziennie. Dotknij dnia, by
              dopisać do niego zapomnianą serię. Dni z seriami: {pluralWith(progress.activeDays, 'dzień', 'dni', 'dni')}.
            </ThemedText>
            {days.map((day) => (
              <Pressable
                key={day.dayKey}
                onPress={() => setPicked(day.dayKey)}
                style={({ pressed }) => [
                  styles.barRow,
                  day.dayKey === dayKey && { backgroundColor: theme.backgroundSelected },
                  { opacity: pressed ? 0.7 : 1 },
                ]}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.barLabel}>
                  {formatDate(day.dayKey).split(' ').slice(0, 2).join(' ')}
                </ThemedText>
                <View style={[styles.barTrack, { backgroundColor: theme.backgroundElement }]}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        backgroundColor: day.reps >= progress.basePace ? theme.success : theme.accent,
                        width: `${(Math.min(day.reps, maxDay) / maxDay) * 100}%`,
                      },
                    ]}
                  />
                  <View
                    style={[styles.barPace, { left: `${(progress.basePace / maxDay) * 100}%`, backgroundColor: theme.text }]}
                  />
                </View>
                <ThemedText type="small" themeColor="textSecondary" style={styles.barValue}>
                  {day.reps > 0 ? formatNumber(day.reps) : '—'}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        )}

        <Button
          label="Zmień założenia"
          icon="edit"
          variant="secondary"
          onPress={() => router.push({ pathname: '/challenge/form', params: { id } })}
        />
      </ScrollView>
    </ThemedView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.stat}>
      <ThemedText type="smallBold">{value}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.five, paddingBottom: Spacing.six },
  group: { gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  stats: { flexDirection: 'row', gap: Spacing.two },
  stat: { flex: 1, borderRadius: 12, padding: Spacing.two, alignItems: 'center', gap: Spacing.half },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  setTime: { width: 48 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: 8, paddingVertical: Spacing.half },
  barLabel: { width: 64 },
  barTrack: { flex: 1, height: 14, borderRadius: 7, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 7 },
  barPace: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1 },
  barValue: { width: 48, textAlign: 'right' },
});
