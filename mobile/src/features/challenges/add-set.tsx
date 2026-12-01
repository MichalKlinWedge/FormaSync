import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { CompactNumberInput } from '@/components/compact-number-input';
import { Spacing } from '@/constants/theme';

type Props = {
  /** Ostatnie rozmiary serii — każdy staje się przyciskiem „+N”. */
  recent: number[];
  onAdd: (reps: number) => void;
};

/** Gdy nie ma jeszcze żadnej serii, podpowiadamy okrągłe liczby. */
const DEFAULT_SIZES = [5, 10];

/**
 * Dopisanie serii: jednym dotknięciem rozmiar, który się powtarza, albo wpisana liczba.
 * Pole po zapisie zostaje wypełnione — następna seria bywa zwykle taka sama.
 */
export function AddSet({ recent, onAdd }: Props) {
  const [reps, setReps] = useState<number | null>(recent[0] ?? null);
  const sizes = recent.length > 0 ? recent : DEFAULT_SIZES;

  return (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        {sizes.map((size) => (
          <Chip key={size} label={`+${size}`} selected={false} onPress={() => onAdd(size)} />
        ))}
      </View>
      <View style={styles.row}>
        <View style={styles.input}>
          <CompactNumberInput value={reps} suffix="powt." placeholder="8" onChange={setReps} />
        </View>
        <View style={styles.button}>
          <Button
            label="Dodaj serię"
            icon="add"
            disabled={reps === null || reps <= 0}
            onPress={() => {
              if (reps !== null && reps > 0) onAdd(reps);
            }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  input: { flex: 1 },
  button: { flex: 1 },
});
