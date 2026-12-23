export type UserGoal = 'lose_fat' | 'gain_muscle' | 'recomp' | 'performance';

export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export interface UserProfile {
  version: 1;
  createdAt: string;
  updatedAt: string;

  sex: 'male' | 'female';
  ageYears: number;
  heightCm: number;
  weightKg: number;
  /** Jour où ce poids a été saisi ou corrigé : une pesée plus ancienne ne le remplace pas. */
  weightAt?: string;

  activity: ActivityLevel;
  goal: UserGoal;
}
