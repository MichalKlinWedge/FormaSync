import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { db } from '@/db/client';
import { formatNumber, pluralWith } from '@/lib/number';
import { todayKey } from '@/lib/date';

import { AddSet } from './add-set';
import { ChallengeBar } from './challenge-bar';
import { describeProgress } from './progress';
import { logChallengeSet, undoLastChallengeSet } from './repository';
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

function ChallengeCard({ item, today }: { item: ChallengeSummary; today: string }) {
  const { challenge, progress, recent } = item;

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
        onAdd={(reps) => logChallengeSet(db, challenge.id, reps, today)}
      />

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
});
