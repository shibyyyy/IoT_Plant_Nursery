// app/dashboard/thresholds.ts
export type ParameterKey = 'Temperature' | 'Soil Moisture' | 'Sunlight' | 'Water Reservoir';
export type SettingColumnKey = 'notTemp' | 'notSoil' | 'notRain' | 'notTank';
export type StatusLevel = 'Safe' | 'Warning' | 'Danger';

export interface TelemetrySnapshot {
  temperature?: number | null;
  soil?: number | null;
  sunlight?: number | null;
  water_lvl?: number | null;
}

export const PARAMETER_THRESHOLDS: Record<
  ParameterKey,
  {
    envField: keyof TelemetrySnapshot;
    settingColumn: SettingColumnKey;
    safeRangeText: string;
    evaluateStatus: (val: number) => StatusLevel;
    formatValue: (val: number) => string;
  }
> = {
  Temperature: {
    envField: 'temperature',
    settingColumn: 'notTemp',
    safeRangeText: '22–28°C',
    evaluateStatus: (val) => {
      if (val >= 22 && val <= 28) return 'Safe';
      if (val > 32) return 'Danger';
      return 'Warning';
    },
    formatValue: (val) => `${Number(val.toFixed(1))}°C`,
  },
  'Soil Moisture': {
    envField: 'soil',
    settingColumn: 'notSoil',
    safeRangeText: '50–70%',
    evaluateStatus: (val) => {
      if (val >= 50 && val <= 70) return 'Safe';
      if (val < 30 || val > 80) return 'Danger';
      return 'Warning';
    },
    formatValue: (val) => `${Number(val.toFixed(1))}%`,
  },
  Sunlight: {
    envField: 'sunlight',
    settingColumn: 'notRain',
    safeRangeText: 'Shaded',
    evaluateStatus: (val) => (val > 0 ? 'Danger' : 'Safe'),
    formatValue: (val) => (val > 0 ? 'Exposed' : 'Shaded'),
  },
  'Water Reservoir': {
    envField: 'water_lvl',
    settingColumn: 'notTank',
    safeRangeText: '> 40%',
    evaluateStatus: (val) => {
      if (val >= 40) return 'Safe';
      if (val < 30) return 'Danger';
      return 'Warning';
    },
    formatValue: (val) => `${Number(val.toFixed(1))}%`,
  },
};