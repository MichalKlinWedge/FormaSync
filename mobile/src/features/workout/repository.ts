import { and, asc, desc, eq, isNotNull, isNull, max } from 'drizzle-orm';

import * as schema from '@/db/schema';
import type { SyncDb } from '@/db/types';
import {
  DEFAULT_DURATION_SECONDS,
  DEFAULT_REPS,
  DEFAULT_REST_SECONDS,
  DEFAULT_SETS,
} from '@/features/plans/draft';
import { type AutoProgression, runAutoProgression } from '@/features/progress/auto';
import { suggestedTarget } from '@/features/progress/repository';
import { median } from '@/lib/stats';

import { type ActiveSession, elapsedSeconds } from './logic';

export const nowIso = () => new Date().toISOString();

export class ActiveSessionExistsError extends Error {
  constructor(readonly sessionId: number) {
    super('Trwa już inna sesja treningowa.');
  }
}

export type StartSessionOptions =
  | { kind: 'plan'; planId: number }
  | { kind: 'scheduled'; scheduledId: number }
  | { kind: 'empty'; sport?: schema.Sport };

/** Id trwającej sesji albo null. Aplikacja dopuszcza tylko jedną sesję naraz. */
export function findActiveSessionId(db: SyncDb): number | null {
  const row = db
    .select({ id: schema.workoutSessions.id })
    .from(schema.workoutSessions)
    .where(eq(schema.workoutSessions.status, 'IN_PROGRESS'))
    .orderBy(asc(schema.workoutSessions.id))
    .get();
  return row?.id ?? null;
}

/** Sport trwającej sesji — decyduje, który ekran treningu pokazać. */
export function activeSessionSport(db: SyncDb, sessionId: number): schema.Sport | null {
  return (
    db
      .select({ sport: schema.workoutSessions.sport })
      .from(schema.workoutSessions)
      .where(eq(schema.workoutSessions.id, sessionId))
      .get()?.sport ?? null
  );
}

/**
 * Rozpoczyna sesję i utrwala w niej migawkę planu (session_exercises) wraz z zaplanowanymi
 * seriami (logged_sets z completed_at = null). Wartości docelowe trafiają do serii jako
 * podpowiedź — użytkownik zatwierdza je jednym dotknięciem lub poprawia.
 */
export function startSession(db: SyncDb, options: StartSessionOptions, now = nowIso()): number {
  const active = findActiveSessionId(db);
  if (active !== null) throw new ActiveSessionExistsError(active);

  const scheduled =
    options.kind === 'scheduled'
      ? db
          .select()
          .from(schema.scheduledWorkouts)
          .where(eq(schema.scheduledWorkouts.id, options.scheduledId))
          .get()
      : null;
  if (options.kind === 'scheduled' && !scheduled) throw new Error('Zaplanowany trening nie istnieje');

  const planId = options.kind === 'plan' ? options.planId : (scheduled?.planId ?? null);
  const plan =
    planId === null
      ? null
      : (db.select().from(schema.workoutPlans).where(eq(schema.workoutPlans.id, planId)).get() ?? null);
  // Trening bez planu zapisujemy w sporcie, który jest właśnie wybrany w aplikacji.
  const sport = plan?.sport ?? (options.kind === 'empty' ? (options.sport ?? 'STRENGTH') : 'STRENGTH');

  return db.transaction((tx) => {
    const sessionId = tx
      .insert(schema.workoutSessions)
      .values({
        planId,
        title: plan?.title ?? null,
        sport,
        scheduledId: scheduled?.id ?? null,
        status: 'IN_PROGRESS',
        startTime: now,
      })
      .returning({ id: schema.workoutSessions.id })
      .get().id;

    if (planId !== null && isEnduranceSport(sport)) {
      insertSessionSegments(tx, sessionId, planId);
    } else if (planId !== null) {
      const planItems = tx
        .select({ item: schema.planExercises, unilateral: schema.exercises.unilateral })
        .from(schema.planExercises)
        .innerJoin(schema.exercises, eq(schema.planExercises.exerciseId, schema.exercises.id))
        .where(eq(schema.planExercises.planId, planId))
        .orderBy(asc(schema.planExercises.orderIndex))
        .all();
      for (const { item, unilateral } of planItems) {
        const sessionExerciseId = tx
          .insert(schema.sessionExercises)
          .values({
            sessionId,
            exerciseId: item.exerciseId,
            orderIndex: item.orderIndex,
            targetSets: item.targetSets,
            targetReps: item.targetReps,
            targetWeight: item.targetWeight,
            targetDurationSeconds: item.targetDurationSeconds,
            restDurationSeconds: item.restDurationSeconds,
            notes: item.notes,
          })
          .returning({ id: schema.sessionExercises.id })
          .get().id;
        insertPlannedSets(tx, sessionId, sessionExerciseId, item.exerciseId, item.targetSets, {
          reps: item.targetReps,
          weight: item.targetWeight,
          duration: item.targetDurationSeconds,
          unilateral,
        });
      }
    }
    return sessionId;
  });
}

