import { describe, it, expect } from 'vitest';
import {
  feedCoversWeek,
  weekBoard,
  weekStart,
  type WeekBoardInput,
  type WeekFeedItem,
} from '@kinetic/core';

// Jeudi 19 novembre 2026, midi (heure locale) : semaine du lundi 16.
const NOW = new Date(2026, 10, 19, 12, 0, 0);
const at = (day: number, h = 10) => new Date(2026, 10, day, h, 0, 0).toISOString();

const person = (id: string, handle: string) => ({
  user_id: id,
  handle,
  avatar_emoji: '💪',
  avatar_color: '#6366f1',
});
const ME = person('me', 'Léa');
const BOB = { ...person('bob', 'Bob'), visibility: 'sessions' };
const ZOE = { ...person('zoe', 'Zoé'), visibility: 'sessions' };
const MAX = { ...person('max', 'Max'), visibility: 'stats' };

const item = (user: string, day: number, tonnageKg?: number): WeekFeedItem => ({
  user_id: user,
  started_at: at(day),
  session: tonnageKg === undefined ? {} : { tonnageKg },
});

function input(over: Partial<WeekBoardInput> = {}): WeekBoardInput {
  return { now: NOW, me: ME, mySessions: [], friends: [BOB, ZOE, MAX], feed: [], ...over };
}

describe('weekStart', () => {
  it('lundi 0 h de la semaine, dimanche compris dans la semaine qui finit', () => {
    expect(weekStart(NOW)).toEqual(new Date(2026, 10, 16));
    expect(weekStart(new Date(2026, 10, 22, 23, 59))).toEqual(new Date(2026, 10, 16));
    expect(weekStart(new Date(2026, 10, 16, 0, 0))).toEqual(new Date(2026, 10, 16));
  });
});

describe('weekBoard', () => {
  it('classe au nombre de séances depuis lundi, puis au tonnage', () => {
    const b = weekBoard(
      input({
        mySessions: [
          { startedAt: at(16), tonnageKg: 4000 },
          { startedAt: at(18), tonnageKg: 3000 },
        ],
        feed: [
          item('bob', 19, 5000),
          item('zoe', 18, 2000),
          item('bob', 17, 6000),
          item('zoe', 16, 1000),
          item('bob', 13, 9000), // semaine d'avant : ignorée
        ],
      }),
    );
    expect(b.rows.map((r) => [r.handle, r.sessions, r.tonnageKg, r.rank])).toEqual([
      ['Bob', 2, 11000, 1],
      ['Léa', 2, 7000, 2],
      ['Zoé', 2, 3000, 3],
    ]);
    expect(b.rows.find((r) => r.me)?.handle).toBe('Léa');
  });

  it('égalité parfaite : même rang, moi en premier', () => {
    const b = weekBoard(
      input({
        friends: [BOB],
        mySessions: [{ startedAt: at(17), tonnageKg: 1000 }],
        feed: [item('bob', 18, 1000)],
      }),
    );
    expect(b.rows.map((r) => [r.handle, r.rank])).toEqual([
      ['Léa', 1],
      ['Bob', 1],
    ]);
  });

  it('amis qui ne partagent pas leurs séances : non classés, comptés à part', () => {
    const b = weekBoard(input({ feed: [item('max', 18, 1000)] }));
    expect(b.rows.map((r) => r.handle)).toEqual(['Léa', 'Bob', 'Zoé']);
    expect(b.rows.every((r) => r.sessions === 0)).toBe(true);
    expect(b.hidden).toBe(1);
  });

  it('tonnage absent ou illisible : compté 0, la séance compte', () => {
    const b = weekBoard(
      input({
        friends: [BOB],
        me: null,
        feed: [item('bob', 17), { ...item('bob', 18), session: { tonnageKg: Number.NaN } }],
      }),
    );
    expect(b.rows).toEqual([expect.objectContaining({ handle: 'Bob', sessions: 2, tonnageKg: 0 })]);
  });

  it('jours restants : 7 le lundi, 4 le jeudi, 1 le dimanche', () => {
    expect(weekBoard(input({ now: new Date(2026, 10, 16, 8) })).daysLeft).toBe(7);
    expect(weekBoard(input()).daysLeft).toBe(4);
    expect(weekBoard(input({ now: new Date(2026, 10, 22, 21) })).daysLeft).toBe(1);
  });
});

describe('feedCoversWeek', () => {
  it('tout chargé : oui', () => {
    expect(feedCoversWeek([], false, NOW)).toBe(true);
  });
  it('encore des pages : oui seulement si la plus ancienne date d’avant lundi', () => {
    expect(feedCoversWeek([item('bob', 19), item('bob', 16)], true, NOW)).toBe(false);
    expect(feedCoversWeek([item('bob', 19), item('bob', 15)], true, NOW)).toBe(true);
    expect(feedCoversWeek([], true, NOW)).toBe(false);
  });
});
