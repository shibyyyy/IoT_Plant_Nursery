// app/dashboard/manual-controller/page.tsx
'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  logCareActivityAction,
  handleModeToggleAction,
  getGlobalManualStateAction,
  fetchTelemetryAction,
} from './actions';

type ParameterKey = 'Temperature' | 'Soil Moisture' | 'Sunlight' | 'Water Reservoir';
type TimelineKey = '15m' | '1h' | '6h' | '24h';
type StatusLevel = 'Safe' | 'Warning' | 'Danger';

const DEFAULT_PARAMETER: ParameterKey = 'Temperature';
const DEFAULT_TIMELINE: TimelineKey = '15m';

const PARAMETER_OPTIONS: { key: ParameterKey; label: string }[] = [
  { key: 'Temperature', label: 'Temperature' },
  { key: 'Soil Moisture', label: 'Soil Moisture' },
  { key: 'Sunlight', label: 'Sunlight' },
  { key: 'Water Reservoir', label: 'Water Tank' },
];

const TIMELINE_OPTIONS: TimelineKey[] = ['15m', '1h', '6h', '24h'];

const metricConfig: Record<
  ParameterKey,
  {
    unit: string;
    domain: [any, any];
    ticks?: number[];
    tickFormatter: (val: number) => string;
    safeText: string;
    dangerText: string;
    evaluateStatus: (val: number) => StatusLevel;
  }
> = {
  Temperature: {
    unit: '°C',
    domain: [
      (dataMin: number) => Math.floor(dataMin - 2),
      (dataMax: number) => Math.ceil(dataMax + 2),
    ],
    tickFormatter: (val: number) => `${val}°`,
    safeText: '22–28°C',
    dangerText: '> 32°C',
    evaluateStatus: (val: number) => {
      if (val >= 22 && val <= 28) return 'Safe';
      if (val > 32) return 'Danger';
      return 'Warning';
    },
  },
  'Soil Moisture': {
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    safeText: '50–70%',
    dangerText: '< 30% or > 80%',
    evaluateStatus: (val: number) => {
      if (val >= 50 && val <= 70) return 'Safe';
      if (val < 30 || val > 80) return 'Danger';
      return 'Warning';
    },
  },
  Sunlight: {
    unit: '',
    domain: [0, 1],
    ticks: [0, 1],
    tickFormatter: (val: number) => (val === 1 ? 'Exposed' : 'Shaded'),
    safeText: 'Shaded',
    dangerText: 'Exposed',
    evaluateStatus: (val: number) => (val > 0 ? 'Danger' : 'Safe'),
  },
  'Water Reservoir': {
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    safeText: '> 40%',
    dangerText: '< 30%',
    evaluateStatus: (val: number) => {
      if (val >= 40) return 'Safe';
      if (val < 30) return 'Danger';
      return 'Warning';
    },
  },
};

const STATUS_COLORS: Record<StatusLevel, string> = {
  Safe: '#22c55e',
  Warning: '#f59e0b',
  Danger: '#ef4444',
};