const isEnduranceSport = (sport: schema.Sport) => sport !== 'STRENGTH';

/**
 * Migawka odcinków planu wytrzymałościowego wraz z zaplanowanym wykonaniem. Grupa powtórzeń
 * rozwija się na tyle wierszy, ile iteracji — inaczej nie dałoby się pokazać, które okrążenie
 * było wolniejsze. Kolejność wierszy to kolejność biegu, nie kolejność zapisu w planie.
 */
function insertSessionSegments(tx: SyncDb, sessionId: number, planId: number): void {
  const planRows = tx
    .select()
    .from(schema.planSegments)
    .where(eq(schema.planSegments.planId, planId))
    .orderBy(asc(schema.planSegments.orderIndex))
    .all();

  const idByPlanId = new Map<number, number>();
  for (const row of planRows) {
    const inserted = tx
      .insert(schema.sessionSegments)
      .values({
        sessionId,
        parentId: row.parentId === null ? null : (idByPlanId.get(row.parentId) ?? null),
        orderIndex: row.orderIndex,
        kind: row.kind,
        repeatCount: row.repeatCount,
        durationType: row.durationType,
        distanceMeters: row.distanceMeters,
        durationSeconds: row.durationSeconds,
        targetType: row.targetType,
        targetLow: row.targetLow,
        targetHigh: row.targetHigh,
        stroke: row.stroke,
        equipment: row.equipment,
        drill: row.drill,
        notes: row.notes,
      })
      .returning({ id: schema.sessionSegments.id })
      .get();
    idByPlanId.set(row.id, inserted.id);
  }

  let orderIndex = 0;
  const planned = (planSegmentId: number, iteration: number) => {
    const sessionSegmentId = idByPlanId.get(planSegmentId);
    if (sessionSegmentId === undefined) return;
    tx.insert(schema.loggedSegments)
      .values({ sessionId, sessionSegmentId, orderIndex: orderIndex++, iteration })
      .run();
  };

  for (const row of planRows.filter((r) => r.parentId === null)) {
    if (row.kind !== 'REPEAT') {
      planned(row.id, 1);
      continue;
    }
    const inside = planRows.filter((r) => r.parentId === row.id);
    for (let iteration = 1; iteration <= (row.repeatCount ?? 1); iteration += 1) {
      for (const child of inside) planned(child.id, iteration);
    }
  }
}

type SetDefaults = {
  reps: number | null;
  weight: number | null;
  duration: number | null;
  /** Ćwiczenie jednostronne: każda seria dostaje dwa wiersze — prawą i lewą stronę. */
  unilateral?: boolean;
};

