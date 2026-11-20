// app/dashboard/page.tsx
'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {
  useSettings,
  getDescriptiveTemperature,
  getDescriptiveSoilMoisture,
  getDescriptiveRain,
  getDescriptiveWaterLevel,
} from './SettingsContext';
import { fetchDashboardDataAction, updatePlantNameAction } from './actions';

type MetricKey = 'Temperature' | 'Soil Moisture' | 'Rain' | 'Water Tank';
type SampleWindow = '10' | '20' | 'ALL';

const METRIC_KEYS: MetricKey[] = ['Temperature', 'Soil Moisture', 'Rain', 'Water Tank'];

const metricConfig: Record<
  MetricKey,
  {
    color: string;
    unit: string;
    domain: [any, any];
    ticks?: number[];
    tickFormatter: (val: number) => string;
    dataKey: string;
    getDescriptive: (val: number) => string;
  }
> = {
  Temperature: {
    color: '#b92b27',
    unit: '°C',
    domain: [
      (dataMin: number) => Math.floor(dataMin - 2),
      (dataMax: number) => Math.ceil(dataMax + 2),
    ],
    tickFormatter: (val: number) => `${val}°`,
    dataKey: 'temperature',
    getDescriptive: getDescriptiveTemperature,
  },
  'Soil Moisture': {
    color: '#d9822b',
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    dataKey: 'soil',
    getDescriptive: getDescriptiveSoilMoisture,
  },
  Rain: {
    color: '#3b4cb8',
    unit: '',
    domain: [0, 1],
    ticks: [0, 1],
    tickFormatter: (val: number) => (val === 1 ? 'Raining' : 'Sunny'),
    dataKey: 'rain',
    getDescriptive: getDescriptiveRain,
  },
  'Water Tank': {
    color: '#788475',
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    dataKey: 'water_lvl',
    getDescriptive: getDescriptiveWaterLevel,
  },
};

function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0m';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m`;
  }
  return `${seconds}s`;
}

