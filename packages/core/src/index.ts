// ─── Validation (shared pure helpers) ────────────────────────
export { validateStorageKey, validateStorageValue } from './validation.js';

// ─── Constants ────────────────────────────────────────────────
export { STORAGE_KEYS } from './constants/storage-keys.js';
export type { StaticStorageKey } from './constants/storage-keys.js';

// ─── CRDT (Vector Clock) ──────────────────────────────────────
export { createClock, incrementClock, mergeClock, compareClocks, resolveConflict } from './crdt.js';
export type { VectorClock, ClockComparison, CRDTValue } from './crdt.js';

// ─── Synchronisation (état, résolution de conflit) ───────────
export * from './sync/index.js';

// ─── Ports (interfaces) ───────────────────────────────────────
export type { StoragePort, StorageKey, StorageWrite } from './ports/storage.port.js';
export { readMany } from './ports/storage.port.js';
export type { ClockPort } from './ports/clock.port.js';
export type { IdGeneratorPort } from './ports/id-generator.port.js';
export type { NotifierPort, NotificationPayload, NotificationKind } from './ports/notifier.port.js';
export type { DailyLogSyncPort, DailyLogEntry } from './ports/daily-log-sync.port.js';

// ─── Domain (logique pure) ────────────────────────────────────
export {
  LEVELS,
  REWARDS,
  computeXpState,
  addXp,
  didLevelUp,
  getNewLevel,
  getRewardForLevel,
} from './domain/xp.domain.js';
export type { Level, XpState, Reward, RewardKind } from './domain/xp.domain.js';

export {
  createStreak,
  processActivity,
  streakFromDays,
  currentStreak,
  isStreakAlive,
  getStreakStatus,
  daysBetween,
} from './domain/streak.domain.js';
export type { StreakState, StreakStatus } from './domain/streak.domain.js';

export {
  createTask,
  completeTask,
  resetRecurringTask,
  canComplete,
  sortByPriority,
  validateTask,
} from './domain/task.domain.js';
export type {
  Task,
  TaskId,
  TaskType,
  TaskPriority,
  CreateTaskInput,
  TaskValidationError,
} from './domain/task.domain.js';

// Nouveaux domaines Nutrition & Program
export * from './domain/nutrition.domain.js';
export * from './domain/program.domain.js';