function insertPlannedSets(
  tx: SyncDb,
  sessionId: number,
  sessionExerciseId: number,
  exerciseId: number,
  count: number,
  defaults: SetDefaults,
  firstSetNumber = 1,
) {
  if (count <= 0) return;
  const row = (setNumber: number, side: schema.Side | null) => ({
    sessionId,
    sessionExerciseId,
    exerciseId,
    setNumber,
    side,
    repsCompleted: defaults.reps,
    weightKg: defaults.weight,
    durationSeconds: defaults.duration,
    completedAt: null,
  });
  // Prawa strona idzie pierwsza — w takiej kolejności wiersze czyta ekran treningu.
  const sides: (schema.Side | null)[] = defaults.unilateral ? ['RIGHT', 'LEFT'] : [null];
  tx.insert(schema.loggedSets)
    .values(
      Array.from({ length: count }, (_, i) => firstSetNumber + i).flatMap((setNumber) =>
        sides.map((side) => row(setNumber, side)),
      ),
    )
    .run();
}

/** Wczytuje sesję z ćwiczeniami i seriami w kolejności planu. */
export function loadSession(db: SyncDb, sessionId: number): ActiveSession | null {
  const session = db
    .select({ session: schema.workoutSessions, planTitle: schema.workoutPlans.title })
    .from(schema.workoutSessions)
    .leftJoin(schema.workoutPlans, eq(schema.workoutSessions.planId, schema.workoutPlans.id))
    .where(eq(schema.workoutSessions.id, sessionId))
    .get();
  if (!session) return null;

  const exerciseRows = db
    .select({ se: schema.sessionExercises, exercise: schema.exercises })
    .from(schema.sessionExercises)
    .innerJoin(schema.exercises, eq(schema.sessionExercises.exerciseId, schema.exercises.id))
    .where(eq(schema.sessionExercises.sessionId, sessionId))
    .orderBy(asc(schema.sessionExercises.orderIndex), asc(schema.sessionExercises.id))
    .all();

  const setRows = db
    .select()
    .from(schema.loggedSets)
    .where(eq(schema.loggedSets.sessionId, sessionId))
    .orderBy(asc(schema.loggedSets.setNumber), asc(schema.loggedSets.id))
    .all();

  return {
    id: session.session.id,
    startTime: session.session.startTime,
    title: session.session.title ?? session.planTitle ?? 'Trening',
    planId: session.session.planId,
    scheduledId: session.session.scheduledId,
    exercises: exerciseRows.map(({ se, exercise }) => ({
      id: se.id,
      exerciseId: exercise.id,
      name: exercise.name,
      trackingType: exercise.trackingType,
      unilateral: exercise.unilateral,
      targetSets: se.targetSets,
      targetReps: se.targetReps,
      targetWeight: se.targetWeight,
      targetDurationSeconds: se.targetDurationSeconds,
      restDurationSeconds: se.restDurationSeconds,
      sets: setRows
        .filter((s) => s.sessionExerciseId === se.id)
        .map((s) => ({
          id: s.id,
          setNumber: s.setNumber,
          side: s.side,
          repsCompleted: s.repsCompleted,
          weightKg: s.weightKg,
          durationSeconds: s.durationSeconds,
          rpe: s.rpe,
          completedAt: s.completedAt,
        })),
    })),
  };
}

export type SetValues = {
  repsCompleted?: number | null;
  weightKg?: number | null;
  durationSeconds?: number | null;
  rpe?: number | null;
};

/** Każda zmiana trafia od razu do bazy — sesja przeżywa zamknięcie aplikacji. */
export function updateSet(db: SyncDb, setId: number, values: SetValues): void {
  db.update(schema.loggedSets).set(values).where(eq(schema.loggedSets.id, setId)).run();
}

/**
 * Zamyka serię i przepisuje jej powtórzenia i ciężar na następną niewykonaną serię tego samego
 * ćwiczenia (przy jednostronnym — tej samej strony). Po pierwszej uzupełnia się druga, po drugiej
 * trzecia; to, co faktycznie się podniosło, jest lepszą podpowiedzią niż cel z planu.
 */
