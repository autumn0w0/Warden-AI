export interface UserSettingsValues {
  maxRiskScore: number;
  disparateImpactThreshold: number;
  autoBlockDeployment: boolean;
  requireAuditorSignoff: boolean;
  emailAlerts: boolean;
  artifactRetentionDays: number;
}

export const defaultUserSettings: UserSettingsValues = {
  maxRiskScore: 55,
  disparateImpactThreshold: 0.8,
  autoBlockDeployment: true,
  requireAuditorSignoff: true,
  emailAlerts: true,
  artifactRetentionDays: 90,
};

const globalForSettings = globalThis as typeof globalThis & {
  wardenUserSettings?: Map<string, UserSettingsValues>;
};

export const userSettingsMemory =
  globalForSettings.wardenUserSettings ?? new Map<string, UserSettingsValues>();

if (process.env.NODE_ENV !== 'production') {
  globalForSettings.wardenUserSettings = userSettingsMemory;
}
