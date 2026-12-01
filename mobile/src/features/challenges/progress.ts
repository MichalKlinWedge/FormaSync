import { addDays, daysBetween } from '@/lib/date';
import { pluralWith } from '@/lib/number';

/**
 * Postęp wyzwania policzony z sum dziennych. Bez bazy i bez zegara — dzień „dziś” przychodzi
 * z zewnątrz, więc to samo wyzwanie da się sprawdzić w teście na dowolny dzień okresu.
 */

export type ChallengePeriod = { startDate: string; endDate: string; targetReps: number };

export type ChallengePhase = 'UPCOMING' | 'ACTIVE' | 'FINISHED';

export type ChallengeProgress = {
  phase: ChallengePhase;
  /** Długość okresu w dniach, z pierwszym i ostatnim włącznie. */
  totalDays: number;
  /** Za ile dni start; 0, gdy już trwa albo minęło. */
  startsIn: number;
  /** Który to dzień wyzwania (1…totalDays); 0 przed startem, totalDays po końcu. */
  dayNumber: number;
  /** Ile dni zostało razem z dzisiejszym; 0 po końcu. */
  daysLeft: number;
  done: number;
  doneToday: number;
  remaining: number;
  /**
   * Dzisiejsza norma: to, co zostało rano, rozłożone równo na dni do końca. Zaległość z wczoraj
   * podnosi ją, zapas obniża — dzięki temu zawsze wiadomo, ile zrobić dziś, żeby zdążyć.
   */
  todayNeed: number;
  /** Ile z dzisiejszej normy jeszcze brakuje. */
  todayLeft: number;
  /** Gdzie powinna stać suma na koniec dzisiejszego dnia przy równym tempie. */
  expected: number;
  /** Równe tempo od startu: suma podzielona na wszystkie dni. */
  basePace: number;
  /** Dni z rzędu z choćby jedną serią, licząc od dziś (albo od wczoraj, gdy dziś jeszcze nic). */
  streak: number;
  /** Ile dni okresu miało choć jedną serię. */
  activeDays: number;
  met: boolean;
};

export function periodDays(startDate: string, endDate: string): number {
  return Math.max(1, daysBetween(startDate, endDate) + 1);
}

export function challengePhase(period: Pick<ChallengePeriod, 'startDate' | 'endDate'>, today: string): ChallengePhase {
  if (today < period.startDate) return 'UPCOMING';
  if (today > period.endDate) return 'FINISHED';
  return 'ACTIVE';
}

export function challengeProgress(
  period: ChallengePeriod,
  repsByDay: ReadonlyMap<string, number>,
  today: string,
): ChallengeProgress {
  const { startDate, endDate, targetReps } = period;
  const totalDays = periodDays(startDate, endDate);
  const phase = challengePhase(period, today);

  let done = 0;
  let activeDays = 0;
  for (const [day, reps] of repsByDay) {
    if (day < startDate || day > endDate || reps <= 0) continue;
    done += reps;
    activeDays += 1;
  }

  const doneToday = phase === 'ACTIVE' ? (repsByDay.get(today) ?? 0) : 0;
  const dayNumber =
    phase === 'UPCOMING' ? 0 : phase === 'FINISHED' ? totalDays : daysBetween(startDate, today) + 1;
  const daysLeft = phase === 'UPCOMING' ? totalDays : phase === 'FINISHED' ? 0 : totalDays - dayNumber + 1;

  const remaining = Math.max(0, targetReps - done);
  const remainingThisMorning = Math.max(0, targetReps - (done - doneToday));
  const todayNeed = phase === 'ACTIVE' ? Math.ceil(remainingThisMorning / daysLeft) : 0;

  return {
    phase,
    totalDays,
    startsIn: phase === 'UPCOMING' ? daysBetween(today, startDate) : 0,
    dayNumber,
    daysLeft,
    done,
    doneToday,
    remaining,
    todayNeed,
    todayLeft: Math.max(0, todayNeed - doneToday),
    expected: Math.round((targetReps * dayNumber) / totalDays),
    basePace: Math.ceil(targetReps / totalDays),
    streak: streakUntil(repsByDay, phase === 'FINISHED' ? endDate : today, startDate),
    activeDays,
    met: done >= targetReps,
  };
}

/** Dni z rzędu z serią, cofając się od `lastDay`. Pusty `lastDay` nie przerywa — dzień jeszcze trwa. */
function streakUntil(repsByDay: ReadonlyMap<string, number>, lastDay: string, startDate: string): number {
  let day = (repsByDay.get(lastDay) ?? 0) > 0 ? lastDay : addDays(lastDay, -1);
  let streak = 0;
  while (day >= startDate && (repsByDay.get(day) ?? 0) > 0) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

/** Wypełnienie paska, przycięte do 0–1. */
export function ratio(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(1, Math.max(0, value / target));
}

/** „1 powtórzenie”, „3 powtórzenia”, „12 powtórzeń”. */
export const formatReps = (count: number): string =>
  pluralWith(count, 'powtórzenie', 'powtórzenia', 'powtórzeń');

/**
 * Zdanie pod paskiem. Najpierw to, co trzeba zrobić dziś — po to się tu zagląda — a dopiero
 * potem, czy całość idzie zgodnie z planem.
 */
export function describeProgress(progress: ChallengeProgress): string {
  const { phase, met, remaining, todayLeft, todayNeed, done, expected, startsIn, basePace } = progress;
  if (met) return phase === 'FINISHED' ? 'Wyzwanie ukończone.' : 'Cel osiągnięty — dalej to już nadwyżka.';
  if (phase === 'UPCOMING') {
    const when = startsIn === 1 ? 'jutro' : `za ${pluralWith(startsIn, 'dzień', 'dni', 'dni')}`;
    return `Start ${when}, średnio ${formatReps(basePace)} dziennie.`;
  }
  if (phase === 'FINISHED') return `Zabrakło ${formatReps(remaining)}.`;
  if (todayLeft === 0) {
    const ahead = done - expected;
    return ahead > 0 ? `Na dziś zrobione, zapas ${formatReps(ahead)}.` : 'Na dziś zrobione.';
  }
  return todayLeft === todayNeed
    ? `Dziś do zrobienia ${formatReps(todayNeed)}.`
    : `Dziś jeszcze ${formatReps(todayLeft)} z ${formatReps(todayNeed)}.`;
}