export function completeSet(db: SyncDb, setId: number, values: SetValues = {}, now = nowIso()): void {
  db.transaction((tx) => {
    tx.update(schema.loggedSets)
      .set({ ...values, completedAt: now })
      .where(eq(schema.loggedSets.id, setId))
      .run();

    const done = tx.select().from(schema.loggedSets).where(eq(schema.loggedSets.id, setId)).get();
    if (!done) return;
    const next = tx
      .select()
      .from(schema.loggedSets)
      .where(
        and(
          eq(schema.loggedSets.sessionExerciseId, done.sessionExerciseId),
          isNull(schema.loggedSets.completedAt),
          done.side === null ? isNull(schema.loggedSets.side) : eq(schema.loggedSets.side, done.side),
        ),
      )
      .orderBy(asc(schema.loggedSets.setNumber), asc(schema.loggedSets.id))
      .all()
      .find((s) => s.setNumber > done.setNumber);
    if (!next) return;
    tx.update(schema.loggedSets)
      .set({ repsCompleted: done.repsCompleted, weightKg: done.weightKg })
      .where(eq(schema.loggedSets.id, next.id))
      .run();
  });
}

/** Cofa oznaczenie serii jako wykonanej (pomyłka podczas treningu). */
export function reopenSet(db: SyncDb, setId: number): void {
  db.update(schema.loggedSets).set({ completedAt: null }).where(eq(schema.loggedSets.id, setId)).run();
}

/** Dodaje kolejną serię ponad plan, kopiując wartości z ostatniej serii ćwiczenia. */
export function addSet(db: SyncDb, sessionExerciseId: number): number {
  return db.transaction((tx) => {
    const exercise = tx
      .select()
      .from(schema.sessionExercises)
      .where(eq(schema.sessionExercises.id, sessionExerciseId))
      .get();
    if (!exercise) throw new Error('Ćwiczenie nie należy do sesji');

    const last = tx
      .select()
      .from(schema.loggedSets)
      .where(eq(schema.loggedSets.sessionExerciseId, sessionExerciseId))
      .orderBy(asc(schema.loggedSets.setNumber))
      .all()
      .at(-1);
    const unilateral =
      tx
        .select({ unilateral: schema.exercises.unilateral })
        .from(schema.exercises)
        .where(eq(schema.exercises.id, exercise.exerciseId))
        .get()?.unilateral ?? false;

    // Dołożona seria ćwiczenia jednostronnego to też dwa wiersze; zwracamy id pierwszego.
    const sides: (schema.Side | null)[] = unilateral ? ['RIGHT', 'LEFT'] : [null];
    const ids = sides.map(
      (side) =>
        tx
          .insert(schema.loggedSets)
          .values({
            sessionId: exercise.sessionId,
            sessionExerciseId,
            exerciseId: exercise.exerciseId,
            setNumber: (last?.setNumber ?? 0) + 1,
            side,
            repsCompleted: last?.repsCompleted ?? exercise.targetReps,
            weightKg: last?.weightKg ?? exercise.targetWeight,
            durationSeconds: last?.durationSeconds ?? exercise.targetDurationSeconds,
            completedAt: null,
          })
          .returning({ id: schema.loggedSets.id })
          .get().id,
    );
    return ids[0];
  });
}

export function removeSet(db: SyncDb, setId: number): void {
  db.delete(schema.loggedSets).where(eq(schema.loggedSets.id, setId)).run();
}

/**
 * Dodaje ćwiczenie do trwającej sesji (trening „pusty” lub zmiana w trakcie).
 *
 * Cel bierzemy z ostatniego ukończonego treningu tego ćwiczenia — tą samą regułą, co kreator
 * planu. Kto w środku treningu dorzuca wyciskanie, nie chce zacząć od trzech serii po dziesięć
 * bez ciężaru, tylko od tego, co ostatnio dźwignął. Trwający trening się nie liczy: dopóki się
 * nie skończył, nie wiadomo, co z niego wyjdzie.
 */
