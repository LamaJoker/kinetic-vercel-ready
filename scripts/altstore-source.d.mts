export interface AltstoreVersion {
  version: string;
  buildVersion: string;
  date: string;
  localizedDescription?: string;
  downloadURL: string;
  size: number;
  minOSVersion?: string;
}
export interface AltstoreApp {
  name: string;
  bundleIdentifier: string;
  versions: AltstoreVersion[];
  appPermissions: { entitlements: string[]; privacy: Record<string, string> };
}
export function altstoreSource(input: {
  info: Record<string, unknown>;
  ipaName: string;
  size: number;
  date: string;
  notes?: readonly string[];
}): { name: string; apps: [AltstoreApp]; news: unknown[] };
