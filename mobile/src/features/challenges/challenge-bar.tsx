import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import { ratio } from './progress';

type Props = {
  done: number;
  target: number;
  /** Gdzie przy równym tempie powinna stać suma na koniec dnia; null — bez kreski. */
  expected: number | null;
  height?: number;
};

/**
 * Pasek sumy z kreską równego tempa. Kreski nie ma, gdy pokryłaby się z krawędzią paska
 * albo gdy cel już osiągnięty — wtedy nic by nie mówiła.
 */
export function ChallengeBar({ done, target, expected, height = 12 }: Props) {
  const theme = useTheme();
  const met = done >= target;
  const pace = expected === null || met ? null : ratio(expected, target);
  const showPace = pace !== null && pace > 0 && pace < 1;

  return (
    <View
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: theme.backgroundSelected }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: target, now: Math.min(done, target) }}>
      <View
        style={[
          styles.fill,
          {
            width: `${ratio(done, target) * 100}%`,
            borderRadius: height / 2,
            backgroundColor: met ? theme.success : theme.accent,
          },
        ]}
      />
      {showPace && (
        <View style={[styles.pace, { left: `${pace * 100}%`, backgroundColor: theme.text }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { width: '100%', overflow: 'hidden' },
  fill: { height: '100%' },
  pace: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1 },
});
