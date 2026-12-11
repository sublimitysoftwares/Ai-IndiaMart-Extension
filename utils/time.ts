// Time and delay utility functions

import { CYCLE_INTERVAL_RANGE_MINUTES, NIGHT_PAUSE_HOURS } from '../constants/timing';

export const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const randomBetween = (min: number, max: number): number =>
  Math.random() * (max - min) + min;

export const randomIntBetween = (min: number, max: number): number =>
  Math.floor(randomBetween(min, max + 1));

export const calculateNextMidnight = (): number => {
  const now = new Date();
  const next = new Date(now);
  next.setDate(now.getDate() + 1);
  next.setHours(0, 0, 0, 0);
  return next.getTime();
};

export const getTodayIdentifier = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return {
    dateKey: `${year}-${month}-${day}`,
    dayOfWeek: now.getDay(),
  };
};

export const describeScheduleWindow = (isWorkingHours: boolean): string =>
  isWorkingHours ? '09:00-21:00' : '21:00-09:00';

export const getStealthDelayMs = (): number => {
  // Random wait between automation cycles (10–20 minutes)
  const minutes = randomBetween(CYCLE_INTERVAL_RANGE_MINUTES.min, CYCLE_INTERVAL_RANGE_MINUTES.max);
  return Math.round(minutes * 60 * 1000);
};

// Night pause window (local time): no scrolling, reloads or contacting.
export const isNightPauseTime = (date: Date = new Date()): boolean => {
  const hour = date.getHours();
  return hour >= NIGHT_PAUSE_HOURS.start && hour < NIGHT_PAUSE_HOURS.end;
};

export const msUntilNightPauseEnds = (date: Date = new Date()): number => {
  const end = new Date(date);
  end.setHours(NIGHT_PAUSE_HOURS.end, 0, 0, 0);
  return Math.max(0, end.getTime() - date.getTime());
};