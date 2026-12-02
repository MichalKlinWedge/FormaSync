import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { db } from '@/db/client';
import { useTheme } from '@/hooks/use-theme';

import { formatReps } from './progress';
import { removeChallengeSet, type ChallengeSet } from './repository';

const pad = (n: number) => String(n).padStart(2, '0');

/** Godzina zapisu serii w strefie telefonu: „07:45”. */
export function setClock(loggedAt: string): string {
  const at = new Date(loggedAt);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * Serie dnia od najświeższej — ta dopiero co dodana stoi na górze, tuż pod przyciskiem,
 * więc od razu widać, że weszła i z jaką liczbą. Krzyżyk usuwa pomyłkę.
 */
export function SetList({ sets, empty }: { sets: ChallengeSet[]; empty?: string }) {
  const theme = useTheme();

  if (sets.length === 0) {
    return empty === undefined ? null : (
      <ThemedText type="small" themeColor="textSecondary">
        {empty}
      </ThemedText>
    );
  }

  return (
    <View style={styles.list}>
      {[...sets].reverse().map((set) => {
        const time = setClock(set.loggedAt);
        return (
          <View key={set.id} style={styles.row}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.time}>
              {time}
            </ThemedText>
            <ThemedText type="small" style={styles.reps}>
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
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  time: { width: 48 },
  reps: { flex: 1 },
});
