import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMemo } from 'react';

import { db } from '@/db/client';
import { challengeLogs, challenges } from '@/db/schema';
import { addDays } from '@/lib/date';

import { challengeProgress, type ChallengeProgress } from './progress';
import {
  challengeSetsOn,
  getChallenge,
  listChallenges,
  recentSetSizes,
  repsByDay,
  type Challenge,
  type ChallengeSet,
} from './repository';

export type ChallengeSummary = {
  challenge: Challenge;
  progress: ChallengeProgress;
  recent: number[];
  /** Dzisiejsze serie — kafelek na „Dziś” pokazuje je pod przyciskiem dodawania. */
  todaySets: ChallengeSet[];
};

/** Sygnał zmiany: każda zapisana seria i każda zmiana założeń przelicza widok. */
function useChallengeSignals() {
  const { data: rows } = useLiveQuery(db.select({ id: challenges.id }).from(challenges));
  const { data: logs } = useLiveQuery(db.select({ id: challengeLogs.id }).from(challengeLogs));
  return [rows, logs] as const;
}

/** Wszystkie wyzwania z postępem na dziś. */
export function useChallenges(today: string): ChallengeSummary[] {
  const [rows, logs] = useChallengeSignals();
  return useMemo(
    () =>
      listChallenges(db).map((challenge) => ({
        challenge,
        progress: challengeProgress(challenge, repsByDay(db, challenge.id), today),
        recent: recentSetSizes(db, challenge.id),
        todaySets: challengeSetsOn(db, challenge.id, today),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sygnały zmiany, dane czytają funkcje repozytorium
    [rows, logs, today],
  );
}

export type ChallengeDay = { dayKey: string; reps: number };

export type ChallengeDetails = ChallengeSummary & {
  /** Serie z wybranego dnia. */
  sets: ChallengeSet[];
  /** Dni okresu do dziś, od najnowszego — także puste, bo dzień bez serii to ten, o którym warto wiedzieć. */
  days: ChallengeDay[];
};

export function useChallenge(id: number, today: string, dayKey: string): ChallengeDetails | null {
  const [rows, logs] = useChallengeSignals();
  return useMemo(() => {
    const challenge = getChallenge(db, id);
    if (challenge === undefined) return null;
    const byDay = repsByDay(db, id);
    const last = today < challenge.endDate ? today : challenge.endDate;
    const days: ChallengeDay[] = [];
    for (let key = last; key >= challenge.startDate; key = addDays(key, -1)) {
      days.push({ dayKey: key, reps: byDay.get(key) ?? 0 });
    }
    return {
      challenge,
      progress: challengeProgress(challenge, byDay, today),
      recent: recentSetSizes(db, id),
      todaySets: challengeSetsOn(db, id, today),
      sets: challengeSetsOn(db, id, dayKey),
      days,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sygnały zmiany, dane czytają funkcje repozytorium
  }, [rows, logs, id, today, dayKey]);
}