function parseTelemetryTimestampMs(item: any): number | null {
  if (item?.created_at) {
    const parsed = Date.parse(item.created_at);
    if (!Number.isNaN(parsed)) return parsed;
  }

  const rawTime = String(item?.time || '').trim();
  if (!rawTime) return null;

  const match = rawTime.match(
    /(?:(\d{1,2})\/(\d{1,2})\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i
  );
  if (!match) return null;

  const day = match[1] ? Number(match[1]) : 1;
  const month = match[2] ? Number(match[2]) - 1 : 0;
  let hours = Number(match[3]);
  const minutes = Number(match[4]);
  const seconds = match[5] ? Number(match[5]) : 0;
  const meridiem = match[6]?.toUpperCase();

  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;

  return Date.UTC(2026, month, day, hours, minutes, seconds);
}

export default function DashboardPage() {
  const { readingStyle } = useSettings();

  const [isMounted, setIsMounted] = useState(false);
  const [loadingDb, setLoadingDb] = useState(true);
  const [isSwitchingMetric, setIsSwitchingMetric] = useState(false);

  const [username, setUsername] = useState('Loading...');
  const [nurseryName, setNurseryName] = useState('Letsugas');

  const [latestStats, setLatestStats] = useState<{
    temperature: number;
    soil: number;
    rain: number;
    water_lvl: number;
    plant: string;
    created_at?: string | null;
    rain_duration?: number | null;
  }>({
    temperature: 24.0,
    soil: 65,
    rain: 0,
    water_lvl: 50,
    plant: 'Letsugas',
    created_at: null,
    rain_duration: null,
  });

  const [chartHistory, setChartHistory] = useState<any[]>([]);
  const [metricFilter, setMetricFilter] = useState<MetricKey>('Temperature');
  const [sampleWindow, setSampleWindow] = useState<SampleWindow>('20');
  const [isLivePaused, setIsLivePaused] = useState(false);

  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState('Letsugas');

  const isFetchingRef = useRef(false);

  const handleSelectMetric = (nextMetric: MetricKey) => {
    if (nextMetric === metricFilter) return;
    setIsSwitchingMetric(true);
    setMetricFilter(nextMetric);
  };

  useEffect(() => {
    setIsMounted(true);

    async function loadData() {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;

      try {
        const res = await fetchDashboardDataAction(metricFilter);
        if (res.success) {
          setUsername(res.username);
          setLatestStats(res.latestStats);
          setNurseryName(res.latestStats.plant || 'Letsugas');
          setChartHistory(Array.isArray(res.chartHistory) ? res.chartHistory : []);
        }
      } catch (err) {
        console.error('Dashboard fetch error:', err);
      } finally {
        setLoadingDb(false);
        setIsSwitchingMetric(false);
        isFetchingRef.current = false;
      }
    }

    loadData();

    if (isLivePaused) return;

    const intervalId = setInterval(() => {
      loadData();
    }, 5000);

    return () => clearInterval(intervalId);
  }, [metricFilter, isLivePaused]);

  const startEditing = () => {
    setTempName(nurseryName);
    setIsEditingName(true);
  };

  const handleSaveName = async () => {
    if (tempName.trim()) {
      const newPlant = tempName.trim();
      setNurseryName(newPlant);
      setIsEditingName(false);

      const res = await updatePlantNameAction(newPlant);
      if (!res.success) {
        alert('Failed to update plant name in database.');
      }
    } else {
      setIsEditingName(false);
    }
  };

  const handleCancelEdit = () => {
    setTempName(nurseryName);
    setIsEditingName(false);
  };

  const activeConfig = metricConfig[metricFilter];
  const {
    color: graphColor,
    unit: graphUnit,
    domain: graphDomain,
    ticks: graphTicks,
    tickFormatter,
    getDescriptive,
  } = activeConfig;

  // Format the anchor timestamp from the latest EnvParam reading
  const latestReadingLabel = useMemo(() => {
    if (!isMounted || !latestStats.created_at) return null;
    const d = new Date(latestStats.created_at);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }, [isMounted, latestStats.created_at]);

  // Normalize, slice, and enrich points anchored to the latest EnvParam reading
  const filteredChartData = useMemo(() => {
    const normalized = chartHistory
      .map((item) => {
        const numericVal = Number(item?.value);
        if (!Number.isFinite(numericVal)) return null;
        return {
          ...item,
          value: metricFilter === 'Rain' ? (numericVal > 0 ? 1 : 0) : Number(numericVal.toFixed(1)),
        };
      })
      .filter(Boolean);

    const sliced = sampleWindow === 'ALL' ? normalized : normalized.slice(-Number(sampleWindow));

    if (metricFilter !== 'Rain') return sliced;

    return sliced.map((point: any, idx: number) => {
      const nextPoint = sliced[idx + 1];
      if (!nextPoint) {
        return {
          ...point,
          intervalSeconds: null,
          nextTime: null,
          isLatestReading: true,
        };
      }

      const t0 = parseTelemetryTimestampMs(point);
      const t1 = parseTelemetryTimestampMs(nextPoint);
      let intervalSeconds: number | null = null;

      if (t0 !== null && t1 !== null) {
        let diffSec = Math.round((t1 - t0) / 1000);
        if (diffSec < 0) diffSec += 86400;
        intervalSeconds = Math.max(0, diffSec);
      }

      return {
        ...point,
        intervalSeconds,
        nextTime: nextPoint.time,
        isLatestReading: false,
      };
    });
  }, [chartHistory, metricFilter, sampleWindow]);

  // Compute summary metrics anchored to the latest reading in EnvParam
  const chartSummary = useMemo(() => {
    if (filteredChartData.length === 0) return null;

    if (metricFilter === 'Rain') {
      let rainSeconds = 0;
      let sunSeconds = 0;
      let rainEpisodes = 0;
      let rainyReadings = 0;
      let sunnyReadings = 0;

      for (let i = 0; i < filteredChartData.length; i++) {
        const point = filteredChartData[i];
        const isWet = point.value === 1;

        if (isWet) {
          rainyReadings++;
          if (i === 0 || filteredChartData[i - 1].value === 0) {
            rainEpisodes++;
          }
        } else {
          sunnyReadings++;
        }

        if (typeof point.intervalSeconds === 'number' && point.intervalSeconds > 0) {
          if (isWet) {
            rainSeconds += point.intervalSeconds;
          } else {
            sunSeconds += point.intervalSeconds;
          }
        }
      }

      // Use stored rain_duration from the latest EnvParam row if interval timestamps aren't spanned
      const effectiveRainSeconds =
        rainSeconds > 0
          ? rainSeconds
          : typeof latestStats.rain_duration === 'number' && latestStats.rain_duration > 0
          ? latestStats.rain_duration
          : 0;

      const totalTrackedSeconds = effectiveRainSeconds + sunSeconds;
      const rainFrequencyPct =
        totalTrackedSeconds > 0
          ? Math.round((effectiveRainSeconds / totalTrackedSeconds) * 100)
          : Math.round((rainyReadings / filteredChartData.length) * 100);

      const latestIsRaining = latestStats.rain > 0;

      return {
        isRain: true as const,
        rainSeconds: effectiveRainSeconds,
        sunSeconds,
        hasDurationData: totalTrackedSeconds > 0,
        rainEpisodes,
        rainyReadings,
        sunnyReadings,
        rainFrequencyPct,
        latestIsRaining,
      };
    }

    const values = filteredChartData.map((d: any) => d.value as number);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = Number((values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(1));

    return {
      isRain: false as const,
      min,
      avg,
      max,
    };
  }, [filteredChartData, metricFilter, latestStats.rain, latestStats.rain_duration]);

  // Gate readingStyle behind isMounted to prevent SSR/client hydration mismatch
  const effectiveReadingStyle = isMounted ? readingStyle : 'Statistical';

  const tempText =
    !isMounted || loadingDb
      ? '...'
      : effectiveReadingStyle === 'Statistical'
      ? `${latestStats.temperature} °C`
      : getDescriptiveTemperature(latestStats.temperature);
  const soilText =
    !isMounted || loadingDb
      ? '...'
      : effectiveReadingStyle === 'Statistical'
      ? `${latestStats.soil}%`
      : getDescriptiveSoilMoisture(latestStats.soil);
  const rainText =
    !isMounted || loadingDb
      ? '...'
      : effectiveReadingStyle === 'Statistical'
      ? latestStats.rain > 0
        ? '1'
        : '0'
      : getDescriptiveRain(latestStats.rain);
  const waterText =
    !isMounted || loadingDb
      ? '...'
      : effectiveReadingStyle === 'Statistical'
      ? `${latestStats.water_lvl}%`
      : getDescriptiveWaterLevel(latestStats.water_lvl);

  const getTextSizeClass = (text: string) => {
    if (text === '...' || effectiveReadingStyle === 'Statistical') return 'text-3xl sm:text-4xl';
    if (text.length > 20) return 'text-lg sm:text-xl leading-snug break-words';
    if (text.length > 10) return 'text-xl sm:text-2xl leading-tight break-words';
    return 'text-2xl sm:text-3xl leading-tight break-words';
  };

  // Rounded SVG calculation helpers to guarantee consistent server/client attribute strings
  const clampedTemp = Math.min(Math.max(latestStats.temperature, 10), 45);
  const tempRatio = (clampedTemp - 10) / 35;
  const mercuryHeight = Number((14 + tempRatio * 34).toFixed(2));
  const mercuryY = Number((66 - mercuryHeight).toFixed(2));

  const clampedSoil = Math.min(Math.max(latestStats.soil, 0), 100);
  const soilWaveY = Number((100 - clampedSoil * 0.72).toFixed(2));

  const isRaining = latestStats.rain > 0;

  const clampedWater = Math.min(Math.max(latestStats.water_lvl, 0), 100);
  const tankWaterHeight = Number(((clampedWater / 100) * 62).toFixed(2));
  const tankWaterY = Number((82 - tankWaterHeight).toFixed(2));

  const renderCustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || !payload.length) return null;
    const point = payload[0].payload;
    const rawVal = Number(payload[0].value);
    const isRainMetric = metricFilter === 'Rain';
    const isWet = isRainMetric && rawVal === 1;

    const dotColor = isRainMetric ? (isWet ? '#3b4cb8' : '#f59e0b') : graphColor;
    const formattedStat = isRainMetric
      ? isWet
        ? 'Raining'
        : 'Sunny'
      : `${rawVal}${graphUnit}`;
    const descriptiveLabel = getDescriptive(rawVal);

    return (
      <div className="bg-white/95 backdrop-blur-sm border border-gray-200 rounded-xl px-3.5 py-2.5 shadow-lg text-xs space-y-1">
        <p className="text-gray-400 font-medium">
          {isRainMetric && point?.nextTime ? `${label} → ${point.nextTime}` : label}
        </p>
        <div className="flex items-center space-x-2">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: dotColor }}
          />
          <span className="font-bold text-gray-900 text-sm">{formattedStat}</span>
        </div>
        <p className="text-[11px] font-medium text-gray-500">{descriptiveLabel}</p>
        {isRainMetric && (
          <p
            className="text-[11px] font-semibold pt-1 border-t border-gray-100"
            style={{ color: isWet ? '#3b4cb8' : '#d97706' }}
          >
            {typeof point?.intervalSeconds === 'number' && point.intervalSeconds > 0
              ? `${isWet ? 'Rain' : 'Sun'} interval: ${formatDuration(point.intervalSeconds)}`
              : 'Latest EnvParam reading'}
          </p>
        )}
      </div>
    );
  };

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{username}</h1>
          <div className="flex items-center space-x-3 mt-1 flex-wrap gap-y-2">
            <span className="text-sm font-medium text-gray-500">Live Environment</span>
            {!isEditingName ? (
              <div className="flex items-center space-x-2 relative z-10">
                <button
                  type="button"
                  onClick={startEditing}
                  className="flex items-center text-xs font-bold bg-green-100 text-green-700 hover:bg-green-200 px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                >
                  ✓ Edit
                </button>
                <span className="text-sm text-gray-700 font-mono font-semibold bg-white border border-gray-200 px-2 py-0.5 rounded shadow-sm">
                  {nurseryName}
                </span>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveName();
                }}
                className="flex items-center space-x-2"
              >
                <input
                  type="text"
                  value={tempName}
                  onChange={(e) => setTempName(e.target.value)}
                  className="text-sm font-mono font-semibold px-2 py-1 border border-green-500 rounded focus:outline-none focus:ring-1 focus:ring-green-500 bg-white"
                  autoFocus
                />
                <button
                  type="submit"
                  className="text-xs font-bold bg-black text-white px-3 py-1.5 rounded-md hover:bg-gray-800 transition-colors"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="text-xs font-bold bg-gray-200 text-gray-700 px-3 py-1.5 rounded-md hover:bg-gray-300 transition-colors"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Contextual SVG Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {/* 1. TEMPERATURE CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Temperature')}
          aria-pressed={metricFilter === 'Temperature'}
          className={`relative text-left bg-[#b92b27] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all cursor-pointer ${
            metricFilter === 'Temperature'
              ? 'ring-4 ring-[#b92b27]/35 scale-[1.01]'
              : 'opacity-90 hover:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 120 100"
            className="absolute right-1 bottom-0 h-28 w-28 pointer-events-none select-none opacity-25"
          >
            <rect
              x="68"
              y="14"
              width="16"
              height="54"
              rx="8"
              fill="none"
              stroke="white"
              strokeWidth="3.5"
            />
            <circle cx="76" cy="74" r="14" fill="none" stroke="white" strokeWidth="3.5" />
            <circle cx="76" cy="74" r="9.5" fill="white" />
            <rect
              x="72"
              y={mercuryY}
              width="8"
              height={mercuryHeight}
              rx="4"
              fill="white"
              className="transition-all duration-700 ease-out"
            />
            <line x1="89" y1="24" x2="96" y2="24" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="89" y1="36" x2="94" y2="36" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="89" y1="48" x2="96" y2="48" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
            {latestStats.temperature >= 28 && (
              <g stroke="white" strokeWidth="2.5" fill="none" strokeLinecap="round">
                <path d="M46 28 Q 41 36, 46 44 T 46 60" />
                <path d="M55 24 Q 50 32, 55 40 T 55 56" />
              </g>
            )}
          </svg>

          <div className="relative z-10 flex items-center justify-between w-full">
            <span className="text-xs font-medium uppercase opacity-95">Temperature</span>
            <svg
              className="w-4 h-4 opacity-85 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"
              />
            </svg>
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(tempText)}`}>
            {tempText}
          </span>
        </button>

        {/* 2. SOIL MOISTURE CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Soil Moisture')}
          aria-pressed={metricFilter === 'Soil Moisture'}
          className={`relative text-left bg-[#d9822b] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all cursor-pointer ${
            metricFilter === 'Soil Moisture'
              ? 'ring-4 ring-[#d9822b]/35 scale-[1.01]'
              : 'opacity-90 hover:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 200 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none select-none opacity-25"
          >
            <path
              d={`M 0 ${soilWaveY} Q 50 ${soilWaveY - 8}, 100 ${soilWaveY} T 200 ${soilWaveY} L 200 100 L 0 100 Z`}
              fill="white"
              className="transition-all duration-700 ease-out"
            />
            <circle cx="145" cy="84" r="2.5" fill="white" opacity="0.6" />
            <circle cx="168" cy="78" r="3" fill="white" opacity="0.5" />
            <circle cx="182" cy="88" r="2" fill="white" opacity="0.7" />
          </svg>

          <div className="relative z-10 flex items-center justify-between w-full">
            <span className="text-xs font-medium uppercase opacity-95">Soil Moisture</span>
            <svg
              className="w-4 h-4 opacity-85 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"
              />
            </svg>
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(soilText)}`}>
            {soilText}
          </span>
        </button>

        {/* 3. RAIN CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Rain')}
          aria-pressed={metricFilter === 'Rain'}
          className={`relative text-left bg-[#3b4cb8] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all cursor-pointer ${
            metricFilter === 'Rain'
              ? 'ring-4 ring-[#3b4cb8]/35 scale-[1.01]'
              : 'opacity-90 hover:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 120 100"
            className="absolute right-0 bottom-0 h-28 w-32 pointer-events-none select-none opacity-25"
          >
            {isRaining ? (
              <g fill="none" stroke="white" strokeLinecap="round">
                <path
                  d="M42 52 H92 A14 14 0 0 0 90 24 A20 20 0 0 0 52 20 A15 15 0 0 0 42 52 Z"
                  strokeWidth="3.5"
                  fill="white"
                  fillOpacity="0.2"
                />
                <line x1="52" y1="60" x2="46" y2="76" strokeWidth="3" />
                <line x1="68" y1="60" x2="62" y2="80" strokeWidth="3" />
                <line x1="84" y1="60" x2="78" y2="76" strokeWidth="3" />
                <line x1="60" y1="84" x2="56" y2="94" strokeWidth="2.5" />
                <line x1="76" y1="84" x2="72" y2="94" strokeWidth="2.5" />
              </g>
            ) : (
              <g stroke="white" strokeLinecap="round">
                <circle
                  cx="82"
                  cy="48"
                  r="18"
                  fill="white"
                  fillOpacity="0.25"
                  strokeWidth="3.5"
                />
                <line x1="82" y1="16" x2="82" y2="23" strokeWidth="3" />
                <line x1="82" y1="73" x2="82" y2="80" strokeWidth="3" />
                <line x1="50" y1="48" x2="57" y2="48" strokeWidth="3" />
                <line x1="107" y1="48" x2="114" y2="48" strokeWidth="3" />
                <line x1="59" y1="25" x2="64" y2="30" strokeWidth="3" />
                <line x1="100" y1="66" x2="105" y2="71" strokeWidth="3" />
                <line x1="59" y1="71" x2="64" y2="66" strokeWidth="3" />
                <line x1="100" y1="30" x2="105" y2="25" strokeWidth="3" />
              </g>
            )}
          </svg>

          <div className="relative z-10 flex items-center justify-between w-full">
            <span className="text-xs font-medium uppercase opacity-95">Rain</span>
            {isRaining ? (
              <svg
                className="w-4 h-4 opacity-85 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9"
                />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 14v6M8 14v6M12 16v6" />
              </svg>
            ) : (
              <svg
                className="w-4 h-4 opacity-85 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="5" />
                <path
                  strokeLinecap="round"
                  d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"
                />
              </svg>
            )}
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(rainText)}`}>
            {rainText}
          </span>
        </button>

        {/* 4. WATER TANK CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Water Tank')}
          aria-pressed={metricFilter === 'Water Tank'}
          className={`relative text-left bg-[#788475] text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all cursor-pointer ${
            metricFilter === 'Water Tank'
              ? 'ring-4 ring-[#788475]/35 scale-[1.01]'
              : 'opacity-90 hover:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 120 100"
            className="absolute right-2 bottom-1 h-28 w-28 pointer-events-none select-none opacity-25"
          >
            <rect
              x="52"
              y="18"
              width="46"
              height="66"
              rx="8"
              fill="none"
              stroke="white"
              strokeWidth="3.5"
            />
            <rect x="66" y="12" width="18" height="6" rx="2" fill="white" />
            <rect
              x="55"
              y={tankWaterY}
              width="40"
              height={tankWaterHeight}
              rx="4"
              fill="white"
              className="transition-all duration-700 ease-out"
            />
            <line x1="44" y1="34" x2="50" y2="34" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="44" y1="51" x2="50" y2="51" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="44" y1="68" x2="50" y2="68" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
          </svg>

          <div className="relative z-10 flex items-center justify-between w-full">
            <span className="text-xs font-medium uppercase opacity-95">Water Tank</span>
            <svg
              className="w-4 h-4 opacity-85 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 6h16v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6zM9 3h6v3H9z"
              />
              <path strokeLinecap="round" d="M4 13h16" />
            </svg>
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(waterText)}`}>
            {waterText}
          </span>
        </button>
      </div>

      {/* OPTIMIZED ENVIRONMENT TRENDS CHART */}
      <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
        {/* Top Row: Title + Live Status Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2.5">
              <h2 className="text-base sm:text-lg font-bold text-gray-900">Environment trends</h2>
              <button
                type="button"
                onClick={() => setIsLivePaused((prev) => !prev)}
                title={
                  isLivePaused
                    ? 'Resume 5-second auto-refresh'
                    : 'Pause auto-refresh while inspecting'
                }
                className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  isLivePaused
                    ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isLivePaused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
                  }`}
                />
                <span>{isLivePaused ? 'Paused' : 'Live'}</span>
              </button>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Showing {filteredChartData.length} reading
              {filteredChartData.length === 1 ? '' : 's'} for{' '}
              <span className="font-semibold text-gray-700">{metricFilter}</span>
              {latestReadingLabel ? ` · Latest reading: ${latestReadingLabel}` : ''}
            </p>
          </div>

          {/* Filter Controls: Metric Pills + Sample Window */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Segmented Metric Filter */}
            <div
              role="group"
              aria-label="Metric filter"
              className="inline-flex flex-wrap bg-gray-100/90 p-1 rounded-xl gap-1"
            >
              {METRIC_KEYS.map((key) => {
                const isActive = metricFilter === key;
                const itemColor = metricConfig[key].color;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectMetric(key)}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: itemColor }}
                    />
                    <span>{key}</span>
                  </button>
                );
              })}
            </div>

            {/* Logical Sample Window Filter */}
            <div
              role="group"
              aria-label="Sample window filter"
              className="inline-flex bg-gray-100/90 p-1 rounded-xl gap-1"
            >
              {(
                [
                  { label: 'Last 10', value: '10' },
                  { label: 'Last 20', value: '20' },
                  { label: 'All', value: 'ALL' },
                ] as { label: string; value: SampleWindow }[]
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setSampleWindow(option.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    sampleWindow === option.value
                      ? 'bg-white text-gray-900 shadow-sm'
                      : 'text-gray-500 hover:text-gray-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Window Summary Strip */}
        {isMounted && !isSwitchingMetric && chartSummary && (
          <>
            {chartSummary.isRain ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  {/* 1. RAIN DURATION */}
                  <div className="bg-blue-50/60 border border-blue-100 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-blue-700/80 uppercase tracking-wider">
                        Rain Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-[#3b4cb8]" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-[#3b4cb8]">
                        {chartSummary.hasDurationData
                          ? formatDuration(chartSummary.rainSeconds)
                          : `${chartSummary.rainyReadings} reading${
                              chartSummary.rainyReadings === 1 ? '' : 's'
                            }`}
                      </span>
                      <span className="text-xs font-medium text-gray-500">
                        ({chartSummary.rainyReadings} wet check-in
                        {chartSummary.rainyReadings === 1 ? '' : 's'})
                      </span>
                    </div>
                  </div>

                  {/* 2. SUN DURATION */}
                  <div className="bg-amber-50/60 border border-amber-100 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-amber-700/80 uppercase tracking-wider">
                        Sun Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-amber-600">
                        {chartSummary.hasDurationData
                          ? formatDuration(chartSummary.sunSeconds)
                          : `${chartSummary.sunnyReadings} reading${
                              chartSummary.sunnyReadings === 1 ? '' : 's'
                            }`}
                      </span>
                      <span className="text-xs font-medium text-gray-500">
                        ({chartSummary.sunnyReadings} dry check-in
                        {chartSummary.sunnyReadings === 1 ? '' : 's'})
                      </span>
                    </div>
                  </div>

                  {/* 3. FREQUENCY OF RAIN */}
                  <div className="bg-gray-50/90 border border-gray-100 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        Rain Frequency
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          chartSummary.latestIsRaining
                            ? 'bg-blue-100 text-[#3b4cb8]'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        Latest: {chartSummary.latestIsRaining ? 'Raining' : 'Sunny'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-gray-900">
                        {chartSummary.rainEpisodes}{' '}
                        {chartSummary.rainEpisodes === 1 ? 'shower' : 'showers'}
                      </span>
                      <span className="text-xs font-semibold text-[#3b4cb8]">
                        ({chartSummary.rainFrequencyPct}% of{' '}
                        {chartSummary.hasDurationData ? 'time' : 'readings'})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Interval Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-gray-500">
                  <div className="flex items-center space-x-4">
                    <span className="inline-flex items-center space-x-1.5 font-medium">
                      <span className="w-3 h-2.5 rounded-xs bg-[#3b4cb8]/25 border border-[#3b4cb8]" />
                      <span>Rain interval</span>
                    </span>
                    <span className="inline-flex items-center space-x-1.5 font-medium">
                      <span className="w-3 h-2.5 rounded-xs bg-[#f59e0b]/25 border border-[#f59e0b]" />
                      <span>Sunny interval</span>
                    </span>
                  </div>
                  <span>Hover any point to inspect exact interval duration</span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Window Low
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.min}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Window Avg
                  </span>
                  <span className="text-sm sm:text-base font-bold" style={{ color: graphColor }}>
                    {chartSummary.avg}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Window Peak
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.max}
                    {graphUnit}
                  </span>
                </div>
              </div>
            )}
          </>
        )}

        {/* Chart Canvas */}
        <div className="w-full h-64 sm:h-80 bg-gray-50/50 border border-gray-100 rounded-xl p-3 sm:p-4 flex items-center justify-center">
          {!isMounted || isSwitchingMetric ? (
            <span className="text-gray-400 text-sm font-medium">
              Loading {metricFilter.toLowerCase()} trends...
            </span>
          ) : filteredChartData.length === 0 ? (
            <span className="text-gray-400 text-sm font-medium">
              No {metricFilter.toLowerCase()} readings found in EnvParam.
            </span>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {metricFilter === 'Rain' ? (
                <ComposedChart
                  data={filteredChartData}
                  margin={{ top: 12, right: 16, left: 4, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="rainStateGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b4cb8" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#3b4cb8" stopOpacity={0.04} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />

                  {/* Shaded background bands highlighting alternating Rain vs. Sun intervals */}
                  {filteredChartData.map((point: any, idx: number) => {
                    if (!point.nextTime || point.time === point.nextTime) return null;
                    const isWet = point.value === 1;
                    return (
                      <ReferenceArea
                        key={`interval-band-${idx}`}
                        x1={point.time}
                        x2={point.nextTime}
                        fill={isWet ? '#3b4cb8' : '#f59e0b'}
                        fillOpacity={isWet ? 0.12 : 0.08}
                        ifOverflow="extendDomain"
                      />
                    );
                  })}

                  <ReferenceLine y={1} stroke="#c7d2fe" strokeDasharray="4 4" />
                  <ReferenceLine y={0} stroke="#fde68a" strokeDasharray="4 4" />
                  <XAxis
                    dataKey="time"
                    stroke="#9ca3af"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={graphDomain}
                    ticks={graphTicks}
                    padding={{ top: 22, bottom: 22 }}
                    stroke="#6b7280"
                    fontSize={11}
                    fontWeight={600}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={tickFormatter}
                    width={56}
                  />
                  <Tooltip content={renderCustomTooltip} />
                  <Area
                    type="stepAfter"
                    dataKey="value"
                    stroke="#3b4cb8"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#rainStateGradient)"
                    dot={(props: any) => {
                      const { cx, cy, payload, index } = props;
                      if (cx == null || cy == null) return <g key={`rain-empty-${index}`} />;
                      const isWet = payload?.value === 1;
                      return (
                        <circle
                          key={`rain-dot-${index}`}
                          cx={cx}
                          cy={cy}
                          r={isWet ? 5 : 4}
                          fill={isWet ? '#3b4cb8' : '#f59e0b'}
                          stroke="#ffffff"
                          strokeWidth={1.75}
                        />
                      );
                    }}
                    activeDot={{
                      r: 6,
                      fill: '#3b4cb8',
                      stroke: '#ffffff',
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              ) : (
                <AreaChart
                  data={filteredChartData}
                  margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="colorGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={graphColor} stopOpacity={0.28} />
                      <stop offset="95%" stopColor={graphColor} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                  <XAxis
                    dataKey="time"
                    stroke="#9ca3af"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={28}
                  />
                  <YAxis
                    domain={graphDomain}
                    ticks={graphTicks}
                    stroke="#9ca3af"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={tickFormatter}
                    width={46}
                  />
                  <Tooltip content={renderCustomTooltip} />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke={graphColor}
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#colorGradient)"
                    dot={
                      filteredChartData.length <= 15
                        ? { r: 3, fill: graphColor, strokeWidth: 0 }
                        : false
                    }
                    activeDot={{ r: 5, fill: graphColor, stroke: '#ffffff', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </main>
  );
}