export function addSessionExercise(db: SyncDb, sessionId: number, exerciseId: number): number {
  return db.transaction((tx) => {
    const exercise = tx.select().from(schema.exercises).where(eq(schema.exercises.id, exerciseId)).get();
    if (!exercise) throw new Error('Ćwiczenie nie istnieje');

    const lastOrder =
      tx
        .select({ value: max(schema.sessionExercises.orderIndex) })
        .from(schema.sessionExercises)
        .where(eq(schema.sessionExercises.sessionId, sessionId))
        .get()?.value ?? -1;

    const timed = exercise.trackingType === 'TIME';
    const target = suggestedTarget(tx, exerciseId, exercise.trackingType);
    const sets = target?.targetSets ?? DEFAULT_SETS;
    const values = {
      reps: timed ? null : (target?.targetReps ?? DEFAULT_REPS),
      weight: timed ? null : (target?.targetWeight ?? null),
      duration: timed ? (target?.targetDurationSeconds ?? DEFAULT_DURATION_SECONDS) : null,
    };

    const sessionExerciseId = tx
      .insert(schema.sessionExercises)
      .values({
        sessionId,
        exerciseId,
        orderIndex: lastOrder + 1,
        targetSets: sets,
        targetReps: values.reps,
        targetWeight: values.weight,
        targetDurationSeconds: values.duration,
        restDurationSeconds: DEFAULT_REST_SECONDS,
      })
      .returning({ id: schema.sessionExercises.id })
      .get().id;

    insertPlannedSets(tx, sessionId, sessionExerciseId, exerciseId, sets, {
      ...values,
      unilateral: exercise.unilateral,
    });
    return sessionExerciseId;
  });
}

/**
 * Podmienia ćwiczenie w zapisanym treningu, zostawiając serie takimi, jakie były. `logged_sets`
 * trzyma własną kopię identyfikatora ćwiczenia (dla analityki), więc przepisujemy oba miejsca —
 * inaczej tonaż i rekordy dalej liczyłyby się staremu ćwiczeniu.
 */
export function swapSessionExercise(db: SyncDb, sessionExerciseId: number, exerciseId: number): void {
  db.transaction((tx) => {
    const exercise = tx.select().from(schema.exercises).where(eq(schema.exercises.id, exerciseId)).get();
    if (!exercise) throw new Error('Ćwiczenie nie istnieje');

    tx.update(schema.sessionExercises)
      .set({ exerciseId })
      .where(eq(schema.sessionExercises.id, sessionExerciseId))
      .run();
    tx.update(schema.loggedSets)
      .set({ exerciseId })
      .where(eq(schema.loggedSets.sessionExerciseId, sessionExerciseId))
      .run();
  });
}

/**
 * Zdejmuje ćwiczenie z trwającego treningu razem z jego seriami.
 *
 * Serie kasujemy sami, mimo że w `schema.ts` stoi przy nich kaskada: do bazy nigdy nie trafiła.
 * Kolumnę `session_exercise_id` dołożyła migracja 0001 zwykłym `ALTER TABLE ... REFERENCES`,
 * bez `ON DELETE CASCADE`, a SQLite nie pozwala dopisać tego do istniejącej tabeli inaczej niż
 * przebudową — za którą nie warto płacić historią treningów. Bez tego kasowania baza odmawiała
 * usunięcia ćwiczenia, które miało choć jedną zapisaną serię.
 */
export function removeSessionExercise(db: SyncDb, sessionExerciseId: number): void {
  db.transaction((tx) => {
    tx.delete(schema.loggedSets)
      .where(eq(schema.loggedSets.sessionExerciseId, sessionExerciseId))
      .run();
    tx.delete(schema.sessionExercises).where(eq(schema.sessionExercises.id, sessionExerciseId)).run();
  });
}

export type FinishValues = { userNotes?: string | null; rpeRating?: number | null };

/**
 * Kończy sesję: usuwa niewykonane serie (plan pozostaje w session_exercises, więc nadal wiadomo,
 * ile serii zaplanowano) i oznacza powiązany termin w kalendarzu jako zrealizowany.
 *
 * Zwraca to, co progresja zmieniła w planie — null, gdy tryb automatyczny jest wyłączony albo
 * nie było czego zmieniać. Ekran kończący trening ma z czego powiedzieć, co się stało.
 */