export default function ManualControllerPage() {
  const [isMounted, setIsMounted] = useState(false);
  const [isCheckingDevice, setIsCheckingDevice] = useState(true);
  const [hasConnectedDevice, setHasConnectedDevice] = useState(false);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);

  const [isManualControl, setIsManualControl] = useState(false);
  const [isLockedByOther, setIsLockedByOther] = useState(false);
  const [lockHolderName, setLockHolderName] = useState<string | null>(null);
  const [modeNotice, setModeNotice] = useState<string | null>(null);
  const [isTogglingMode, setIsTogglingMode] = useState(false);

  const [pumpState, setPumpState] = useState(false);
  const [pumpTimer, setPumpTimer] = useState(30);
  const [shadeState, setShadeState] = useState(false);

  const [selectedParameter, setSelectedParameter] = useState<ParameterKey>(DEFAULT_PARAMETER);
  const [selectedTimeline, setSelectedTimeline] = useState<TimelineKey>(DEFAULT_TIMELINE);
  const [chartHistory, setChartHistory] = useState<any[]>([]);
  const [isFetching, setIsFetching] = useState(true);
  const [isLivePaused, setIsLivePaused] = useState(false);

  const isFiltered =
    selectedParameter !== DEFAULT_PARAMETER || selectedTimeline !== DEFAULT_TIMELINE;

  const resetEquipmentUi = useCallback(() => {
    setPumpState(false);
    setShadeState(false);
  }, []);

  const syncGlobalManualState = useCallback(async () => {
    const res = await getGlobalManualStateAction();
    if (res.success) {
      if (res.isManualActive) {
        if (res.holderAccID && res.currentAccID && res.holderAccID === res.currentAccID) {
          setIsManualControl(true);
          setIsLockedByOther(false);
          setLockHolderName(null);
          setModeNotice(null);
        } else {
          setIsManualControl(false);
          setIsLockedByOther(true);
          setLockHolderName(res.holderUsername || 'Another user');
          resetEquipmentUi();
        }
      } else {
        setIsManualControl((prev) => {
          if (prev) resetEquipmentUi();
          return false;
        });
        setIsLockedByOther(false);
        setLockHolderName(null);
      }
    }
  }, [resetEquipmentUi]);

  useEffect(() => {
    setIsMounted(true);
    syncGlobalManualState();

    const intervalId = setInterval(() => {
      syncGlobalManualState();
    }, 3000);

    return () => clearInterval(intervalId);
  }, [syncGlobalManualState]);

  const handleTogglePump = async () => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice) return;
    const newState = !pumpState;
    setPumpState(newState);
    const res = await logCareActivityAction(`Water pump turned ${newState ? 'ON' : 'OFF'}`);
    if (!res.success) {
      if (res.error === 'Not authenticated') {
        setIsManualControl(false);
        resetEquipmentUi();
      } else if (res.error) {
        setModeNotice(res.error);
      }
    }
  };

  const handleAdjustTimer = async (amount: number) => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice) return;
    const nextTimer = pumpTimer + amount;
    if (nextTimer < 0 || nextTimer > 60 || nextTimer === pumpTimer) return;
    setPumpTimer(nextTimer);
    const res = await logCareActivityAction(`Water pump timer adjusted to ${nextTimer} seconds`);
    if (!res.success) {
      if (res.error === 'Not authenticated') {
        setIsManualControl(false);
        resetEquipmentUi();
      } else if (res.error) {
        setModeNotice(res.error);
      }
    }
  };

  const handleToggleShade = async () => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice) return;
    const newState = !shadeState;
    setShadeState(newState);
    const res = await logCareActivityAction(`Sun shade set to ${newState ? 'RUNNING' : 'CLOSED'}`);
    if (!res.success) {
      if (res.error === 'Not authenticated') {
        setIsManualControl(false);
        resetEquipmentUi();
      } else if (res.error) {
        setModeNotice(res.error);
      }
    }
  };

  const handleToggleMode = async () => {
    if (isLockedByOther || isTogglingMode || !hasConnectedDevice) return;

    setIsTogglingMode(true);
    setModeNotice(null);

    const newState = !isManualControl;
    const res = await handleModeToggleAction(newState);
    setIsTogglingMode(false);

    if (!res.success) {
      setModeNotice(res.error || 'Unable to switch control mode.');
      await syncGlobalManualState();
      return;
    }

    setIsManualControl(newState);
    if (!newState) {
      resetEquipmentUi();
    }
    await syncGlobalManualState();
  };

  const handleSelectParameter = (nextParam: ParameterKey) => {
    if (nextParam === selectedParameter) return;
    setIsFetching(true);
    setChartHistory([]);
    setSelectedParameter(nextParam);
    setIsLivePaused(true);
  };

  const handleSelectTimeline = (nextTimeline: TimelineKey) => {
    if (nextTimeline === selectedTimeline) return;
    setIsFetching(true);
    setSelectedTimeline(nextTimeline);
    setIsLivePaused(true);
  };

  const handleBackToLive = () => {
    if (selectedParameter !== DEFAULT_PARAMETER) {
      setChartHistory([]);
    }
    if (isFiltered) {
      setIsFetching(true);
    }
    setSelectedParameter(DEFAULT_PARAMETER);
    setSelectedTimeline(DEFAULT_TIMELINE);
    setIsLivePaused(false);
  };

  const loadTelemetry = useCallback(async () => {
    try {
      const res = await fetchTelemetryAction(selectedTimeline, selectedParameter);
      const connected = Boolean(res.hasConnectedDevice && res.activeDeviceId);
      setHasConnectedDevice(connected);
      setActiveDeviceId(res.activeDeviceId ?? null);

      if (connected && res.success) {
        setChartHistory(Array.isArray(res.chartHistory) ? res.chartHistory : []);
      } else {
        setChartHistory([]);
      }
    } catch (err) {
      console.error('Telemetry fetch error:', err);
    } finally {
      setIsFetching(false);
      setIsCheckingDevice(false);
    }
  }, [selectedTimeline, selectedParameter]);

  useEffect(() => {
    setIsFetching(true);
    loadTelemetry();

    if (isLivePaused) return;

    const intervalId = setInterval(loadTelemetry, 10000);
    return () => clearInterval(intervalId);
  }, [loadTelemetry, isLivePaused]);

  const activeConfig = metricConfig[selectedParameter];
  const {
    unit: graphUnit,
    domain: graphDomain,
    ticks: graphTicks,
    tickFormatter,
    safeText,
    dangerText,
    evaluateStatus,
  } = activeConfig;

  const normalizedChartData = useMemo(() => {
    return chartHistory
      .map((item) => {
        const numericVal = Number(item?.value);
        if (!Number.isFinite(numericVal)) return null;
        return {
          ...item,
          value:
            selectedParameter === 'Sunlight'
              ? numericVal > 0
                ? 1
                : 0
              : Number(numericVal.toFixed(1)),
        };
      })
      .filter(Boolean);
  }, [chartHistory, selectedParameter]);

  const { activeGraphColor, currentStatus, chartSummary } = useMemo(() => {
    if (normalizedChartData.length === 0) {
      return {
        activeGraphColor: STATUS_COLORS.Safe,
        currentStatus: null as StatusLevel | null,
        chartSummary: null,
      };
    }

    const latestVal = normalizedChartData[normalizedChartData.length - 1].value as number;
    const status = evaluateStatus(latestVal);
    const color = STATUS_COLORS[status];

    if (selectedParameter === 'Sunlight') {
      const exposedCount = normalizedChartData.filter((d: any) => d.value === 1).length;
      const shadedCount = normalizedChartData.length - exposedCount;
      const exposurePct = Math.round((exposedCount / normalizedChartData.length) * 100);
      return {
        activeGraphColor: color,
        currentStatus: status,
        chartSummary: {
          isSunlight: true as const,
          latestLabel: latestVal === 1 ? 'Exposed' : 'Shaded',
          shadedCount,
          exposedCount,
          exposurePct,
        },
      };
    }

    const values = normalizedChartData.map((d: any) => d.value as number);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = Number((values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(1));

    return {
      activeGraphColor: color,
      currentStatus: status,
      chartSummary: {
        isSunlight: false as const,
        latest: latestVal,
        min,
        avg,
        max,
      },
    };
  }, [normalizedChartData, selectedParameter, evaluateStatus]);

  const renderCustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || !payload.length) return null;
    const rawVal = Number(payload[0].value);
    const pointStatus = evaluateStatus(rawVal);
    const pointColor = STATUS_COLORS[pointStatus];
    const formattedValue =
      selectedParameter === 'Sunlight'
        ? rawVal === 1
          ? 'Exposed (1)'
          : 'Shaded (0)'
        : `${rawVal}${graphUnit}`;

    return (
      <div className="bg-white/95 backdrop-blur-sm border border-gray-200 rounded-xl px-3.5 py-2.5 shadow-lg text-xs space-y-1">
        <p className="text-gray-400 font-medium">{label}</p>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: pointColor }}
            />
            <span className="font-bold text-gray-900 text-sm">{formattedValue}</span>
          </div>
          <span
            className="text-[10px] font-bold px-2 py-0.5 rounded-full"
            style={{
              backgroundColor: `${pointColor}18`,
              color: pointColor,
            }}
          >
            {pointStatus}
          </span>
        </div>
      </div>
    );
  };

  if (!isMounted) return null;

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 bg-gray-50/30">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
          Manual controller
        </h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">
          Direct, precise control of your growing environment.
        </p>
      </div>

      {/* NO DEVICE CONNECTED FALLBACK */}
      {!isCheckingDevice && !hasConnectedDevice ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-2xl p-8 sm:p-14 text-center shadow-xs flex flex-col items-center justify-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 text-[#1da055] flex items-center justify-center">
            <svg
              className="w-7 h-7"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.14 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0"
              />
            </svg>
          </div>
          <div className="space-y-1.5 max-w-md">
            <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">
              No Device Connected
            </h2>
            <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
              There is currently no device connected, please connect your device to display data.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer"
          >
            <span>Connect Device</span>
          </Link>
        </div>
      ) : (
        <>
          {/* Mode Banner */}
          <div className="space-y-2">
            <div className="bg-[#f2f8eb] border border-[#dcedc8] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
              <div className="flex items-center space-x-3">
                <svg
                  className="w-5 h-5 text-green-700 shrink-0"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
                  />
                </svg>
                <span className="font-bold text-xs sm:text-sm text-gray-800">
                  {isLockedByOther
                    ? `${lockHolderName} is currently in manual control. Manual controls disabled.`
                    : isManualControl
                    ? "You're in manual control"
                    : "You're in automatic mode (Controls Disabled)"}
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-end space-x-3 border-t sm:border-t-0 pt-2 sm:pt-0 border-green-200">
                <span className="text-[10px] sm:text-xs font-extrabold text-gray-800 uppercase tracking-wider">
                  Automatic - Manual
                </span>
                <button
                  type="button"
                  onClick={handleToggleMode}
                  disabled={isLockedByOther || isTogglingMode}
                  className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none shrink-0 cursor-pointer ${
                    isLockedByOther || isTogglingMode
                      ? 'opacity-50 cursor-not-allowed bg-gray-300'
                      : isManualControl
                      ? 'bg-green-500'
                      : 'bg-gray-300'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                      isManualControl ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {modeNotice && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between">
                <span>{modeNotice}</span>
                <button
                  type="button"
                  onClick={() => setModeNotice(null)}
                  className="text-amber-700 hover:text-amber-950 font-bold ml-3 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </div>

          {/* Equipment Controls (2-column actuator grid) */}
          <div
            className={`transition-opacity duration-300 ${
              !isManualControl || isLockedByOther ? 'opacity-50 pointer-events-none select-none' : ''
            }`}
          >
            <h2 className="text-base sm:text-lg font-extrabold text-gray-900 mb-4">
              Equipment controls
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Water Pump Card */}
              <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44 transition-shadow hover:shadow-md">
                <div className="flex justify-between items-start">
                  <span className="font-bold text-gray-900 text-base sm:text-lg">Water pump</span>
                  <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                    <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                      {pumpState ? (
                        <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span>
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>
                      )}
                      {pumpState ? 'ON' : 'OFF'}
                    </span>
                    <div className="h-4 w-px bg-gray-200 mx-1"></div>
                    <button
                      type="button"
                      onClick={handleTogglePump}
                      disabled={!isManualControl || isLockedByOther}
                      className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none cursor-pointer ${
                        pumpState ? 'bg-green-500' : 'bg-gray-200'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                          pumpState ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex justify-between items-end mt-auto">
                  <span className="text-xl sm:text-2xl font-extrabold text-gray-900">0.5 L/min</span>
                  <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden h-9 sm:h-10 shadow-sm bg-white">
                    <button
                      type="button"
                      onClick={() => handleAdjustTimer(-5)}
                      disabled={!isManualControl || isLockedByOther}
                      className="px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-600 font-bold transition-colors cursor-pointer"
                    >
                      -
                    </button>
                    <span className="px-3 h-full flex items-center justify-center text-xs sm:text-sm font-bold text-gray-800 border-x border-gray-200 min-w-12.5">
                      {pumpTimer} s
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAdjustTimer(5)}
                      disabled={!isManualControl || isLockedByOther}
                      className="px-3 h-full bg-gray-50 hover:bg-gray-100 text-gray-600 font-bold transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Sun Shade Card */}
              <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between h-40 sm:h-44 transition-shadow hover:shadow-md">
                <div className="flex justify-between items-start">
                  <span className="font-bold text-gray-900 text-base sm:text-lg">Sun shade</span>
                  <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg">
                    <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                      {shadeState ? (
                        <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span>
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>
                      )}
                      {shadeState ? 'RUNNING' : 'CLOSED'}
                    </span>
                    <div className="h-4 w-px bg-gray-200 mx-1"></div>
                    <button
                      type="button"
                      onClick={handleToggleShade}
                      disabled={!isManualControl || isLockedByOther}
                      className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none cursor-pointer ${
                        shadeState ? 'bg-green-500' : 'bg-gray-200'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                          shadeState ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex justify-between items-end mt-auto">
                  <span className="text-xs sm:text-sm font-medium text-gray-500">Canopy Control</span>
                </div>
              </div>
            </div>
          </div>

          {/* ENVIRONMENT TELEMETRY CHART (15m / 1h / 6h / 24h) */}
          <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm mt-8 space-y-5">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base sm:text-lg font-extrabold text-gray-900">Environment</h2>

                  <button
                    type="button"
                    onClick={() => setIsLivePaused((prev) => !prev)}
                    title={
                      isLivePaused
                        ? 'Resume 10-second live updates on current view'
                        : 'Pause 10-second auto-sync'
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
                    <span>
                      {isLivePaused
                        ? isFiltered
                          ? 'Paused · Filter active'
                          : 'Paused'
                        : 'Live'}
                    </span>
                  </button>

                  {(isFiltered || isLivePaused) && (
                    <button
                      type="button"
                      onClick={handleBackToLive}
                      className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-900 text-white hover:bg-gray-800 transition-colors shadow-xs cursor-pointer"
                    >
                      <svg
                        className="w-3 h-3"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2.2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                      <span>{isFiltered ? 'Clear filter · Back to live' : 'Back to live'}</span>
                    </button>
                  )}

                  {currentStatus && !isFetching && (
                    <span
                      className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: `${activeGraphColor}18`,
                        color: activeGraphColor,
                      }}
                    >
                      Current: {currentStatus}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5"></span>
                    Safe: {safeText}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 mr-1.5"></span>
                    Danger: {dangerText}
                  </span>
                  <span className="text-gray-400 font-medium">
                    · {normalizedChartData.length} reading
                    {normalizedChartData.length === 1 ? '' : 's'}
                    {activeDeviceId ? ` · Device: ${activeDeviceId}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div
                  role="group"
                  aria-label="Environment parameter filter"
                  className="inline-flex flex-wrap bg-gray-100/90 p-1 rounded-xl gap-1"
                >
                  {PARAMETER_OPTIONS.map((param) => {
                    const isActive = selectedParameter === param.key;
                    return (
                      <button
                        key={param.key}
                        type="button"
                        onClick={() => handleSelectParameter(param.key)}
                        className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          isActive
                            ? 'bg-white text-gray-900 shadow-sm'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: activeGraphColor }}
                          />
                        )}
                        <span>{param.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="Telemetry timeframe filter"
                  className="inline-flex bg-gray-100/90 p-1 rounded-xl gap-1"
                >
                  {TIMELINE_OPTIONS.map((time) => (
                    <button
                      key={time}
                      type="button"
                      onClick={() => handleSelectTimeline(time)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                        selectedTimeline === time
                          ? 'bg-white text-gray-900 shadow-sm'
                          : 'text-gray-500 hover:text-gray-800'
                      }`}
                    >
                      {time}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Timeframe Summary Strip */}
            {!isFetching && chartSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
                {chartSummary.isSunlight ? (
                  <>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        Latest
                      </span>
                      <span
                        className="text-sm sm:text-base font-bold"
                        style={{ color: activeGraphColor }}
                      >
                        {chartSummary.latestLabel}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        Shaded Intervals
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.shadedCount}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        Exposed Intervals
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.exposedCount}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        Exposure Frequency ({selectedTimeline})
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.exposurePct}%
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        Latest
                      </span>
                      <span
                        className="text-sm sm:text-base font-bold"
                        style={{ color: activeGraphColor }}
                      >
                        {chartSummary.latest}
                        {graphUnit}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        {selectedTimeline} Low
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.min}
                        {graphUnit}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        {selectedTimeline} Avg
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.avg}
                        {graphUnit}
                      </span>
                    </div>
                    <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                        {selectedTimeline} Peak
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-800">
                        {chartSummary.max}
                        {graphUnit}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Chart Canvas */}
            <div className="w-full h-64 sm:h-80 bg-gray-50/50 border border-gray-100 rounded-xl p-3 sm:p-4 relative">
              {isFetching ? (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium">
                  Syncing {selectedParameter.toLowerCase()} telemetry...
                </div>
              ) : normalizedChartData.length === 0 ? (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium">
                  No {selectedParameter.toLowerCase()} telemetry recorded in the last{' '}
                  {selectedTimeline}.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  {selectedParameter === 'Sunlight' ? (
                    <BarChart
                      data={normalizedChartData}
                      margin={{ top: 12, right: 16, left: 4, bottom: 0 }}
                    >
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
                        width={54}
                      />
                      <Tooltip content={renderCustomTooltip} cursor={{ fill: '#f3f4f6' }} />
                      <Bar
                        dataKey="value"
                        fill={activeGraphColor}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={28}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  ) : (
                    <AreaChart
                      data={normalizedChartData}
                      margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="dynamicGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={activeGraphColor} stopOpacity={0.3} />
                          <stop offset="95%" stopColor={activeGraphColor} stopOpacity={0.02} />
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
                        stroke={activeGraphColor}
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#dynamicGradient)"
                        dot={
                          normalizedChartData.length <= 15
                            ? { r: 3, fill: activeGraphColor, strokeWidth: 0 }
                            : false
                        }
                        activeDot={{
                          r: 5,
                          fill: activeGraphColor,
                          stroke: '#ffffff',
                          strokeWidth: 2,
                        }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </>
      )}
    </main>
  );
}