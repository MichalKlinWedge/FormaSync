import { describe, expect, it } from '@jest/globals';

import { challengeProgress, describeProgress, formatReps, periodDays } from '../progress';

/** 1000 podciągnięć w 10 dni: 1–10 grudnia. */
const PERIOD = { startDate: '2026-12-01', endDate: '2026-12-10', targetReps: 1000 };
/** Liczba i słowo łączy twarda spacja — w asercjach piszemy zwykłą. */
const text = (value: string) => value.replace(/ /g, ' ');
const days = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('okres', () => {
  it('liczy dni z obu końców włącznie', () => {
    expect(periodDays('2026-12-01', '2026-12-10')).toBe(10);
    expect(periodDays('2026-12-01', '2026-12-01')).toBe(1);
    // Przez zmianę czasu w październiku.
    expect(periodDays('2026-10-20', '2026-11-02')).toBe(14);
  });
});

describe('postęp', () => {
  it('pierwszego dnia norma to równe tempo', () => {
    const p = challengeProgress(PERIOD, days({}), '2026-12-01');
    expect(p).toMatchObject({ phase: 'ACTIVE', dayNumber: 1, daysLeft: 10, todayNeed: 100, todayLeft: 100, done: 0 });
    expect(text(describeProgress(p))).toBe('Dziś do zrobienia 100 powtórzeń.');
  });

  it('dzisiejsze serie zmniejszają brak, ale nie normę dnia', () => {
    const p = challengeProgress(PERIOD, days({ '2026-12-01': 30 }), '2026-12-01');
    expect(p).toMatchObject({ todayNeed: 100, todayLeft: 70, doneToday: 30, done: 30 });
    expect(text(describeProgress(p))).toBe('Dziś jeszcze 70 powtórzeń z 100 powtórzeń.');
  });

  it('zaległość z wczoraj rozkłada się na dni do końca', () => {
    // Dzień 1: 40 zamiast 100. Zostaje 960 na 9 dni → 107 dziennie.
    const p = challengeProgress(PERIOD, days({ '2026-12-01': 40 }), '2026-12-02');
    expect(p).toMatchObject({ dayNumber: 2, daysLeft: 9, todayNeed: 107, doneToday: 0 });
  });

  it('zapas obniża normę i jest nazwany po jej wyrobieniu', () => {
    const p = challengeProgress(PERIOD, days({ '2026-12-01': 150, '2026-12-02': 60 }), '2026-12-02');
    // Rano zostało 850 na 9 dni → 95; zrobione 60, więc jeszcze 35.
    expect(p).toMatchObject({ todayNeed: 95, todayLeft: 35 });
    const after = challengeProgress(PERIOD, days({ '2026-12-01': 150, '2026-12-02': 100 }), '2026-12-02');
    expect(after.todayLeft).toBe(0);
    expect(text(describeProgress(after))).toBe('Na dziś zrobione, zapas 50 powtórzeń.');
  });

  it('serie spoza okresu się nie liczą', () => {
    const p = challengeProgress(PERIOD, days({ '2026-11-30': 500, '2026-12-11': 500, '2026-12-03': 10 }), '2026-12-03');
    expect(p.done).toBe(10);
    expect(p.activeDays).toBe(1);
  });

  it('przed startem podaje, kiedy i w jakim tempie', () => {
    const p = challengeProgress(PERIOD, days({}), '2026-11-28');
    expect(p).toMatchObject({ phase: 'UPCOMING', startsIn: 3, dayNumber: 0, todayNeed: 0, basePace: 100 });
    expect(text(describeProgress(p))).toBe('Start za 3 dni, średnio 100 powtórzeń dziennie.');
    expect(text(describeProgress(challengeProgress(PERIOD, days({}), '2026-11-30')))).toMatch(/^Start jutro/);
  });

  it('po końcu mówi, ile zabrakło albo że się udało', () => {
    const short = challengeProgress(PERIOD, days({ '2026-12-05': 900 }), '2026-12-20');
    expect(short).toMatchObject({ phase: 'FINISHED', daysLeft: 0, remaining: 100, met: false });
    expect(text(describeProgress(short))).toBe('Zabrakło 100 powtórzeń.');
    const met = challengeProgress(PERIOD, days({ '2026-12-05': 1000 }), '2026-12-20');
    expect(text(describeProgress(met))).toBe('Wyzwanie ukończone.');
  });

  it('po osiągnięciu sumy nic już nie każe robić', () => {
    const p = challengeProgress(PERIOD, days({ '2026-12-01': 1000 }), '2026-12-02');
    expect(p).toMatchObject({ met: true, todayNeed: 0, todayLeft: 0, remaining: 0 });
  });

  it('seria dni nie urywa się na dniu, który jeszcze trwa', () => {
    const log = days({ '2026-12-01': 5, '2026-12-02': 5, '2026-12-03': 5 });
    expect(challengeProgress(PERIOD, log, '2026-12-04').streak).toBe(3);
    expect(challengeProgress(PERIOD, log, '2026-12-03').streak).toBe(3);
    expect(challengeProgress(PERIOD, log, '2026-12-05').streak).toBe(0);
  });
});

describe('odmiana', () => {
  it('odmienia powtórzenia', () => {
    expect(text(formatReps(1))).toBe('1 powtórzenie');
    expect(text(formatReps(3))).toBe('3 powtórzenia');
    expect(text(formatReps(12))).toBe('12 powtórzeń');
    expect(text(formatReps(22))).toBe('22 powtórzenia');
  });
});