export function finishSession(
  db: SyncDb,
  sessionId: number,
  values: FinishValues = {},
  now = nowIso(),
): AutoProgression | null {
  db.transaction((tx) => {
    const session = tx
      .select()
      .from(schema.workoutSessions)
      .where(eq(schema.workoutSessions.id, sessionId))
      .get();
    if (!session) throw new Error('Sesja nie istnieje');

    tx.delete(schema.loggedSets)
      .where(and(eq(schema.loggedSets.sessionId, sessionId), isNull(schema.loggedSets.completedAt)))
      .run();
    tx.delete(schema.loggedSegments)
      .where(and(eq(schema.loggedSegments.sessionId, sessionId), isNull(schema.loggedSegments.completedAt)))
      .run();

    tx.update(schema.workoutSessions)
      .set({
        ...values,
        status: 'COMPLETED',
        endTime: now,
        totalDurationSeconds: elapsedSeconds(session.startTime, Date.parse(now)),
      })
      .where(eq(schema.workoutSessions.id, sessionId))
      .run();

    if (session.scheduledId !== null) {
      tx.update(schema.scheduledWorkouts)
        .set({ isCompleted: true })
        .where(eq(schema.scheduledWorkouts.id, session.scheduledId))
        .run();
    }
  });

  // Dopiero po transakcji: progresja czyta ukończoną sesję, a w jej trakcie sesja jeszcze
  // ukończona nie jest. Przy wyłączonym trybie to jeden odczyt ustawienia i tyle.
  return runAutoProgression(db, sessionId);
}

/**
 * Porzuca sesję. Sesję bez ani jednej wykonanej serii usuwamy w całości, żeby historia
 * nie zapełniała się pustymi wpisami.
 */
export function abandonSession(db: SyncDb, sessionId: number, now = nowIso()): void {
  db.transaction((tx) => {
    const session = tx
      .select()
      .from(schema.workoutSessions)
      .where(eq(schema.workoutSessions.id, sessionId))
      .get();
    if (!session) return;

    const anyCompleted = tx
      .select({ id: schema.loggedSets.id })
      .from(schema.loggedSets)
      .where(and(eq(schema.loggedSets.sessionId, sessionId), isNotNull(schema.loggedSets.completedAt)))
      .get();
    const anySegment = tx
      .select({ id: schema.loggedSegments.id })
      .from(schema.loggedSegments)
      .where(
        and(eq(schema.loggedSegments.sessionId, sessionId), isNotNull(schema.loggedSegments.completedAt)),
      )
      .get();
    if (!anyCompleted && !anySegment) {
      tx.delete(schema.workoutSessions).where(eq(schema.workoutSessions.id, sessionId)).run();
      return;
    }

    tx.delete(schema.loggedSets)
      .where(and(eq(schema.loggedSets.sessionId, sessionId), isNull(schema.loggedSets.completedAt)))
      .run();
    tx.delete(schema.loggedSegments)
      .where(and(eq(schema.loggedSegments.sessionId, sessionId), isNull(schema.loggedSegments.completedAt)))
      .run();
    tx.update(schema.workoutSessions)
      .set({
        status: 'ABANDONED',
        endTime: now,
        totalDurationSeconds: elapsedSeconds(session.startTime, Date.parse(now)),
      })
      .where(eq(schema.workoutSessions.id, sessionId))
      .run();
  });
}

/**
 * Ile zwykle trwa taki trening: mediana z ostatnich zakończonych. Null, gdy nie ma z czego liczyć.
 *
 * Stąd biorą czas treningi, których jeszcze nie było — kalorie i woda na dziś muszą skądś wiedzieć,
 * ile potrwa wieczorne wyjście, a jedyne wiarygodne źródło to poprzednie takie same.
 */
export function typicalSessionSeconds(db: SyncDb, sport: schema.Sport, sample = 20): number | null {
  const rows = db
    .select({ seconds: schema.workoutSessions.totalDurationSeconds })
    .from(schema.workoutSessions)
    .where(
      and(
        eq(schema.workoutSessions.sport, sport),
        eq(schema.workoutSessions.status, 'COMPLETED'),
        isNotNull(schema.workoutSessions.totalDurationSeconds),
      ),
    )
    .orderBy(desc(schema.workoutSessions.startTime))
    .limit(sample)
    .all();

  return median(rows.map((row) => row.seconds ?? 0).filter((seconds) => seconds > 0));
}
