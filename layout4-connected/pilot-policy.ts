export const pilotMinutes = 60;
export const pilotRequestGapMs = 2100;
export const pilotRollingAttempts = 55;
export const pilotBudgets = {
  A: { drive: 64, reads: 48, writes: 13 },
  B: { drive: 12, reads: 16, writes: 0 },
} as const;

export type PilotRole = keyof typeof pilotBudgets;

const pilotRules = 'one new fictional owner-only My Drive workbook, M1 drive.file, same owner on two physical devices, A writes and B reads only, 12 planned mutations, 60 minutes, Sheets 64 reads/13 writes, Drive 76 calls, Rp0, abort on uncertainty, no restore.';

export const pilotScope = `GT2_ACTUAL_PILOT_ONE_RUN: ${pilotRules}` as const;
export const productPilotScope = `GT2_ACTUAL_MVP_PILOT_ONE_RUN: ${pilotRules}` as const;
