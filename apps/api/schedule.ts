// Stagger heavy services so each receives a separate Worker execution budget.
export const schedules = {
  "*/15 * * * *": ["sync"],
  "3,18,33,48 * * * *": ["engine"],
  "6,21,36,51 * * * *": ["delivery"],
  "9,24,39,54 * * * *": ["journeys"],
  "12,27,42,57 * * * *": ["subscriptions", "brief", "maintenance"],
} as const;
export type Service = (typeof schedules)[keyof typeof schedules][number];
export function services(cron: string): readonly Service[] {
  if (!cron) return Object.values(schedules).flat();
  return schedules[cron as keyof typeof schedules] ?? [];
}
