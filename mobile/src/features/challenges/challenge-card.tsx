import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { db } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';
import { formatNumber, pluralWith } from '@/lib/number';
import { todayKey } from '@/lib/date';

import { AddSet } from './add-set';
import { ChallengeBar } from './challenge-bar';
import { describeProgress, formatReps } from './progress';
import { logChallengeSet, undoLastChallengeSet } from './repository';
import { SetList } from './set-list';
import { useChallenges, type ChallengeSummary } from './use-challenges';

/**
 * Wyzwania na „Dziś”: kafelek na każde trwające i przycisk do listy. Seria ląduje tu jednym
 * dotknięciem — po to wyzwanie stoi na pierwszym ekranie, a nie w zakładce.
 */
export function ChallengesSection() {
  const today = todayKey();
  const active = useChallenges(today).filter((item) => item.progress.phase === 'ACTIVE');

  return (
    <View style={styles.section}>
      {active.map((item) => (
        <ChallengeCard key={item.challenge.id} item={item} today={today} />
      ))}
      <Button
        label={active.length === 0 ? 'Wyzwanie dzienne' : 'Wszystkie wyzwania'}
        icon="flag"
        variant="secondary"
        onPress={() => router.push('/challenge')}
      />
    </View>
  );
}

/** Jak długo wisi potwierdzenie zapisu — dość, by je przeczytać, i nie dłużej. */
const CONFIRMATION_MS = 4000;

function ChallengeCard({ item, today }: { item: ChallengeSummary; today: string }) {
  const theme = useTheme();
  const { challenge, progress, recent, todaySets } = item;
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  // Seria dodana z ekranu startowego, często w biegu i bez patrzenia — więc potwierdzenie
  // i wibracja mówią, że weszła i ile to dziś razem.
  const add = (reps: number) => {
    logChallengeSet(db, challenge.id, reps, today);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setConfirmation(
      `Zapisano serię: ${formatReps(reps)}. Dziś razem ${formatNumber(progress.doneToday + reps)}.`,
    );
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setConfirmation(null), CONFIRMATION_MS);
  };

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            WYZWANIE · DZIEŃ {progress.dayNumber}/{progress.totalDays}
          </ThemedText>
          <ThemedText type="smallBold">{challenge.title}</ThemedText>
        </View>
        <ThemedText type="smallBold">
          {formatNumber(progress.done)} / {formatNumber(challenge.targetReps)}
        </ThemedText>
      </View>

      <ChallengeBar done={progress.done} target={challenge.targetReps} expected={progress.expected} />

      <ThemedText type="small" themeColor="textSecondary">
        {describeProgress(progress)}
        {progress.doneToday > 0 ? ` Dziś: ${formatNumber(progress.doneToday)}.` : ''}
        {progress.streak > 1 ? ` Seria ${pluralWith(progress.streak, 'dzień', 'dni', 'dni')}.` : ''}
      </ThemedText>

      {/* Klucz z ostatnim rozmiarem: pole bierze go tylko przy montażu. */}
      <AddSet
        key={recent[0] ?? 0}
        recent={recent}
        onAdd={add}
      />

      {confirmation !== null && (
        <View style={styles.confirmation} accessibilityLiveRegion="polite">
          <Icon name="check" size={18} color={theme.success} />
          <ThemedText type="smallBold" style={[styles.flex, { color: theme.success }]}>
            {confirmation}
          </ThemedText>
        </View>
      )}

      {todaySets.length > 0 && (
        <View style={styles.sets}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            DZISIEJSZE SERIE
          </ThemedText>
          <SetList sets={todaySets} />
        </View>
      )}

      <View style={styles.row}>
        <View style={styles.cell}>
          <Button
            label="Cofnij"
            icon="undo"
            variant="secondary"
            disabled={progress.doneToday === 0}
            onPress={() => undoLastChallengeSet(db, challenge.id, today)}
          />
        </View>
        <View style={styles.cell}>
          <Button
            label="Szczegóły"
            icon="chevron_right"
            variant="secondary"
            onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}
          />
        </View>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.three },
  card: { borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  headerText: { flex: 1, gap: Spacing.half },
  row: { flexDirection: 'row', gap: Spacing.two },
  cell: { flex: 1 },
  flex: { flex: 1 },
  confirmation: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  sets: { gap: Spacing.one },
});
