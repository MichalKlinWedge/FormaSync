import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { ChallengeBar } from '@/features/challenges/challenge-bar';
import type { ChallengePhase } from '@/features/challenges/progress';
import { useChallenges, type ChallengeSummary } from '@/features/challenges/use-challenges';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, todayKey } from '@/lib/date';
import { formatNumber } from '@/lib/number';

const GROUPS: { phase: ChallengePhase; label: string }[] = [
  { phase: 'ACTIVE', label: 'TRWAJĄCE' },
  { phase: 'UPCOMING', label: 'NADCHODZĄCE' },
  { phase: 'FINISHED', label: 'ZAKOŃCZONE' },
];

export default function ChallengesScreen() {
  const today = todayKey();
  const items = useChallenges(today);

  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        <Button label="Nowe wyzwanie" icon="add" onPress={() => router.push('/challenge/form')} />

        {items.length === 0 && (
          <ThemedText type="small" themeColor="textSecondary">
            Wyzwanie to jedno ćwiczenie robione codziennie przez wybrany okres — np. 1000
            podciągnięć w 30 dni. Serie dopisujesz o dowolnej porze, a aplikacja liczy sumę i mówi,
            ile zrobić dziś, żeby zdążyć.
          </ThemedText>
        )}

        {GROUPS.map(({ phase, label }) => {
          const group = items.filter((item) => item.progress.phase === phase);
          if (group.length === 0) return null;
          return (
            <View key={phase} style={styles.group}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                {label}
              </ThemedText>
              {group.map((item) => (
                <ChallengeRow key={item.challenge.id} item={item} />
              ))}
            </View>
          );
        })}
      </ScrollView>
    </ThemedView>
  );
}

function ChallengeRow({ item }: { item: ChallengeSummary }) {
  const theme = useTheme();
  const { challenge, progress } = item;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 }]}>
      <View style={styles.rowHeader}>
        <View style={styles.flex}>
          <ThemedText type="smallBold">{challenge.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {formatDate(challenge.startDate)} – {formatDate(challenge.endDate)}
          </ThemedText>
        </View>
        <ThemedText type="smallBold">
          {formatNumber(progress.done)} / {formatNumber(challenge.targetReps)}
        </ThemedText>
      </View>
      <ChallengeBar
        done={progress.done}
        target={challenge.targetReps}
        expected={progress.phase === 'ACTIVE' ? progress.expected : null}
        height={8}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.four, paddingBottom: Spacing.six },
  group: { gap: Spacing.two },
  row: { borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  rowHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
});
