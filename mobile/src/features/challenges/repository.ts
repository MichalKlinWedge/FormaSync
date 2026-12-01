import { and, asc, desc, eq } from 'drizzle-orm';

import * as schema from '@/db/schema';
import type { SyncDb } from '@/db/types';
import { toDateKey } from '@/lib/date';

/**
 * Zapis i odczyt wyzwań. Serie leżą wiersz po wierszu — sumę, normę dnia i tempo liczy
 * `progress.ts`, więc tutaj nie ma nic, co mogłoby się z czasem rozjechać z logiem.
 */

export type Challenge = typeof schema.challenges.$inferSelect;

export type ChallengeInput = {
  title: string;
  startDate: string;
  endDate: string;
  targetReps: number;
};

export type ChallengeSet = { id: number; loggedAt: string; dayKey: string; reps: number };

export class ChallengeValidationError extends Error {}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function validated(input: ChallengeInput): ChallengeInput {
  const title = input.title.trim();
  if (title === '') throw new ChallengeValidationError('Podaj ćwiczenie, np. „Podciąganie na drążku”.');
  if (!DATE_KEY.test(input.startDate) || !DATE_KEY.test(input.endDate)) {
    throw new ChallengeValidationError('Wybierz okres wyzwania.');
  }
  if (input.endDate < input.startDate) {
    throw new ChallengeValidationError('Koniec wyzwania nie może wypadać przed początkiem.');
  }
  const targetReps = Math.round(input.targetReps);
  if (!Number.isFinite(targetReps) || targetReps <= 0) {
    throw new ChallengeValidationError('Podaj sumę powtórzeń do zrobienia.');
  }
  return { title, startDate: input.startDate, endDate: input.endDate, targetReps };
}

export function createChallenge(db: SyncDb, input: ChallengeInput): number {
  return db
    .insert(schema.challenges)
    .values(validated(input))
    .returning({ id: schema.challenges.id })
    .get().id;
}

/**
 * Zmienia założenia. Serie zostają, także te spoza nowego okresu — przestają się liczyć, ale
 * wrócą, gdy okres się z powrotem rozszerzy.
 */
export function updateChallenge(db: SyncDb, id: number, input: ChallengeInput): void {
  db.update(schema.challenges).set(validated(input)).where(eq(schema.challenges.id, id)).run();
}

export function deleteChallenge(db: SyncDb, id: number): void {
  db.delete(schema.challenges).where(eq(schema.challenges.id, id)).run();
}

export function getChallenge(db: SyncDb, id: number): Challenge | undefined {
  return db.select().from(schema.challenges).where(eq(schema.challenges.id, id)).get();
}

/** Wszystkie wyzwania, od kończącego się najpóźniej. Podział na trwające i minione robi ekran. */
export function listChallenges(db: SyncDb): Challenge[] {
  return db
    .select()
    .from(schema.challenges)
    .orderBy(desc(schema.challenges.endDate), desc(schema.challenges.id))
    .all();
}

/**
 * Dopisuje serię. Dzień podaje wywołujący — zwykle dziś, ale serię zapomnianą wczoraj też da się
 * wpisać tam, gdzie była. Dzień musi należeć do okresu, bo poza nim seria i tak by się nie liczyła.
 */
export function logChallengeSet(
  db: SyncDb,
  challengeId: number,
  reps: number,
  dayKey: string = toDateKey(new Date()),
  now: Date = new Date(),
): number {
  const count = Math.round(reps);
  if (!Number.isFinite(count) || count <= 0) {
    throw new ChallengeValidationError('Seria musi mieć co najmniej jedno powtórzenie.');
  }
  const challenge = getChallenge(db, challengeId);
  if (challenge === undefined) throw new ChallengeValidationError('Nie ma takiego wyzwania.');
  if (dayKey < challenge.startDate || dayKey > challenge.endDate) {
    throw new ChallengeValidationError('Ten dzień nie należy do okresu wyzwania.');
  }
  return db
    .insert(schema.challengeLogs)
    .values({ challengeId, loggedAt: now.toISOString(), dayKey, reps: count })
    .returning({ id: schema.challengeLogs.id })
    .get().id;
}

export function removeChallengeSet(db: SyncDb, id: number): void {
  db.delete(schema.challengeLogs).where(eq(schema.challengeLogs.id, id)).run();
}

/** Cofa ostatnio zapisaną serię dnia. Jedno błędne dotknięcie przy szybkim przycisku to pewnik. */
export function undoLastChallengeSet(db: SyncDb, challengeId: number, dayKey: string): boolean {
  const last = db
    .select({ id: schema.challengeLogs.id })
    .from(schema.challengeLogs)
    .where(and(eq(schema.challengeLogs.challengeId, challengeId), eq(schema.challengeLogs.dayKey, dayKey)))
    .orderBy(desc(schema.challengeLogs.loggedAt), desc(schema.challengeLogs.id))
    .get();
  if (last === undefined) return false;
  removeChallengeSet(db, last.id);
  return true;
}

/** Serie dnia od najwcześniejszej. */
export function challengeSetsOn(db: SyncDb, challengeId: number, dayKey: string): ChallengeSet[] {
  return db
    .select({
      id: schema.challengeLogs.id,
      loggedAt: schema.challengeLogs.loggedAt,
      dayKey: schema.challengeLogs.dayKey,
      reps: schema.challengeLogs.reps,
    })
    .from(schema.challengeLogs)
    .where(and(eq(schema.challengeLogs.challengeId, challengeId), eq(schema.challengeLogs.dayKey, dayKey)))
    .orderBy(asc(schema.challengeLogs.loggedAt), asc(schema.challengeLogs.id))
    .all();
}

/** Suma powtórzeń w podziale na dni — wejście dla `challengeProgress`. */
export function repsByDay(db: SyncDb, challengeId: number): Map<string, number> {
  const rows = db
    .select({ dayKey: schema.challengeLogs.dayKey, reps: schema.challengeLogs.reps })
    .from(schema.challengeLogs)
    .where(eq(schema.challengeLogs.challengeId, challengeId))
    .all();
  const byDay = new Map<string, number>();
  for (const row of rows) byDay.set(row.dayKey, (byDay.get(row.dayKey) ?? 0) + row.reps);
  return byDay;
}

/**
 * Rozmiary ostatnich serii, bez powtórzeń, od najświeższej — na szybkie przyciski. Kto robi
 * podciąganie seriami po 8, ma „8” pod palcem, a nie wpisuje go za każdym razem.
 */
export function recentSetSizes(db: SyncDb, challengeId: number, limit = 4): number[] {
  const rows = db
    .select({ reps: schema.challengeLogs.reps })
    .from(schema.challengeLogs)
    .where(eq(schema.challengeLogs.challengeId, challengeId))
    .orderBy(desc(schema.challengeLogs.loggedAt), desc(schema.challengeLogs.id))
    .limit(50)
    .all();
  const sizes: number[] = [];
  for (const { reps } of rows) {
    if (!sizes.includes(reps)) sizes.push(reps);
    if (sizes.length === limit) break;
  }
  return sizes;
}
