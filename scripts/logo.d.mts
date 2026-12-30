export interface LogoVariant {
  id: string;
  suffix: string;
  ios: string;
  bg: string;
  plate: { fill: string; stroke?: string };
  ring: { color: string; opacity: number };
  hub: string;
}
export const NIGHT: string;
export const CORAL: string;
export const VARIANTS: LogoVariant[];
export const LOGO: LogoVariant;
export function plate(v?: LogoVariant): string;
export function icon(v?: LogoVariant, radius?: number): string;
export function favicon(): string;