// Progression & Analytics (v2 — suivi intelligent)
export * from './domain/progression.domain.js';
export * from './domain/rpe-chart.domain.js';
export * from './domain/openfoodfacts.domain.js';
export * from './domain/analytics.domain.js';
export * from './domain/weekly-review.domain.js';
export * from './domain/exercise-moves.domain.js';
export * from './domain/exercise-tension.domain.js';
export * from './domain/goals.domain.js';
export * from './domain/workout-generator.domain.js';
export * from './domain/muscle-balance.domain.js';
export * from './domain/plate-calculator.domain.js';
export * from './domain/achievements.domain.js';
export * from './domain/heatmap.domain.js';
export * from './domain/share-address.domain.js';
export * from './domain/share-link.domain.js';
export * from './domain/workout-share.domain.js';
export * from './domain/profile-share.domain.js';
export * from './domain/programs-catalog.domain.js';
export * from './domain/program-progress.domain.js';
export * from './domain/exercise-substitution.domain.js';
export * from './domain/strength-score.domain.js';
export * from './domain/tempo.domain.js';
export * from './domain/glossary.domain.js';
export * from './domain/app-map.domain.js';
export * from './domain/home-cards.domain.js';
export * from './domain/goal-guide.domain.js';
export * from './domain/weekly-volume.domain.js';
export * from './domain/feedback.domain.js';
export * from './domain/exercise-catalog.domain.js';
export * from './domain/auto-backup.domain.js';
export * from './domain/workout-sets.domain.js';
export * from './domain/template-editor.domain.js';
export * from './domain/text-search.domain.js';
export * from './domain/exercise-search.domain.js';
export * from './domain/session-edit.domain.js';
export * from './domain/past-session.domain.js';
export * from './domain/superset.domain.js';
export * from './domain/exercise-history.domain.js';
export * from './domain/exercise-target.domain.js';
export * from './domain/load-progression.domain.js';
export * from './domain/session-history.domain.js';
export * from './domain/session-names.domain.js';
export * from './domain/fr-format.domain.js';
export * from './domain/template-exercises.domain.js';
export * from './domain/exercise-measure.domain.js';
export * from './domain/training-calendar.domain.js';
export * from './domain/muscle-map.domain.js';
export * from './domain/exercise-muscles.domain.js';
export * from './domain/session-share-card.domain.js';
export * from './domain/week-plan.domain.js';
export * from './domain/strength-goals.domain.js';
export * from './domain/plateau.domain.js';
export * from './domain/exercise-decision.domain.js';
export * from './domain/used-loads.domain.js';
export * from './domain/template-progress.domain.js';
export * from './domain/strength-tools.domain.js';
export * from './domain/period-compare.domain.js';
export * from './domain/wellness.domain.js';
export * from './domain/water-goal.domain.js';
export * from './domain/muscle-fatigue.domain.js';
export * from './domain/nutrition-library.domain.js';
export * from './domain/meal-text.domain.js';
export * from './domain/food-portions.domain.js';
export * from './domain/food-picture.domain.js';
export * from './domain/nutrition-history.domain.js';
export * from './domain/energy-calibration.domain.js';
export * from './domain/nutrition-day.domain.js';
export * from './domain/nutrition-week.domain.js';
export * from './domain/body-composition.domain.js';
// weightTrend / weightSlopePerDay passent par nutrition-history (réexport) ; le reste ici.
export { recentWeeklyTrend, WEEKLY_TREND_RULES } from './domain/body-trend.domain.js';
export * from './domain/measurement-history.domain.js';
export * from './domain/progress-photos.domain.js';
export * from './domain/pdf-writer.domain.js';
export * from './domain/progress-report.domain.js';
export * from './domain/challenges.domain.js';
export * from './domain/recap.domain.js';
export * from './domain/recap-story.domain.js';
export * from './domain/session-wrap.domain.js';
export * from './domain/interval-timer.domain.js';
export * from './domain/gym-mode.domain.js';
export * from './domain/text-size.domain.js';
export * from './domain/first-run-tour.domain.js';
export * from './domain/release-notes.domain.js';
export * from './domain/routine-tasks.domain.js';
export * from './domain/dated-log.domain.js';
export * from './domain/qr.domain.js';
export * from './domain/social-share.domain.js';
export * from './domain/friends-week.domain.js';
export * from './domain/mobility.domain.js';
export * from './domain/mobility-library.domain.js';
export * from './domain/mobility-tests.domain.js';
export * from './domain/mobility-review.domain.js';
export * from './domain/mobility-review-sheet.js';
export * from './domain/inclinometer.domain.js';
export * from './domain/health-import.domain.js';
export * from './domain/hc-import.domain.js';
export * from './domain/garmin-import.domain.js';
export * from './domain/health-session.domain.js';
// Coach transversal (lot à la demande core-coach, textes compagnons).
export * from './domain/coach.domain.js';
export * from './domain/coach-outcomes.domain.js';
export * from './domain/training-review.domain.js';
export * from './domain/deload.domain.js';
export * from './domain/effort-guide.domain.js';
export * from './domain/day-decision.domain.js';
export {
  ADAPT_DETAIL,
  COACH_FOOTER,
  COACH_FORBIDDEN,
  COACH_LIMITES,
  COACH_PRO_TEXT,
  FAMILLE_LABELS,
  FIABILITE_LABELS,
  NATURE_LABELS,
  OPTION_TEXTS,
  forbiddenIn,
} from './domain/coach-text.domain.js';

// ─── Use Cases (orchestration) ────────────────────────────────
export { completeTask_usecase } from './usecases/complete-task.usecase.js';
export type {
  CompleteTaskDeps,
  CompleteTaskInput,
  CompleteTaskResult,
} from './usecases/complete-task.usecase.js';

export { awardXp } from './usecases/award-xp.usecase.js';
export type { AwardXpDeps, AwardXpInput, AwardXpResult } from './usecases/award-xp.usecase.js';

export { resetDailyTasks } from './usecases/reset-daily-tasks.usecase.js';
export type {
  ResetDailyTasksDeps,
  ResetDailyTasksResult,
} from './usecases/reset-daily-tasks.usecase.js';

export { undoTask_usecase } from './usecases/undo-task.usecase.js';
export type { UndoTaskDeps, UndoTaskInput, UndoTaskResult } from './usecases/undo-task.usecase.js';

export { syncDailyLog } from './usecases/sync-daily-log.usecase.js';
export type { SyncDailyLogDeps, SyncDailyLogResult } from './usecases/sync-daily-log.usecase.js';
