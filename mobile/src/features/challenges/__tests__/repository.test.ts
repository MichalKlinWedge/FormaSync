/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';

import { createTestDb } from '@/db/test-utils';

import {
  ChallengeValidationError,
  challengeSetsOn,
  createChallenge,
  deleteChallenge,
  listChallenges,
  logChallengeSet,
  recentSetSizes,
  repsByDay,
  undoLastChallengeSet,
  updateChallenge,
} from '../repository';

const INPUT = { title: 'Podciąganie na drążku', startDate: '2026-12-01', endDate: '2026-12-30', targetReps: 1000 };
const at = (day: number, hours: number) => new Date(2026, 11, day, hours);

describe('wyzwania', () => {
  it('zapisuje i sumuje serie dzień po dniu', () => {
    const db = createTestDb();
    const id = createChallenge(db, INPUT);
    logChallengeSet(db, id, 8, '2026-12-01', at(1, 7));
    logChallengeSet(db, id, 6, '2026-12-01', at(1, 19));
    logChallengeSet(db, id, 10, '2026-12-02', at(2, 12));

    expect(repsByDay(db, id)).toEqual(new Map([['2026-12-01', 14], ['2026-12-02', 10]]));
    expect(challengeSetsOn(db, id, '2026-12-01').map((set) => set.reps)).toEqual([8, 6]);
  });

  it('cofa ostatnią serię dnia', () => {
    const db = createTestDb();
    const id = createChallenge(db, INPUT);
    logChallengeSet(db, id, 8, '2026-12-01', at(1, 7));
    logChallengeSet(db, id, 5, '2026-12-01', at(1, 9));

    expect(undoLastChallengeSet(db, id, '2026-12-01')).toBe(true);
    expect(challengeSetsOn(db, id, '2026-12-01').map((set) => set.reps)).toEqual([8]);
    expect(undoLastChallengeSet(db, id, '2026-12-02')).toBe(false);
  });

  it('podaje ostatnie rozmiary serii bez powtórzeń', () => {
    const db = createTestDb();
    const id = createChallenge(db, INPUT);
    [8, 8, 6, 10, 8].forEach((reps, i) => logChallengeSet(db, id, reps, '2026-12-01', at(1, 8 + i)));
    expect(recentSetSizes(db, id)).toEqual([8, 10, 6]);
  });

  it('odrzuca serię spoza okresu i pustą serię', () => {
    const db = createTestDb();
    const id = createChallenge(db, INPUT);
    expect(() => logChallengeSet(db, id, 5, '2026-11-30')).toThrow(ChallengeValidationError);
    expect(() => logChallengeSet(db, id, 0, '2026-12-01')).toThrow(ChallengeValidationError);
  });

  it('pilnuje założeń', () => {
    const db = createTestDb();
    expect(() => createChallenge(db, { ...INPUT, title: '  ' })).toThrow(ChallengeValidationError);
    expect(() => createChallenge(db, { ...INPUT, targetReps: 0 })).toThrow(ChallengeValidationError);
    expect(() => createChallenge(db, { ...INPUT, endDate: '2026-11-01' })).toThrow(ChallengeValidationError);
  });

  it('zmiana założeń zostawia serie, usunięcie zabiera je ze sobą', () => {
    const db = createTestDb();
    const id = createChallenge(db, INPUT);
    logChallengeSet(db, id, 8, '2026-12-01');
    updateChallenge(db, id, { ...INPUT, targetReps: 1500, title: ' Pompki ' });
    expect(listChallenges(db)[0]).toMatchObject({ title: 'Pompki', targetReps: 1500 });
    expect(repsByDay(db, id).get('2026-12-01')).toBe(8);

    deleteChallenge(db, id);
    expect(listChallenges(db)).toEqual([]);
    expect(repsByDay(db, id).size).toBe(0);
  });
});
