// app/dashboard/page.tsx
'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { createClient } from '@supabase/supabase-js';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  BarChart,
  Bar,
  Cell,
  LabelList,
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
  getDescriptiveSunlight,
  getDescriptiveWaterLevel,
} from './SettingsContext';
import {
  fetchDashboardDataAction,
  fetchExportEnvDataAction,
  updatePlantNameAction,
  refreshSessionActivityAction,
  fetchRegisteredEsp32DevicesAction,
  getSavedEsp32LinkAction,
  connectEsp32DeviceAction,
  disconnectEsp32DeviceAction,
  type Esp32DeviceItem,
  type ExportEnvRow,
} from './actions';

type MetricKey = 'Temperature' | 'Soil Moisture' | 'Sunlight' | 'Water Tank';
type ExportRangeType = 'today' | 'week' | 'month' | 'custom';
type ExportMetricOption = 'ALL' | MetricKey;

interface ConditionTheme {
  label: string;
  bgClass: string;
  ringClass: string;
  hex: string;
}

const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ACTIVITY_PING_THROTTLE_MS = 30 * 1000;
const WIFIMANAGER_PORTAL_AP = 'Sproutly-Setup';
const WIFIMANAGER_PORTAL_IP = '192.168.4.1';
const REALTIME_DISCOVERY_CHANNEL = 'esp32-discovery';
const DEVICE_ID_REGEX = /^[A-Za-z0-9_-]{3,64}$/;

const METRIC_KEYS: MetricKey[] = ['Temperature', 'Soil Moisture', 'Sunlight', 'Water Tank'];

const clampFinite = (val: unknown, min: number, max: number, fallback: number): number => {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(Math.max(val, min), max);
};

const getTemperatureCondition = (val: number): ConditionTheme => {
  if (val < 22) {
    return {
      label: 'Cold',
      bgClass: 'bg-[#0284c7]',
      ringClass: 'ring-[#0284c7]/35',
      hex: '#0284c7',
    };
  }
  if (val <= 28) {
    return {
      label: 'Optimal',
      bgClass: 'bg-[#0d9488]',
      ringClass: 'ring-[#0d9488]/35',
      hex: '#0d9488',
    };
  }
  if (val <= 32) {
    return {
      label: 'Warm',
      bgClass: 'bg-[#ea580c]',
      ringClass: 'ring-[#ea580c]/35',
      hex: '#ea580c',
    };
  }
  return {
    label: 'Hot',
    bgClass: 'bg-[#dc2626]',
    ringClass: 'ring-[#dc2626]/35',
    hex: '#dc2626',
  };
};

const getSoilCondition = (val: number): ConditionTheme => {
  if (val < 30) {
    return {
      label: 'Dry',
      bgClass: 'bg-[#c26d1f]',
      ringClass: 'ring-[#c26d1f]/35',
      hex: '#c26d1f',
    };
  }
  if (val < 50) {
    return {
      label: 'Slightly Dry',
      bgClass: 'bg-[#ca8a04]',
      ringClass: 'ring-[#ca8a04]/35',
      hex: '#ca8a04',
    };
  }
  if (val <= 70) {
    return {
      label: 'Moist',
      bgClass: 'bg-[#15803d]',
      ringClass: 'ring-[#15803d]/35',
      hex: '#15803d',
    };
  }
  return {
    label: 'Saturated',
    bgClass: 'bg-[#0f766e]',
    ringClass: 'ring-[#0f766e]/35',
    hex: '#0f766e',
  };
};

const getSunlightCondition = (val: number): ConditionTheme => {
  if (val > 0) {
    return {
      label: 'Exposed',
      bgClass: 'bg-[#d97706]',
      ringClass: 'ring-[#d97706]/35',
      hex: '#d97706',
    };
  }
  return {
    label: 'Shaded',
    bgClass: 'bg-[#475569]',
    ringClass: 'ring-[#475569]/35',
    hex: '#475569',
  };
};

const getWaterTankCondition = (val: number): ConditionTheme => {
  if (val < 30) {
    return {
      label: 'Low Tank',
      bgClass: 'bg-[#dc2626]',
      ringClass: 'ring-[#dc2626]/35',
      hex: '#dc2626',
    };
  }
  if (val < 40) {
    return {
      label: 'Getting Low',
      bgClass: 'bg-[#d97706]',
      ringClass: 'ring-[#d97706]/35',
      hex: '#d97706',
    };
  }
  return {
    label: 'Full / Healthy',
    bgClass: 'bg-[#0369a1]',
    ringClass: 'ring-[#0369a1]/35',
    hex: '#0369a1',
  };
};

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
    getCondition: (val: number) => ConditionTheme;
  }
> = {
  Temperature: {
    color: '#0284c7',
    unit: '°C',
    domain: [
      (dataMin: number) => Math.floor(dataMin - 2),
      (dataMax: number) => Math.ceil(dataMax + 2),
    ],
    tickFormatter: (val: number) => `${val}°`,
    dataKey: 'temperature',
    getDescriptive: getDescriptiveTemperature,
    getCondition: getTemperatureCondition,
  },
  'Soil Moisture': {
    color: '#c26d1f',
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    dataKey: 'soil',
    getDescriptive: getDescriptiveSoilMoisture,
    getCondition: getSoilCondition,
  },
  Sunlight: {
    color: '#d97706',
    unit: 's',
    domain: [0, (dataMax: number) => Math.max(10, Math.ceil(dataMax * 1.15))],
    tickFormatter: (val: number) => (val <= 0 ? 'Shaded' : formatDuration(val)),
    dataKey: 'sunlight',
    getDescriptive: getDescriptiveSunlight,
    getCondition: getSunlightCondition,
  },
  'Water Tank': {
    color: '#0369a1',
    unit: '%',
    domain: [0, 100],
    ticks: [0, 25, 50, 75, 100],
    tickFormatter: (val: number) => `${val}%`,
    dataKey: 'water_lvl',
    getDescriptive: getDescriptiveWaterLevel,
    getCondition: getWaterTankCondition,
  },
};

function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0s';
  const wholeSeconds = Math.round(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

function formatLiveExposureDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0s';
  const wholeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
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

function formatDateInputLocal(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getLocalDayBoundsIso(dateStr: string): { fromIso: string; toIso: string } {
  const start = new Date(`${dateStr}T00:00:00.000`);
  const end = new Date(`${dateStr}T23:59:59.999`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    const now = new Date();
    const fallbackStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const fallbackEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { fromIso: fallbackStart.toISOString(), toIso: fallbackEnd.toISOString() };
  }
  return { fromIso: start.toISOString(), toIso: end.toISOString() };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function notifyDeviceChanged(device: Esp32DeviceItem | null) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sproutly:device-changed', { detail: device }));
  }
}

interface SingleAvgBarChartSpec {
  key: MetricKey;
  title: string;
  color: string;
  unit: string;
  peak: number;
  avg: number;
  scaleMax: number;
}

function buildSingleAvgBarChartSvg(spec: SingleAvgBarChartSpec): string {
  const width = 360;
  const height = 160;
  const padLeft = 48;
  const padRight = 20;
  const padTop = 24;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = spec.scaleMax > 0 ? spec.scaleMax : 1;
  const midVal = Number((maxVal / 2).toFixed(1));

  const formatAxisLabel = (num: number) => {
    const clean = Number.isInteger(num) ? String(num) : num.toFixed(1);
    return `${clean}${spec.unit}`;
  };

  const yGrid = [
    { ratio: 0, label: formatAxisLabel(0) },
    { ratio: 0.5, label: formatAxisLabel(midVal) },
    { ratio: 1, label: formatAxisLabel(maxVal) },
  ]
    .map((tick) => {
      const y = (padTop + plotH - tick.ratio * plotH).toFixed(1);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#e5e7eb" stroke-dasharray="3 3" />
        <text x="${padLeft - 6}" y="${Number(y) + 3.5}" text-anchor="end" font-size="9.5" fill="#6b7280" font-family="sans-serif">${escapeHtml(tick.label)}</text>
      `;
    })
    .join('');

  const clampedAvg = Math.max(0, Math.min(spec.avg, maxVal));
  const barH = (clampedAvg / maxVal) * plotH;
  const barW = Math.min(68, plotW * 0.36);
  const barX = padLeft + (plotW - barW) / 2;
  const barY = padTop + plotH - barH;
  const labelY = Math.max(padTop - 4, barY - 6);

  return `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;background:#ffffff;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;">
        <span style="font-size:11px;font-weight:800;color:#111827;">${escapeHtml(spec.title)}</span>
        <span style="font-size:10.5px;font-weight:700;color:${spec.color};background:#f3f4f6;padding:2px 7px;border-radius:999px;">
          Avg: ${escapeHtml(formatAxisLabel(spec.avg))} · Peak: ${escapeHtml(formatAxisLabel(spec.peak))}
        </span>
      </div>
      <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;background:#f9fafb;border-radius:8px;display:block;">
        ${yGrid}
        <rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(
          0,
          barH
        ).toFixed(1)}" rx="4" fill="${spec.color}" />
        <text x="${(barX + barW / 2).toFixed(1)}" y="${labelY.toFixed(
          1
        )}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${spec.color}" font-family="sans-serif">${escapeHtml(
          formatAxisLabel(spec.avg)
        )}</text>
        <text x="${(barX + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="9.5" fill="#6b7280" font-family="sans-serif">Average</text>
      </svg>
    </div>
  `;
}

function buildPrintableChartSvg(specs: SingleAvgBarChartSpec[]): string {
  if (specs.length === 0) return '';
  return `
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;">
      ${specs.map((spec) => buildSingleAvgBarChartSvg(spec)).join('')}
    </div>
  `;
}

async function probeWiFiManagerPortal(portalIp = WIFIMANAGER_PORTAL_IP): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'https:') return false;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 1500);

  try {
    await fetch(`http://${portalIp}/`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export default function DashboardPage() {
  const { readingStyle } = useSettings();

  const [isMounted, setIsMounted] = useState(false);
  const [loadingDb, setLoadingDb] = useState(true);
  const [isSwitchingMetric, setIsSwitchingMetric] = useState(false);
  const [showExpiredPopup, setShowExpiredPopup] = useState(false);

  const [username, setUsername] = useState('Loading...');
  const [nurseryName, setNurseryName] = useState('Letsugas');
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [activeDeviceName, setActiveDeviceName] = useState<string | null>(null);
  const [hasConnectedDevice, setHasConnectedDevice] = useState<boolean>(false);

  const [latestStats, setLatestStats] = useState<{
    temperature: number;
    soil: number;
    sunlight: number;
    water_lvl: number;
    plant: string;
    created_at?: string | null;
    sunlight_duration?: number | null;
  }>({
    temperature: 0,
    soil: 0,
    sunlight: 0,
    water_lvl: 0,
    plant: 'Letsugas',
    created_at: null,
    sunlight_duration: null,
  });

  const [liveSunlightSeconds, setLiveSunlightSeconds] = useState<number>(0);

  const [chartHistory, setChartHistory] = useState<any[]>([]);
  const [metricFilter, setMetricFilter] = useState<MetricKey>('Temperature');
  const [todayDateStr, setTodayDateStr] = useState<string>(() => formatDateInputLocal(new Date()));
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDateInputLocal(new Date()));
  const isViewingToday = selectedDate === todayDateStr;
  const [isLivePaused, setIsLivePaused] = useState(false);

  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState('Letsugas');

  // ESP32 Live Discovery & Device Entity Linking States
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [isLinkingDevice, setIsLinkingDevice] = useState(false);
  const [hasCompletedInitialScan, setHasCompletedInitialScan] = useState(false);
  const [realtimeDevices, setRealtimeDevices] = useState<Esp32DeviceItem[]>([]);
  const [portalDevices, setPortalDevices] = useState<Esp32DeviceItem[]>([]);
  const [savedLinkedDevice, setSavedLinkedDevice] = useState<Esp32DeviceItem | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [outdoorWifiSsid, setOutdoorWifiSsid] = useState<string>('');
  const [connectFeedback, setConnectFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);

  // Export PDF Modal States
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportRangeType, setExportRangeType] = useState<ExportRangeType>('today');
  const [exportStartDate, setExportStartDate] = useState<string>(() =>
    formatDateInputLocal(new Date())
  );
  const [exportEndDate, setExportEndDate] = useState<string>(() =>
    formatDateInputLocal(new Date())
  );
  const [exportMetric, setExportMetric] = useState<ExportMetricOption>('ALL');
  const [exportRows, setExportRows] = useState<ExportEnvRow[]>([]);
  const [isLoadingExport, setIsLoadingExport] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const isFetchingRef = useRef(false);
  const isSessionExpiredRef = useRef(false);
  const lastUserActivityRef = useRef<number>(Date.now());
  const lastActivityPingRef = useRef<number>(Date.now());
  const activeDeviceIdRef = useRef<string | null>(activeDeviceId);
  const liveTelemetryDeviceIdRef = useRef<string | null>(null);
  const isLivePausedRef = useRef(isLivePaused);
  const confirmedLiveDeviceIdRef = useRef<string | null>(null);
  const isAutoDisconnectingRef = useRef(false);
  const connectionEpochRef = useRef(0);
  const hasCompletedInitialScanRef = useRef(false);
  const sunlightExposureStartMsRef = useRef<number | null>(null);
  const liveSunlightSecondsRef = useRef<number>(0);
  const latestSunlightStateRef = useRef<number>(0);
  const lastSavedEnvCreatedAtMsRef = useRef<number | null>(null);
  const selectedDateRef = useRef<string>(selectedDate);
  const chartRequestIdRef = useRef<number>(0);

  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);

  useEffect(() => {
    liveSunlightSecondsRef.current = liveSunlightSeconds;
  }, [liveSunlightSeconds]);

  useEffect(() => {
    latestSunlightStateRef.current = latestStats.sunlight;
  }, [latestStats.sunlight]);

  const resetLiveSunlightAfterSave = useCallback((isCurrentlyExposed: boolean) => {
    liveSunlightSecondsRef.current = 0;
    setLiveSunlightSeconds(0);
    sunlightExposureStartMsRef.current = isCurrentlyExposed ? Date.now() : null;
  }, []);

  useEffect(() => {
    activeDeviceIdRef.current = activeDeviceId;
    if (!activeDeviceId) {
      liveTelemetryDeviceIdRef.current = null;
      sunlightExposureStartMsRef.current = null;
      liveSunlightSecondsRef.current = 0;
      lastSavedEnvCreatedAtMsRef.current = null;
      setLiveSunlightSeconds(0);
    }
  }, [activeDeviceId]);

  useEffect(() => {
    isLivePausedRef.current = isLivePaused;
  }, [isLivePaused]);

  const availableDevices = useMemo(() => {
    const merged = new Map<string, Esp32DeviceItem>();
    for (const d of realtimeDevices) {
      merged.set(d.deviceId, d);
    }
    for (const d of portalDevices) {
      if (!merged.has(d.deviceId)) {
        merged.set(d.deviceId, d);
      }
    }
    return Array.from(merged.values());
  }, [realtimeDevices, portalDevices]);

  const isLinkedDeviceLive = useMemo(() => {
    if (!savedLinkedDevice) return false;
    return availableDevices.some((d) => d.deviceId === savedLinkedDevice.deviceId);
  }, [savedLinkedDevice, availableDevices]);

  const isDisconnected = isMounted && !loadingDb && !hasConnectedDevice;

  // Ticks accumulated seconds every 1s while exposed; pauses on shade and resets only after saving to the database
  useEffect(() => {
    if (!isMounted || !hasConnectedDevice) {
      sunlightExposureStartMsRef.current = null;
      liveSunlightSecondsRef.current = 0;
      setLiveSunlightSeconds(0);
      return;
    }

    if (latestStats.sunlight <= 0) {
      if (sunlightExposureStartMsRef.current !== null) {
        const elapsedSec = Math.max(
          0,
          Math.floor((Date.now() - sunlightExposureStartMsRef.current) / 1000)
        );
        const preservedSec = Math.max(liveSunlightSecondsRef.current, elapsedSec);
        liveSunlightSecondsRef.current = preservedSec;
        setLiveSunlightSeconds(preservedSec);
        sunlightExposureStartMsRef.current = null;
      }
      return;
    }

    if (sunlightExposureStartMsRef.current === null) {
      sunlightExposureStartMsRef.current = Date.now() - liveSunlightSecondsRef.current * 1000;
    }

    const updateElapsed = () => {
      if (sunlightExposureStartMsRef.current === null) {
        return;
      }
      const elapsedSec = Math.max(
        0,
        Math.floor((Date.now() - sunlightExposureStartMsRef.current) / 1000)
      );
      liveSunlightSecondsRef.current = elapsedSec;
      setLiveSunlightSeconds(elapsedSec);
    };

    updateElapsed();
    const tickInterval = window.setInterval(updateElapsed, 1000);

    return () => {
      window.clearInterval(tickInterval);
    };
  }, [isMounted, hasConnectedDevice, latestStats.sunlight]);

  const loadData = useCallback(
    async (force = false) => {
      if ((isFetchingRef.current && !force) || isSessionExpiredRef.current) return;
      isFetchingRef.current = true;
      const requestEpoch = connectionEpochRef.current;
      const requestId = ++chartRequestIdRef.current;

      try {
        const { fromIso, toIso } = getLocalDayBoundsIso(selectedDate);
        const res = await fetchDashboardDataAction(metricFilter, selectedDate, fromIso, toIso);
        if (
          requestEpoch !== connectionEpochRef.current ||
          requestId !== chartRequestIdRef.current ||
          isAutoDisconnectingRef.current
        ) {
          return;
        }

        if (res.success) {
          const connected = Boolean(res.hasConnectedDevice && res.activeDeviceId);
          setUsername(res.username);
          setHasConnectedDevice(connected);
          setActiveDeviceId(res.activeDeviceId ?? null);
          setActiveDeviceName(res.activeDeviceName ?? null);
          if (!connected) {
            liveTelemetryDeviceIdRef.current = null;
            sunlightExposureStartMsRef.current = null;
            liveSunlightSecondsRef.current = 0;
            lastSavedEnvCreatedAtMsRef.current = null;
            setLiveSunlightSeconds(0);
            setSavedLinkedDevice(null);
            notifyDeviceChanged(null);
            setLatestStats(res.latestStats);
          } else {
            const parsedCreatedAtMs = res.latestStats.created_at
              ? Date.parse(res.latestStats.created_at)
              : NaN;
            const hasValidCreatedAtMs = Number.isFinite(parsedCreatedAtMs);
            const hasNewSavedRow =
              lastSavedEnvCreatedAtMsRef.current !== null &&
              hasValidCreatedAtMs &&
              parsedCreatedAtMs > lastSavedEnvCreatedAtMsRef.current;

            if (hasValidCreatedAtMs) {
              lastSavedEnvCreatedAtMsRef.current =
                lastSavedEnvCreatedAtMsRef.current === null
                  ? parsedCreatedAtMs
                  : Math.max(lastSavedEnvCreatedAtMsRef.current, parsedCreatedAtMs);
            } else if (lastSavedEnvCreatedAtMsRef.current === null) {
              lastSavedEnvCreatedAtMsRef.current = 0;
            }

            if (hasNewSavedRow) {
              resetLiveSunlightAfterSave(latestSunlightStateRef.current > 0);
            }

            const hasLiveCardStream =
              liveTelemetryDeviceIdRef.current === res.activeDeviceId;

            setLatestStats((prev) =>
              hasLiveCardStream
                ? {
                    ...prev,
                    plant: res.latestStats.plant,
                    created_at: res.latestStats.created_at,
                    sunlight_duration: res.latestStats.sunlight_duration,
                  }
                : res.latestStats
            );
          }
          setNurseryName(res.latestStats.plant || 'Letsugas');
          setChartHistory(Array.isArray(res.chartHistory) ? res.chartHistory : []);
        }
      } catch (err) {
        console.error('Dashboard fetch error:', err);
      } finally {
        if (requestId === chartRequestIdRef.current) {
          setLoadingDb(false);
          setIsSwitchingMetric(false);
          isFetchingRef.current = false;
        }
      }
    },
    [metricFilter, selectedDate, resetLiveSunlightAfterSave]
  );

  const handleSelectMetric = (nextMetric: MetricKey) => {
    if (nextMetric === metricFilter) return;
    if (hasConnectedDevice) {
      setIsSwitchingMetric(true);
    }
    setMetricFilter(nextMetric);
  };

  const handleDateChange = (nextDate: string) => {
    const latestToday = formatDateInputLocal(new Date());
    setTodayDateStr(latestToday);
    const resolvedDate = !nextDate || nextDate > latestToday ? latestToday : nextDate;
    if (resolvedDate === selectedDate) return;
    if (hasConnectedDevice) {
      setIsSwitchingMetric(true);
    }
    setSelectedDate(resolvedDate);
  };

  // Subscribe to Realtime Presence & Broadcast for live ESP32 device discovery + live 4 cards
  // (Browser no longer subscribes to EnvParam postgres_changes; chart updates via server action polling)
  useEffect(() => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      '';

    if (!supabaseUrl || !supabaseKey) return;

    const browserSupabase = createClient(supabaseUrl, supabaseKey);
    const channel = browserSupabase.channel(REALTIME_DISCOVERY_CHANNEL, {
      config: {
        broadcast: { ack: false, self: false },
      },
    });

    let presenceUnits: Esp32DeviceItem[] = [];
    const broadcastUnits = new Map<string, { item: Esp32DeviceItem; expiresAt: number }>();

    const publishMergedLiveUnits = () => {
      const now = Date.now();
      const merged = new Map<string, Esp32DeviceItem>();

      for (const unit of presenceUnits) {
        merged.set(unit.deviceId, unit);
      }
      for (const [id, entry] of broadcastUnits.entries()) {
        if (entry.expiresAt > now) {
          merged.set(id, entry.item);
        } else {
          broadcastUnits.delete(id);
        }
      }

      setRealtimeDevices(Array.from(merged.values()));
    };

    const syncPresenceState = () => {
      const state = channel.presenceState<Record<string, any>>();
      const nextPresenceUnits: Esp32DeviceItem[] = [];

      Object.entries(state).forEach(([presenceKey, entries]) => {
        const latest =
          Array.isArray(entries) && entries.length > 0 ? entries[entries.length - 1] : null;
        if (!latest) return;

        const deviceId = String(latest.deviceId || presenceKey || '').trim();
        if (!deviceId || !DEVICE_ID_REGEX.test(deviceId)) return;

        const rawName = typeof latest.name === 'string' ? latest.name.trim() : '';
        const rawApSsid = typeof latest.apSsid === 'string' ? latest.apSsid.trim() : '';
        const rawPortalIp = typeof latest.portalIp === 'string' ? latest.portalIp.trim() : '';
        const rawWifiSsid = typeof latest.wifiSsid === 'string' ? latest.wifiSsid.trim() : '';

        nextPresenceUnits.push({
          deviceId,
          name: (rawName || `Sproutly Outdoor ESP32 (${deviceId})`).slice(0, 80),
          apSsid: (rawApSsid || WIFIMANAGER_PORTAL_AP).slice(0, 64),
          portalIp: (rawPortalIp || WIFIMANAGER_PORTAL_IP).slice(0, 15),
          wifiSsid: rawWifiSsid ? rawWifiSsid.slice(0, 64) : null,
          status: 'Online',
          lastSeen: new Date().toISOString(),
          source: 'realtime-presence',
        });
      });

      presenceUnits = nextPresenceUnits;
      publishMergedLiveUnits();
    };

    const markBroadcastDeviceOnline = (payload: any) => {
      const deviceId = String(payload?.deviceId || '').trim();
      if (!deviceId || !DEVICE_ID_REGEX.test(deviceId)) return;

      const rawName = typeof payload?.name === 'string' ? payload.name.trim() : '';
      const rawApSsid = typeof payload?.apSsid === 'string' ? payload.apSsid.trim() : '';
      const rawPortalIp = typeof payload?.portalIp === 'string' ? payload.portalIp.trim() : '';
      const rawWifiSsid = typeof payload?.wifiSsid === 'string' ? payload.wifiSsid.trim() : '';

      broadcastUnits.set(deviceId, {
        item: {
          deviceId,
          name: (rawName || 'Sproutly Outdoor ESP32').slice(0, 80),
          apSsid: (rawApSsid || WIFIMANAGER_PORTAL_AP).slice(0, 64),
          portalIp: (rawPortalIp || WIFIMANAGER_PORTAL_IP).slice(0, 15),
          wifiSsid: rawWifiSsid ? rawWifiSsid.slice(0, 64) : null,
          status: 'Online',
          lastSeen: new Date().toISOString(),
          source: 'realtime-presence',
        },
        expiresAt: Date.now() + 30000,
      });

      publishMergedLiveUnits();
    };

    channel
      .on('presence', { event: 'sync' }, syncPresenceState)
      .on('presence', { event: 'join' }, syncPresenceState)
      .on('presence', { event: 'leave' }, syncPresenceState)
      .on('broadcast', { event: 'battery-live' }, ({ payload }) => {
        markBroadcastDeviceOnline(payload);
      })
      .on('broadcast', { event: 'sensor-live' }, ({ payload }) => {
        markBroadcastDeviceOnline(payload);

        const currentActiveId = activeDeviceIdRef.current;
        if (!payload || !currentActiveId) return;
        if (String(payload.deviceId || '').trim() !== currentActiveId) return;

        liveTelemetryDeviceIdRef.current = currentActiveId;

        const prevSunlight = latestSunlightStateRef.current;
        const nextSunlight = clampFinite(payload.sunlight, 0, 10000, prevSunlight);
        const hasIncomingDuration =
          typeof payload.sunlight_duration === 'number' &&
          Number.isFinite(payload.sunlight_duration) &&
          payload.sunlight_duration > 0;
        const incomingDurationSec = hasIncomingDuration
          ? Math.floor(Math.min(payload.sunlight_duration, 86400))
          : 0;
        const wasExposed = prevSunlight > 0 || sunlightExposureStartMsRef.current !== null;
        const isNowExposed = nextSunlight > 0;
        latestSunlightStateRef.current = nextSunlight;

        if (isNowExposed) {
          if (hasIncomingDuration) {
            sunlightExposureStartMsRef.current = Date.now() - incomingDurationSec * 1000;
            liveSunlightSecondsRef.current = incomingDurationSec;
            setLiveSunlightSeconds(incomingDurationSec);
          } else if (!wasExposed) {
            sunlightExposureStartMsRef.current =
              Date.now() - liveSunlightSecondsRef.current * 1000;
          }
        } else {
          // Pause and keep displaying accumulated seconds on shade; reset only after DB save
          if (sunlightExposureStartMsRef.current !== null) {
            const elapsedSec = Math.max(
              0,
              Math.floor((Date.now() - sunlightExposureStartMsRef.current) / 1000)
            );
            const preservedSec = Math.max(liveSunlightSecondsRef.current, elapsedSec);
            liveSunlightSecondsRef.current = preservedSec;
            setLiveSunlightSeconds(preservedSec);
            sunlightExposureStartMsRef.current = null;
          }
          if (hasIncomingDuration) {
            liveSunlightSecondsRef.current = incomingDurationSec;
            setLiveSunlightSeconds(incomingDurationSec);
          }
        }

        setLatestStats((prev) => ({
          ...prev,
          temperature: clampFinite(payload.temperature, -20, 80, prev.temperature),
          soil: clampFinite(payload.soil, 0, 100, prev.soil),
          sunlight: nextSunlight,
          water_lvl: clampFinite(payload.water_lvl, 0, 100, prev.water_lvl),
        }));
      })
      .subscribe();

    const pruneTimer = window.setInterval(publishMergedLiveUnits, 1000);

    return () => {
      window.clearInterval(pruneTimer);
      browserSupabase.removeChannel(channel);
    };
  }, []);

  const scanLocalWiFiManagerPortal = useCallback(async (preserveSelection = false) => {
    const scanEpoch = connectionEpochRef.current;
    const isInitialScan = !hasCompletedInitialScanRef.current;
    setIsLoadingDevices(true);

    try {
      const [savedRes, registeredDevices, isPortalReachable] = await Promise.all([
        isInitialScan
          ? getSavedEsp32LinkAction()
          : Promise.resolve({ success: false as const, savedDevice: null }),
        fetchRegisteredEsp32DevicesAction(),
        probeWiFiManagerPortal(WIFIMANAGER_PORTAL_IP),
      ]);

      if (scanEpoch !== connectionEpochRef.current) return;

      if (isInitialScan && savedRes.success) {
        setSavedLinkedDevice(savedRes.savedDevice || null);
      }

      const liveRegisteredDevices = registeredDevices.filter((d) => d.status === 'Online');
      const detectedPortals: Esp32DeviceItem[] = [...liveRegisteredDevices];

      if (isPortalReachable) {
        detectedPortals.push({
          deviceId: 'ESP32-WIFIMANAGER-AP',
          name: 'Sproutly WiFiManager Captive Portal',
          apSsid: WIFIMANAGER_PORTAL_AP,
          portalIp: WIFIMANAGER_PORTAL_IP,
          wifiSsid: null,
          status: 'Captive Portal Active',
          lastSeen: new Date().toISOString(),
          source: 'wifimanager-portal',
        });
      }

      setPortalDevices(detectedPortals);

      if (!preserveSelection) {
        const firstTarget = detectedPortals[0] || null;
        if (firstTarget) {
          setSelectedDeviceId(firstTarget.deviceId);
          setOutdoorWifiSsid(firstTarget.wifiSsid || '');
        } else {
          setSelectedDeviceId('');
          setOutdoorWifiSsid('');
        }
      }
    } catch (err) {
      console.error('Error scanning WiFiManager portal:', err);
      setPortalDevices([]);
    } finally {
      setIsLoadingDevices(false);
      if (isInitialScan) {
        hasCompletedInitialScanRef.current = true;
        setHasCompletedInitialScan(true);
      }
    }
  }, []);

  useEffect(() => {
    scanLocalWiFiManagerPortal(false);
  }, [scanLocalWiFiManagerPortal]);

  useEffect(() => {
    if (availableDevices.length === 0) {
      setSelectedDeviceId('');
      return;
    }
    if (!availableDevices.some((d) => d.deviceId === selectedDeviceId)) {
      const preferred =
        (savedLinkedDevice &&
          availableDevices.find((d) => d.deviceId === savedLinkedDevice.deviceId)) ||
        availableDevices[0];
      setSelectedDeviceId(preferred.deviceId);
      setOutdoorWifiSsid(preferred.wifiSsid || '');
    }
  }, [availableDevices, savedLinkedDevice, selectedDeviceId]);

  useEffect(() => {
    if (!isConnectModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsConnectModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isConnectModalOpen]);

  const handleOpenConnectModal = () => {
    setConnectFeedback(null);
    setIsConnectModalOpen(true);
    scanLocalWiFiManagerPortal(false);
  };

  const handleSelectEsp32Item = (device: Esp32DeviceItem) => {
    setSelectedDeviceId(device.deviceId);
    setOutdoorWifiSsid(device.wifiSsid || '');
    setConnectFeedback(null);
  };

  const handleConnectSelectedDevice = async () => {
    const targetDevice = availableDevices.find((d) => d.deviceId === selectedDeviceId);
    if (!targetDevice) return;

    connectionEpochRef.current += 1;
    liveTelemetryDeviceIdRef.current = null;
    sunlightExposureStartMsRef.current = null;
    liveSunlightSecondsRef.current = 0;
    lastSavedEnvCreatedAtMsRef.current = null;
    setLiveSunlightSeconds(0);
    setIsLinkingDevice(true);
    setConnectFeedback(null);
    setOfflineNotice(null);

    try {
      const res = await connectEsp32DeviceAction({
        deviceId: targetDevice.deviceId,
        name: targetDevice.name,
        apSsid: targetDevice.apSsid,
        portalIp: targetDevice.portalIp,
        wifiSsid: outdoorWifiSsid.trim() || targetDevice.wifiSsid || undefined,
        source: targetDevice.source,
      });

      if (res.success && res.connectedDevice) {
        setSavedLinkedDevice(res.connectedDevice);
        setActiveDeviceId(res.connectedDevice.deviceId);
        setActiveDeviceName(res.connectedDevice.name);
        setHasConnectedDevice(true);
        notifyDeviceChanged(res.connectedDevice);
        setIsSwitchingMetric(true);
        await loadData(true);
        setConnectFeedback({
          type: 'success',
          text: `Connected to ${res.connectedDevice.name} (${res.connectedDevice.deviceId}).`,
        });
      } else {
        setConnectFeedback({
          type: 'error',
          text: res.error || 'Unable to link ESP32 device.',
        });
      }
    } catch {
      setConnectFeedback({
        type: 'error',
        text: 'Unexpected error while linking ESP32 device.',
      });
    } finally {
      setIsLinkingDevice(false);
    }
  };

  const handleDisconnectEsp32 = async () => {
    connectionEpochRef.current += 1;
    liveTelemetryDeviceIdRef.current = null;
    sunlightExposureStartMsRef.current = null;
    liveSunlightSecondsRef.current = 0;
    lastSavedEnvCreatedAtMsRef.current = null;
    setLiveSunlightSeconds(0);
    setIsLinkingDevice(true);
    setConnectFeedback(null);

    notifyDeviceChanged(null);
    confirmedLiveDeviceIdRef.current = null;
    setSavedLinkedDevice(null);
    setActiveDeviceId(null);
    setActiveDeviceName(null);
    setHasConnectedDevice(false);
    setSelectedDeviceId('');
    setOutdoorWifiSsid('');
    setChartHistory([]);
    setLatestStats({
      temperature: 0,
      soil: 0,
      sunlight: 0,
      water_lvl: 0,
      plant: 'Letsugas',
      created_at: null,
      sunlight_duration: null,
    });

    try {
      const res = await disconnectEsp32DeviceAction();
      await loadData(true);
      if (res.success) {
        setConnectFeedback({
          type: 'success',
          text: 'Device disconnected.',
        });
      }
    } finally {
      setIsLinkingDevice(false);
    }
  };

  const performAutoDisconnect = useCallback(
    async (device: Esp32DeviceItem) => {
      if (isAutoDisconnectingRef.current) return;
      isAutoDisconnectingRef.current = true;
      connectionEpochRef.current += 1;
      liveTelemetryDeviceIdRef.current = null;
      sunlightExposureStartMsRef.current = null;
      liveSunlightSecondsRef.current = 0;
      lastSavedEnvCreatedAtMsRef.current = null;
      setLiveSunlightSeconds(0);
      setIsLinkingDevice(true);

      const message = `${device.name} (${device.deviceId}) went offline and was automatically disconnected.`;

      notifyDeviceChanged(null);
      confirmedLiveDeviceIdRef.current = null;
      setSavedLinkedDevice(null);
      setActiveDeviceId(null);
      setActiveDeviceName(null);
      setHasConnectedDevice(false);
      setSelectedDeviceId('');
      setOutdoorWifiSsid('');
      setChartHistory([]);
      setLatestStats({
        temperature: 0,
        soil: 0,
        sunlight: 0,
        water_lvl: 0,
        plant: 'Letsugas',
        created_at: null,
        sunlight_duration: null,
      });
      setConnectFeedback({ type: 'error', text: message });
      setOfflineNotice(message);

      try {
        await disconnectEsp32DeviceAction();
      } catch {
        // Continue clearing local state even if the server cookie call fails
      } finally {
        isAutoDisconnectingRef.current = false;
        await loadData(true);
        setIsLinkingDevice(false);
      }
    },
    [loadData]
  );

  useEffect(() => {
    if (!savedLinkedDevice) {
      confirmedLiveDeviceIdRef.current = null;
      return;
    }

    if (isLinkedDeviceLive) {
      confirmedLiveDeviceIdRef.current = savedLinkedDevice.deviceId;
      setOfflineNotice(null);
      return;
    }

    if (!hasCompletedInitialScan) return;

    const disconnectGraceMs =
      confirmedLiveDeviceIdRef.current === savedLinkedDevice.deviceId ? 20000 : 10000;

    const disconnectTimer = window.setTimeout(() => {
      performAutoDisconnect(savedLinkedDevice);
    }, disconnectGraceMs);

    return () => {
      window.clearTimeout(disconnectTimer);
    };
  }, [savedLinkedDevice, isLinkedDeviceLive, hasCompletedInitialScan, performAutoDisconnect]);

  const loadExportPreview = useCallback(
    async (rangeType: ExportRangeType, start: string, end: string) => {
      setIsLoadingExport(true);
      setExportError(null);
      try {
        const res = await fetchExportEnvDataAction({
          rangeType,
          startDate: start,
          endDate: end,
        });
        if (res.success) {
          setExportRows(res.rows);
        } else {
          setExportRows([]);
          setExportError(res.error || 'Failed to load data.');
        }
      } catch {
        setExportRows([]);
        setExportError('Unexpected error loading EnvParam data.');
      } finally {
        setIsLoadingExport(false);
      }
    },
    []
  );

  const handleStartDateChange = (nextStart: string) => {
    const clampedStart = nextStart > todayDateStr ? todayDateStr : nextStart;
    setExportRangeType('custom');
    setExportStartDate(clampedStart);
    if (exportEndDate && clampedStart > exportEndDate) {
      setExportEndDate(clampedStart);
    }
  };

  const handleEndDateChange = (nextEnd: string) => {
    const clampedEnd = nextEnd > todayDateStr ? todayDateStr : nextEnd;
    setExportRangeType('custom');
    setExportEndDate(clampedEnd);
    if (exportStartDate && clampedEnd < exportStartDate) {
      setExportStartDate(clampedEnd);
    }
  };

  const handleSelectExportPreset = (preset: 'today' | 'week' | 'month') => {
    const now = new Date();
    const endStr = formatDateInputLocal(now);
    const startObj =
      preset === 'today'
        ? now
        : preset === 'week'
        ? new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startStr = formatDateInputLocal(startObj);

    setExportRangeType(preset);
    setExportStartDate(startStr);
    setExportEndDate(endStr);
    loadExportPreview(preset, startStr, endStr);
  };

  const handleOpenExportModal = () => {
    if (!hasConnectedDevice) return;
    const now = new Date();
    const todayStr = formatDateInputLocal(now);
    setExportRangeType('today');
    setExportStartDate(todayStr);
    setExportEndDate(todayStr);
    setExportMetric('ALL');
    setIsExportModalOpen(true);
    loadExportPreview('today', todayStr, todayStr);
  };

  const exportAnalytics = useMemo(() => {
    if (exportRows.length === 0) return null;

    const calcStats = (vals: number[]) => {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      return {
        min: Number(min.toFixed(1)),
        avg: Number(avg.toFixed(1)),
        max: Number(max.toFixed(1)),
      };
    };

    const tempStats = calcStats(exportRows.map((r) => Number(r.temperature) || 0));
    const soilStats = calcStats(exportRows.map((r) => Number(r.soil) || 0));
    const waterStats = calcStats(exportRows.map((r) => Number(r.water_lvl) || 0));
    const exposedRows = exportRows.filter((r) => Number(r.sunlight) > 0);
    const exposedCount = exposedRows.length;
    const sunlightDurationSec = exposedRows.reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.sunlight) || 0)),
      0
    );
    const sunlightAvgSec =
      exposedCount > 0 ? Number((sunlightDurationSec / exposedCount).toFixed(1)) : 0;
    const sunlightPeakSec =
      exposedCount > 0 ? Math.max(...exposedRows.map((r) => Number(r.sunlight) || 0)) : 0;

    const allBarCharts: SingleAvgBarChartSpec[] = [
      {
        key: 'Temperature',
        title: 'Temperature Average',
        color: '#0284c7',
        unit: '°C',
        peak: tempStats.max,
        avg: tempStats.avg,
        scaleMax: tempStats.max > 0 ? tempStats.max : 1,
      },
      {
        key: 'Soil Moisture',
        title: 'Soil Moisture Average',
        color: '#c26d1f',
        unit: '%',
        peak: soilStats.max,
        avg: soilStats.avg,
        scaleMax: soilStats.max > 0 ? soilStats.max : 1,
      },
      {
        key: 'Sunlight',
        title: 'Sunlight Exposure Average',
        color: '#d97706',
        unit: 's',
        peak: sunlightPeakSec,
        avg: sunlightAvgSec,
        scaleMax: sunlightPeakSec > 0 ? sunlightPeakSec : 1,
      },
      {
        key: 'Water Tank',
        title: 'Water Tank Average',
        color: '#0369a1',
        unit: '%',
        peak: waterStats.max,
        avg: waterStats.avg,
        scaleMax: waterStats.max > 0 ? waterStats.max : 1,
      },
    ];

    return {
      count: exportRows.length,
      tempStats,
      soilStats,
      waterStats,
      exposedCount,
      sunlightAvgSec,
      sunlightPeakSec,
      sunlightDurationSec,
      allBarCharts,
    };
  }, [exportRows]);

  const visibleBarCharts = useMemo(() => {
    if (!exportAnalytics) return [];
    if (exportMetric === 'ALL') return exportAnalytics.allBarCharts;
    return exportAnalytics.allBarCharts.filter((c) => c.key === exportMetric);
  }, [exportAnalytics, exportMetric]);

  const handleSaveAsPdf = () => {
    if (!exportAnalytics || exportRows.length === 0) return;

    const rangeLabel =
      exportRangeType === 'today'
        ? `Today (${exportStartDate})`
        : exportRangeType === 'week'
        ? `Last 7 Days (${exportStartDate} to ${exportEndDate})`
        : exportRangeType === 'month'
        ? `Last 30 Days (${exportStartDate} to ${exportEndDate})`
        : `${exportStartDate} to ${exportEndDate}`;

    const chartSvg = buildPrintableChartSvg(visibleBarCharts);
    const generatedAt = new Date().toLocaleString();

    const activeMetricStatCards =
      exportMetric === 'ALL'
        ? `
          <div class="stat-card">
            <div class="stat-title">Temperature (°C)</div>
            <div class="stat-grid">
              <div><span>Lowest</span><strong>${exportAnalytics.tempStats.min}°C</strong></div>
              <div><span>Average</span><strong style="color:#0284c7;">${exportAnalytics.tempStats.avg}°C</strong></div>
              <div><span>Highest</span><strong>${exportAnalytics.tempStats.max}°C</strong></div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-title">Soil Moisture (%)</div>
            <div class="stat-grid">
              <div><span>Lowest</span><strong>${exportAnalytics.soilStats.min}%</strong></div>
              <div><span>Average</span><strong style="color:#c26d1f;">${exportAnalytics.soilStats.avg}%</strong></div>
              <div><span>Highest</span><strong>${exportAnalytics.soilStats.max}%</strong></div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-title">Water Tank (%)</div>
            <div class="stat-grid">
              <div><span>Lowest</span><strong>${exportAnalytics.waterStats.min}%</strong></div>
              <div><span>Average</span><strong style="color:#0369a1;">${exportAnalytics.waterStats.avg}%</strong></div>
              <div><span>Highest</span><strong>${exportAnalytics.waterStats.max}%</strong></div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-title">Sunlight Exposure</div>
            <div class="stat-grid">
              <div><span>Sessions</span><strong>${exportAnalytics.exposedCount}</strong></div>
              <div><span>Avg Session</span><strong style="color:#d97706;">${formatDuration(exportAnalytics.sunlightAvgSec)}</strong></div>
              <div><span>Total Duration</span><strong>${formatDuration(exportAnalytics.sunlightDurationSec)}</strong></div>
            </div>
          </div>
        `
        : (() => {
            const s =
              exportMetric === 'Temperature'
                ? { ...exportAnalytics.tempStats, unit: '°C', color: '#0284c7' }
                : exportMetric === 'Soil Moisture'
                ? { ...exportAnalytics.soilStats, unit: '%', color: '#c26d1f' }
                : exportMetric === 'Water Tank'
                ? { ...exportAnalytics.waterStats, unit: '%', color: '#0369a1' }
                : {
                    min: 0,
                    avg: exportAnalytics.sunlightAvgSec,
                    max: exportAnalytics.sunlightPeakSec,
                    unit: 's',
                    color: '#d97706',
                  };
            return `
              <div class="stat-card" style="grid-column: span 2;">
                <div class="stat-title">${escapeHtml(exportMetric)} Summary</div>
                <div class="stat-grid">
                  <div><span>Lowest</span><strong>${s.min}${s.unit}</strong></div>
                  <div><span>Average</span><strong style="color:${s.color};">${s.avg}${s.unit}</strong></div>
                  <div><span>Highest</span><strong>${s.max}${s.unit}</strong></div>
                </div>
              </div>
            `;
          })();

    const activeTableColumns: Array<{
      key: MetricKey;
      header: string;
      renderCell: (row: ExportEnvRow) => string;
    }> = (
      [
        {
          key: 'Temperature' as MetricKey,
          header: 'Temperature',
          renderCell: (r: ExportEnvRow) => `${r.temperature.toFixed(1)} °C`,
        },
        {
          key: 'Soil Moisture' as MetricKey,
          header: 'Soil Moisture',
          renderCell: (r: ExportEnvRow) => `${r.soil}%`,
        },
        {
          key: 'Sunlight' as MetricKey,
          header: 'Sunlight',
          renderCell: (r: ExportEnvRow) =>
            r.sunlight > 0 ? `Exposed (${formatDuration(r.sunlight)})` : 'Shaded (0s)',
        },
        {
          key: 'Water Tank' as MetricKey,
          header: 'Water Tank',
          renderCell: (r: ExportEnvRow) => `${r.water_lvl}%`,
        },
      ]
    ).filter((col) => exportMetric === 'ALL' || col.key === exportMetric);

    const tableHeadersHtml = `
      <tr>
        <th>Timestamp</th>
        ${activeTableColumns.map((col) => `<th>${escapeHtml(col.header)}</th>`).join('')}
      </tr>
    `;

    const tableRowsHtml = exportRows
      .slice(-60)
      .reverse()
      .map(
        (r) => `
          <tr>
            <td>${escapeHtml(new Date(r.created_at).toLocaleString())}</td>
            ${activeTableColumns.map((col) => `<td>${escapeHtml(col.renderCell(r))}</td>`).join('')}
          </tr>
        `
      )
      .join('');

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
  <title>Sproutly EnvParam Report - ${escapeHtml(nurseryName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 0; padding: 28px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1da055; padding-bottom: 14px; margin-bottom: 20px; }
    .brand { font-size: 22px; font-weight: 800; color: #1da055; }
    .subtitle { font-size: 12px; color: #6b7280; margin-top: 2px; }
    .meta { text-align: right; font-size: 11px; color: #4b5563; line-height: 1.5; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #374151; margin: 20px 0 10px; }
    .stats-wrap { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .stat-card { border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px 14px; background: #f9fafb; }
    .stat-title { font-size: 11px; font-weight: 700; color: #4b5563; margin-bottom: 8px; text-transform: uppercase; }
    .stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .stat-grid span { display: block; font-size: 10px; color: #6b7280; }
    .stat-grid strong { font-size: 15px; font-weight: 800; color: #111827; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 8px; }
    th, td { border: 1px solid #e5e7eb; padding: 7px 10px; text-align: left; }
    th { background: #f3f4f6; font-weight: 700; color: #374151; }
    tr:nth-child(even) td { background: #fafafa; }
    @media print { body { padding: 14px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Sproutly Nursery Report</div>
      <div class="subtitle">Plant: <strong>${escapeHtml(nurseryName)}</strong></div>
    </div>
    <div class="meta">
      <div><strong>Period:</strong> ${escapeHtml(rangeLabel)}</div>
      <div><strong>Filter:</strong> ${escapeHtml(exportMetric)} (${exportAnalytics.count} readings)</div>
      <div><strong>Exported:</strong> ${escapeHtml(generatedAt)}</div>
    </div>
  </div>

  <h2>1. Filtered Summary (Lowest · Average · Highest)</h2>
  <div class="stats-wrap">${activeMetricStatCards}</div>

  <h2>2. Parameter Average Bar Graphs (0 to Peak)</h2>
  ${chartSvg}

  <h2>3. ${exportMetric === 'ALL' ? 'EnvParam' : escapeHtml(exportMetric)} Readings Log (Latest ${Math.min(exportRows.length, 60)} of ${exportRows.length})</h2>
  <table>
    <thead>${tableHeadersHtml}</thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
</body>
</html>`;

    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    document.body.appendChild(printFrame);

    const frameDoc = printFrame.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(html);
      frameDoc.close();
      setTimeout(() => {
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
        setTimeout(() => {
          if (printFrame.parentNode) {
            document.body.removeChild(printFrame);
          }
        }, 1000);
      }, 250);
    }
  };

  useEffect(() => {
    const clearSessionDeviceState = () => {
      connectionEpochRef.current += 1;
      liveTelemetryDeviceIdRef.current = null;
      sunlightExposureStartMsRef.current = null;
      liveSunlightSecondsRef.current = 0;
      lastSavedEnvCreatedAtMsRef.current = null;
      setLiveSunlightSeconds(0);
      disconnectEsp32DeviceAction().catch(() => {});
      notifyDeviceChanged(null);
      confirmedLiveDeviceIdRef.current = null;
      setSavedLinkedDevice(null);
      setActiveDeviceId(null);
      setActiveDeviceName(null);
      setHasConnectedDevice(false);
      setSelectedDeviceId('');
      setOutdoorWifiSsid('');
      setChartHistory([]);
      setIsConnectModalOpen(false);
      setIsExportModalOpen(false);
    };

    const triggerExpiredSession = () => {
      if (isSessionExpiredRef.current) return;
      isSessionExpiredRef.current = true;
      clearSessionDeviceState();
      setShowExpiredPopup(true);
    };

    const handleUserActivity = () => {
      if (isSessionExpiredRef.current) return;
      const now = Date.now();

      if (now - lastUserActivityRef.current >= SESSION_IDLE_TIMEOUT_MS) {
        triggerExpiredSession();
        return;
      }

      lastUserActivityRef.current = now;

      if (now - lastActivityPingRef.current >= ACTIVITY_PING_THROTTLE_MS) {
        lastActivityPingRef.current = now;
        refreshSessionActivityAction()
          .then((res) => {
            if (res?.expired) {
              triggerExpiredSession();
            } else if ((res?.unauthenticated || res?.deactivated) && !isSessionExpiredRef.current) {
              isSessionExpiredRef.current = true;
              clearSessionDeviceState();
              window.location.replace('/');
            }
          })
          .catch(() => {});
      }
    };

    const idleCheckInterval = setInterval(() => {
      if (Date.now() - lastUserActivityRef.current >= SESSION_IDLE_TIMEOUT_MS) {
        triggerExpiredSession();
      }
    }, 5000);

    const activityEvents: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'scroll',
      'touchstart',
    ];
    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    });

    return () => {
      clearInterval(idleCheckInterval);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, handleUserActivity);
      });
    };
  }, []);

  useEffect(() => {
    setIsMounted(true);
    loadData(true);

    if (isLivePaused || !isViewingToday) return;

    // Poll every 1 minute via authenticated server action (replaces browser postgres_changes)
    const intervalId = setInterval(() => {
      setTodayDateStr(formatDateInputLocal(new Date()));
      loadData();
    }, 60000);

    return () => clearInterval(intervalId);
  }, [loadData, isLivePaused, isViewingToday]);

  const startEditing = () => {
    if (!hasConnectedDevice) return;
    setTempName(nurseryName);
    setIsEditingName(true);
  };

  const handleSaveName = async () => {
    const newPlant = tempName.trim();
    if (!newPlant) {
      setIsEditingName(false);
      return;
    }

    if (newPlant.length > 100) {
      alert('Plant name must be between 1 and 100 characters.');
      return;
    }

    const previousName = nurseryName;
    setNurseryName(newPlant);
    setIsEditingName(false);

    const res = await updatePlantNameAction(newPlant);
    if (!res.success) {
      setNurseryName(previousName);
      alert(res.error || 'Failed to update plant name in database.');
    }
  };

  const handleCancelEdit = () => {
    setTempName(nurseryName);
    setIsEditingName(false);
  };

  const tempCondition = getTemperatureCondition(latestStats.temperature);
  const soilCondition = getSoilCondition(latestStats.soil);
  const sunlightCondition = getSunlightCondition(latestStats.sunlight);
  const waterCondition = getWaterTankCondition(latestStats.water_lvl);

  const conditionMap: Record<MetricKey, ConditionTheme> = {
    Temperature: tempCondition,
    'Soil Moisture': soilCondition,
    Sunlight: sunlightCondition,
    'Water Tank': waterCondition,
  };

  const activeConfig = metricConfig[metricFilter];
  const {
    unit: graphUnit,
    domain: graphDomain,
    ticks: graphTicks,
    tickFormatter,
    getDescriptive,
  } = activeConfig;
  const graphColor = isDisconnected ? '#6b7280' : conditionMap[metricFilter].hex;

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

  const disconnectedPlaceholderChartData = useMemo(
    () => [
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
    ],
    []
  );

  const selectedDateLabel = useMemo(() => {
    const parsed = new Date(`${selectedDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return selectedDate;
    const formatted = parsed.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return isViewingToday ? `Today (${formatted})` : formatted;
  }, [selectedDate, isViewingToday]);

  const filteredChartData = useMemo(() => {
    const normalized = chartHistory
      .map((item) => {
        const numericVal = Number(item?.value);
        if (!Number.isFinite(numericVal)) return null;
        return {
          ...item,
          value:
            metricFilter === 'Sunlight'
              ? Math.max(0, Math.round(numericVal))
              : Number(numericVal.toFixed(1)),
        };
      })
      .filter(Boolean);

    const minuteBuckets = new Set<string>();
    let hasSubMinuteReadings = false;
    for (const item of normalized) {
      if (item.created_at) {
        const d = new Date(item.created_at);
        if (!Number.isNaN(d.getTime())) {
          const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;
          if (minuteBuckets.has(key)) {
            hasSubMinuteReadings = true;
            break;
          }
          minuteBuckets.add(key);
        }
      }
    }

    const localized = normalized.map((item: any) => {
      if (!item.created_at) return item;
      const d = new Date(item.created_at);
      if (Number.isNaN(d.getTime())) return item;
      return {
        ...item,
        date: d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
        time: d.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          ...(hasSubMinuteReadings ? { second: '2-digit' } : {}),
        }),
      };
    });

    if (metricFilter !== 'Sunlight') return localized;

    return localized.map((point: any, idx: number) => {
      const nextPoint = localized[idx + 1];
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
  }, [chartHistory, metricFilter]);

  const displayedChartData = isDisconnected ? disconnectedPlaceholderChartData : filteredChartData;

  const chartSummary = useMemo(() => {
    if (filteredChartData.length === 0) return null;

    if (metricFilter === 'Sunlight') {
      let sunlightSeconds = 0;
      let shadedSeconds = 0;
      let exposureEpisodes = 0;
      let exposedReadings = 0;
      let shadedReadings = 0;

      for (let i = 0; i < filteredChartData.length; i++) {
        const point = filteredChartData[i];
        const savedSeconds = Number(point.value) || 0;
        const isExposed = savedSeconds > 0;

        if (isExposed) {
          exposedReadings++;
          exposureEpisodes++;
          sunlightSeconds += savedSeconds;
        } else {
          shadedReadings++;
          if (typeof point.intervalSeconds === 'number' && point.intervalSeconds > 0) {
            shadedSeconds += point.intervalSeconds;
          }
        }
      }

      const totalTrackedSeconds = sunlightSeconds + shadedSeconds;
      const exposureFrequencyPct =
        totalTrackedSeconds > 0
          ? Math.round((sunlightSeconds / totalTrackedSeconds) * 100)
          : Math.round((exposedReadings / filteredChartData.length) * 100);

      const latestIsExposed = latestStats.sunlight > 0;

      return {
        isSunlight: true as const,
        sunlightSeconds,
        shadedSeconds,
        hasDurationData: sunlightSeconds > 0 || shadedSeconds > 0,
        exposureEpisodes,
        exposedReadings,
        shadedReadings,
        exposureFrequencyPct,
        latestIsExposed,
      };
    }

    const values = filteredChartData.map((d: any) => d.value as number);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = Number((values.reduce((acc, v) => acc + v, 0) / values.length).toFixed(1));

    return {
      isSunlight: false as const,
      min,
      avg,
      max,
    };
  }, [filteredChartData, metricFilter, latestStats.sunlight]);

  const effectiveReadingStyle = isMounted ? readingStyle : 'Statistical';
  const isSunExposed = latestStats.sunlight > 0;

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
  const sunlightText =
    !isMounted || loadingDb
      ? '...'
      : effectiveReadingStyle === 'Statistical'
      ? isDisconnected
        ? '0s'
        : formatLiveExposureDuration(liveSunlightSeconds)
      : getDescriptiveSunlight(latestStats.sunlight);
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

  const clampedTemp = Math.min(Math.max(latestStats.temperature, 10), 45);
  const tempRatio = (clampedTemp - 10) / 35;
  const mercuryHeight = Number((14 + tempRatio * 34).toFixed(2));
  const mercuryY = Number((66 - mercuryHeight).toFixed(2));

  const clampedSoil = Math.min(Math.max(latestStats.soil, 0), 100);
  const soilWaveY = Number((100 - clampedSoil * 0.72).toFixed(2));

  const clampedWater = Math.min(Math.max(latestStats.water_lvl, 0), 100);
  const tankWaterHeight = Number(((clampedWater / 100) * 62).toFixed(2));
  const tankWaterY = Number((82 - tankWaterHeight).toFixed(2));

  const selectedEsp32 = useMemo(
    () =>
      availableDevices.find((d) => d.deviceId === selectedDeviceId) || availableDevices[0] || null,
    [availableDevices, selectedDeviceId]
  );

  const renderCustomTooltip = ({ active, payload, label }: any) => {
    if (isDisconnected || !active || !payload || !payload.length) return null;
    const rawVal = Number(payload[0].value);
    const payloadDate = payload[0]?.payload?.date;
    const isSunlightMetric = metricFilter === 'Sunlight';
    const isExposed = isSunlightMetric && rawVal > 0;

    const dotColor = isSunlightMetric ? (isExposed ? '#d97706' : '#475569') : graphColor;
    const formattedStat = isSunlightMetric
      ? isExposed
        ? `Exposed · ${formatDuration(rawVal)}`
        : 'Shaded · 0s'
      : `${rawVal}${graphUnit}`;
    const descriptiveLabel = getDescriptive(rawVal);

    return (
      <div className="bg-white/95 backdrop-blur-sm border border-gray-200 rounded-xl px-3.5 py-2.5 shadow-lg text-xs space-y-1">
        <p className="text-gray-400 font-medium">
          {payloadDate ? `${payloadDate}, ${label}` : label}
        </p>
        <div className="flex items-center space-x-2">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: dotColor }}
          />
          <span className="font-bold text-gray-900 text-sm">{formattedStat}</span>
        </div>
        <p className="text-[11px] font-medium text-gray-500">{descriptiveLabel}</p>
        {isSunlightMetric && (
          <p
            className="text-[11px] font-semibold pt-1 border-t border-gray-100"
            style={{ color: isExposed ? '#d97706' : '#475569' }}
          >
            {isExposed
              ? `Saved exposure duration: ${formatDuration(rawVal)}`
              : 'Returned to shaded (0s)'}
          </p>
        )}
      </div>
    );
  };

  return (
    <main className="p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1">
      {/* SESSION EXPIRED NOTICE POP-UP */}
      {isMounted &&
        showExpiredPopup &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-expired-notice-title"
            className="fixed inset-0 z-[100] w-screen h-dvh m-0 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-md bg-white border border-gray-100 rounded-2xl shadow-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-start space-x-3.5">
                <div className="w-10 h-10 rounded-full bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <div className="space-y-1">
                  <h2
                    id="dashboard-expired-notice-title"
                    className="text-base sm:text-lg font-extrabold text-gray-900"
                  >
                    Session Expired
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    Your session has expired after 30 minutes of inactivity. Please log in again to
                    continue.
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => window.location.replace('/?expired=1')}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer"
                >
                  OK, Back to Login
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* CONNECT ESP32 DEVICE POP-UP */}
      {isMounted &&
        isConnectModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-esp32-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsConnectModalOpen(false);
            }}
            className="fixed inset-0 z-[100] w-screen h-dvh m-0 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-xl bg-white border border-gray-100 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
              <div className="px-5 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-[#1da055] flex items-center justify-center shrink-0">
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2.2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.14 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0"
                      />
                    </svg>
                  </div>
                  <div>
                    <h2
                      id="connect-esp32-modal-title"
                      className="text-base sm:text-lg font-extrabold text-gray-900"
                    >
                      Available ESP32 Devices
                    </h2>
                    <p className="text-xs text-gray-500"></p>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => scanLocalWiFiManagerPortal(true)}
                    disabled={isLoadingDevices}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <svg
                      className={`w-3.5 h-3.5 ${isLoadingDevices ? 'animate-spin' : ''}`}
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
                    <span>{isLoadingDevices ? 'Scanning...' : 'Scan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConnectModalOpen(false)}
                    aria-label="Close modal"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer font-bold"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
                {connectFeedback && (
                  <div
                    className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
                      connectFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {connectFeedback.text}
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Live ESP32 Units ({availableDevices.length})
                    </span>
                    {savedLinkedDevice && (
                      <span className="text-[11px] font-semibold text-[#1da055]">
                        Active Device: {savedLinkedDevice.deviceId} (
                        {isLinkedDeviceLive ? 'Online' : 'Offline'})
                      </span>
                    )}
                  </div>

                  {isLoadingDevices && availableDevices.length === 0 ? (
                    <div className="py-8 text-center text-xs text-gray-400 font-medium border border-dashed border-gray-200 rounded-xl">
                      Listening for live ESP32 Presence and WiFiManager portal...
                    </div>
                  ) : availableDevices.length === 0 ? (
                    <div className="p-5 text-center border border-dashed border-gray-200 rounded-xl bg-gray-50/70 space-y-2">
                      <p className="text-sm font-bold text-gray-800">No ESP32 Device Available</p>
                      <p className="text-xs text-gray-500 leading-relaxed max-w-md mx-auto">
                        An ESP32 will appear here automatically as soon as it connects to Wi-Fi via{' '}
                        <span className="font-mono font-semibold text-gray-700">WiFiManager</span>{' '}
                        or its{' '}
                        <span className="font-mono font-semibold text-gray-700">Sproutly-Setup</span>{' '}
                        portal (<span className="font-mono">192.168.4.1</span>) is active.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {availableDevices.map((device) => {
                        const isSelected = selectedEsp32?.deviceId === device.deviceId;
                        const isCurrentlyConnected = savedLinkedDevice?.deviceId === device.deviceId;
                        const isOnline = device.status === 'Online';

                        return (
                          <button
                            key={device.deviceId}
                            type="button"
                            onClick={() => handleSelectEsp32Item(device)}
                            className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                              isSelected
                                ? 'border-[#1da055] bg-emerald-50/40 ring-2 ring-[#1da055]/20'
                                : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/60'
                            }`}
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center flex-wrap gap-2">
                                <span className="text-sm font-extrabold text-gray-900 truncate">
                                  {device.name}
                                </span>
                                <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-gray-100 text-gray-700">
                                  {device.deviceId}
                                </span>
                                {isCurrentlyConnected && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1da055] text-white">
                                    Connected
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                                {device.wifiSsid && (
                                  <span>
                                    Wi-Fi:{' '}
                                    <strong className="text-gray-800">{device.wifiSsid}</strong>
                                  </span>
                                )}
                              </div>
                            </div>

                            <span
                              className={`shrink-0 inline-flex items-center space-x-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                                isOnline
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                                  isOnline ? 'bg-emerald-600' : 'bg-sky-600'
                                }`}
                              />
                              <span>{device.status}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 sm:px-6 py-3.5 bg-gray-50/80 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
                {savedLinkedDevice ? (
                  <button
                    type="button"
                    onClick={handleDisconnectEsp32}
                    disabled={isLinkingDevice}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Disconnect Device
                  </button>
                ) : (
                  <span className="text-[11px] text-gray-400">
                    EnvParam filters by connected device_id
                  </span>
                )}

                <div className="flex items-center space-x-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsConnectModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-200/70 transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={handleConnectSelectedDevice}
                    disabled={!selectedEsp32 || isLinkingDevice}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {isLinkingDevice
                      ? 'Connecting...'
                      : savedLinkedDevice?.deviceId === selectedEsp32?.deviceId
                      ? 'Update Link'
                      : 'Connect Selected ESP32'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* EXPORT DATA AS PDF MODAL */}
      {isMounted &&
        isExportModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-pdf-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsExportModalOpen(false);
            }}
            className="fixed inset-0 z-[100] w-screen h-dvh m-0 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <div className="w-full max-w-3xl bg-white border border-gray-100 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
              <div className="px-5 sm:px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-[#1da055] flex items-center justify-center shrink-0">
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2.2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h2
                      id="export-pdf-modal-title"
                      className="text-base sm:text-lg font-extrabold text-gray-900"
                    >
                      Export Environment Report (PDF)
                    </h2>
                    <p className="text-xs text-gray-500">
                      Filter <span className="font-mono">EnvParam</span> data for{' '}
                      <strong className="text-gray-700">{nurseryName}</strong> (
                      <span className="font-mono">{activeDeviceId}</span>)
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  aria-label="Close export modal"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer font-bold"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
                <div className="bg-gray-50 border border-gray-200/80 rounded-xl p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block mb-1.5">
                        Quick Filter
                      </span>
                      <div className="inline-flex bg-white p-1 rounded-xl border border-gray-200 gap-1">
                        {(
                          [
                            { label: 'Today', value: 'today' },
                            { label: 'Week', value: 'week' },
                            { label: 'Month', value: 'month' },
                          ] as const
                        ).map((preset) => (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => handleSelectExportPreset(preset.value)}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                              exportRangeType === preset.value
                                ? 'bg-[#1da055] text-white shadow-xs'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="export-metric-select"
                        className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block mb-1.5"
                      >
                        Parameter Filter
                      </label>
                      <select
                        id="export-metric-select"
                        value={exportMetric}
                        onChange={(e) => setExportMetric(e.target.value as ExportMetricOption)}
                        className="text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-800 focus:outline-none focus:border-[#1da055]"
                      >
                        <option value="ALL">All Parameters (Overview)</option>
                        <option value="Temperature">Temperature (°C)</option>
                        <option value="Soil Moisture">Soil Moisture (%)</option>
                        <option value="Sunlight">Sunlight Exposure</option>
                        <option value="Water Tank">Water Tank (%)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-1 border-t border-gray-200/70">
                    <div>
                      <label
                        htmlFor="export-start-date"
                        className="block text-[11px] font-bold text-gray-700 mb-1"
                      >
                        Start Date
                      </label>
                      <input
                        id="export-start-date"
                        type="date"
                        max={
                          exportEndDate && exportEndDate < todayDateStr
                            ? exportEndDate
                            : todayDateStr
                        }
                        value={exportStartDate}
                        onChange={(e) => handleStartDateChange(e.target.value)}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-gray-200 bg-white focus:outline-none focus:border-[#1da055]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="export-end-date"
                        className="block text-[11px] font-bold text-gray-700 mb-1"
                      >
                        End Date
                      </label>
                      <input
                        id="export-end-date"
                        type="date"
                        min={exportStartDate || undefined}
                        max={todayDateStr}
                        value={exportEndDate}
                        onChange={(e) => handleEndDateChange(e.target.value)}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-gray-200 bg-white focus:outline-none focus:border-[#1da055]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        loadExportPreview(exportRangeType, exportStartDate, exportEndDate)
                      }
                      disabled={isLoadingExport}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-900 text-white hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isLoadingExport ? 'Filtering...' : 'Apply Date Filter'}
                    </button>
                  </div>
                </div>

                {exportError && (
                  <div className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-red-50 border border-red-200 text-red-700">
                    {exportError}
                  </div>
                )}

                {isLoadingExport ? (
                  <div className="py-12 text-center text-xs text-gray-400 font-medium border border-dashed border-gray-200 rounded-xl">
                    Loading filtered EnvParam records...
                  </div>
                ) : !exportAnalytics ? (
                  <div className="py-10 text-center border border-dashed border-gray-200 rounded-xl bg-gray-50/70 space-y-1">
                    <p className="text-sm font-bold text-gray-800">
                      No EnvParam Readings in Selected Period
                    </p>
                    <p className="text-xs text-gray-500">
                      Try expanding the filter to <strong>Week</strong>, <strong>Month</strong>, or
                      a wider custom date range.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Summary Statistics ({exportAnalytics.count} readings)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(exportMetric === 'ALL' || exportMetric === 'Temperature') && (
                          <div className="border border-gray-200 rounded-xl p-3.5 bg-white">
                            <span className="text-[11px] font-bold uppercase text-gray-500 block mb-2">
                              Temperature (°C)
                            </span>
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Lowest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.tempStats.min}°C
                                </span>
                              </div>
                              <div className="bg-sky-50/70 rounded-lg py-1.5">
                                <span className="text-[10px] text-sky-700 block">Average</span>
                                <span className="text-sm font-extrabold text-[#0284c7]">
                                  {exportAnalytics.tempStats.avg}°C
                                </span>
                              </div>
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Highest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.tempStats.max}°C
                                </span>
                              </div>
                            </div>
                          </div>
                        )}

                        {(exportMetric === 'ALL' || exportMetric === 'Soil Moisture') && (
                          <div className="border border-gray-200 rounded-xl p-3.5 bg-white">
                            <span className="text-[11px] font-bold uppercase text-gray-500 block mb-2">
                              Soil Moisture (%)
                            </span>
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Lowest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.soilStats.min}%
                                </span>
                              </div>
                              <div className="bg-amber-50/70 rounded-lg py-1.5">
                                <span className="text-[10px] text-amber-800 block">Average</span>
                                <span className="text-sm font-extrabold text-[#c26d1f]">
                                  {exportAnalytics.soilStats.avg}%
                                </span>
                              </div>
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Highest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.soilStats.max}%
                                </span>
                              </div>
                            </div>
                          </div>
                        )}

                        {(exportMetric === 'ALL' || exportMetric === 'Water Tank') && (
                          <div className="border border-gray-200 rounded-xl p-3.5 bg-white">
                            <span className="text-[11px] font-bold uppercase text-gray-500 block mb-2">
                              Water Tank (%)
                            </span>
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Lowest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.waterStats.min}%
                                </span>
                              </div>
                              <div className="bg-sky-50/70 rounded-lg py-1.5">
                                <span className="text-[10px] text-sky-800 block">Average</span>
                                <span className="text-sm font-extrabold text-[#0369a1]">
                                  {exportAnalytics.waterStats.avg}%
                                </span>
                              </div>
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Highest</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.waterStats.max}%
                                </span>
                              </div>
                            </div>
                          </div>
                        )}

                        {(exportMetric === 'ALL' || exportMetric === 'Sunlight') && (
                          <div className="border border-gray-200 rounded-xl p-3.5 bg-white">
                            <span className="text-[11px] font-bold uppercase text-gray-500 block mb-2">
                              Sunlight Exposure
                            </span>
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Sessions</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {exportAnalytics.exposedCount}
                                </span>
                              </div>
                              <div className="bg-amber-50/70 rounded-lg py-1.5">
                                <span className="text-[10px] text-amber-700 block">Avg Session</span>
                                <span className="text-sm font-extrabold text-[#d97706]">
                                  {formatDuration(exportAnalytics.sunlightAvgSec)}
                                </span>
                              </div>
                              <div className="bg-gray-50 rounded-lg py-1.5">
                                <span className="text-[10px] text-gray-400 block">Total Duration</span>
                                <span className="text-sm font-extrabold text-gray-900">
                                  {formatDuration(exportAnalytics.sunlightDurationSec)}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Parameter Average Bar Graphs (0 to Peak)
                      </span>

                      <div
                        className={`grid grid-cols-1 ${
                          visibleBarCharts.length > 1 ? 'sm:grid-cols-2' : ''
                        } gap-3.5`}
                      >
                        {visibleBarCharts.map((spec) => {
                          const singleBarData = [{ label: 'Average', value: spec.avg }];
                          return (
                            <div
                              key={spec.key}
                              className="bg-gray-50 border border-gray-200/80 rounded-xl p-3.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center space-x-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: spec.color }}
                                  />
                                  <span className="text-xs font-extrabold text-gray-900">
                                    {spec.title}
                                  </span>
                                </div>
                                <div className="flex items-center space-x-1.5 text-[11px] font-bold">
                                  <span
                                    className="px-2 py-0.5 rounded-full bg-white border border-gray-200"
                                    style={{ color: spec.color }}
                                  >
                                    Avg: {spec.avg}
                                    {spec.unit}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-700">
                                    Peak: {spec.peak}
                                    {spec.unit}
                                  </span>
                                </div>
                              </div>

                              <div className="w-full h-40 bg-white border border-gray-200/70 rounded-lg p-2">
                                <ResponsiveContainer width="100%" height="100%">
                                  <BarChart
                                    data={singleBarData}
                                    margin={{ top: 18, right: 16, left: -12, bottom: 0 }}
                                    barSize={56}
                                  >
                                    <CartesianGrid
                                      strokeDasharray="3 3"
                                      vertical={false}
                                      stroke="#e5e7eb"
                                    />
                                    <XAxis
                                      dataKey="label"
                                      stroke="#6b7280"
                                      fontSize={10}
                                      tickLine={false}
                                      axisLine={false}
                                    />
                                    <YAxis
                                      domain={[0, spec.scaleMax]}
                                      ticks={[
                                        0,
                                        Number((spec.scaleMax / 2).toFixed(1)),
                                        spec.scaleMax,
                                      ]}
                                      tickFormatter={(val: number) => {
                                        const clean = Number.isInteger(val)
                                          ? String(val)
                                          : val.toFixed(1);
                                        return `${clean}${spec.unit}`;
                                      }}
                                      stroke="#9ca3af"
                                      fontSize={9.5}
                                      tickLine={false}
                                      axisLine={false}
                                      width={48}
                                    />
                                    <Tooltip
                                      formatter={(val: any) => [
                                        `${val}${spec.unit} (Peak: ${spec.peak}${spec.unit})`,
                                        'Average',
                                      ]}
                                    />
                                    <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                                      <Cell fill={spec.color} />
                                      <LabelList
                                        dataKey="value"
                                        position="top"
                                        formatter={(val: any) => `${val}${spec.unit}`}
                                        style={{
                                          fill: spec.color,
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                        }}
                                      />
                                    </Bar>
                                  </BarChart>
                                </ResponsiveContainer>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="px-5 sm:px-6 py-3.5 bg-gray-50/80 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-200/70 transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleSaveAsPdf}
                  disabled={!exportAnalytics || exportRows.length === 0 || isLoadingExport}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                    />
                  </svg>
                  <span>Save as PDF</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* TOP HEADER BAR */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{username}</h1>
          <div className="flex items-center space-x-3 mt-1 flex-wrap gap-y-2">
            <span className="text-sm font-medium text-gray-500">Live Environment</span>
            {!isEditingName ? (
              <div
                className={`flex items-center space-x-2 relative z-10 transition-all ${
                  isDisconnected ? 'grayscale opacity-55 pointer-events-none select-none' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={startEditing}
                  disabled={isDisconnected}
                  className="flex items-center gap-1 text-xs font-bold bg-green-100 text-green-700 hover:bg-green-200 px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                >
                  <svg
                    aria-hidden="true"
                    className="w-3.5 h-3.5 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                    />
                  </svg>
                  <span>Edit</span>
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
                  maxLength={100}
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

        {/* Action Buttons: Export Data + Connect Device */}
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleOpenExportModal}
            disabled={!hasConnectedDevice}
            title={
              hasConnectedDevice
                ? 'Export EnvParam report as PDF'
                : 'Connect an ESP32 device to export data'
            }
            className={`inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-white text-gray-800 border border-gray-200 transition-all shadow-xs ${
              hasConnectedDevice
                ? 'hover:bg-gray-50 cursor-pointer'
                : 'grayscale opacity-50 cursor-not-allowed'
            }`}
          >
            <svg
              aria-hidden="true"
              className="w-4 h-4 shrink-0 text-[#1da055]"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <span>Export Data</span>
          </button>

          <button
            type="button"
            onClick={handleOpenConnectModal}
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#1da055] text-white hover:bg-[#178746] transition-colors shadow-xs cursor-pointer"
          >
            <svg
              aria-hidden="true"
              className="w-4 h-4 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.14 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0"
              />
            </svg>
            <span>Connect Device</span>
            {isMounted && (savedLinkedDevice || activeDeviceId) && (
              <span className="ml-1 inline-flex items-center space-x-1.5 bg-black/20 px-2 py-0.5 rounded-full text-[11px] font-mono">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isLinkedDeviceLive ? 'bg-emerald-200 animate-pulse' : 'bg-amber-300'
                  }`}
                />
                <span>{savedLinkedDevice?.deviceId || activeDeviceId}</span>
              </span>
            )}
          </button>
        </div>
      </div>

      {isMounted && offlineNotice && !hasConnectedDevice && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gray-100 border border-gray-300 text-gray-700 text-xs sm:text-sm font-semibold">
          <span>{offlineNotice}</span>
          <button
            type="button"
            onClick={() => setOfflineNotice(null)}
            className="text-gray-500 hover:text-gray-900 font-bold cursor-pointer"
            aria-label="Dismiss offline notice"
          >
            ✕
          </button>
        </div>
      )}

      {/* FOUR METRIC CARDS (Grayscale when no ESP32 is connected) */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 transition-all duration-500 ${
          isDisconnected ? 'grayscale opacity-75' : ''
        }`}
      >
        {/* 1. TEMPERATURE CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Temperature')}
          aria-pressed={metricFilter === 'Temperature'}
          className={`relative text-left ${
            isDisconnected ? 'bg-gray-500' : tempCondition.bgClass
          } text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all duration-500 cursor-pointer ${
            metricFilter === 'Temperature'
              ? `ring-4 ${isDisconnected ? 'ring-gray-400/50' : tempCondition.ringClass} scale-[1.01]`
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
            <div className="flex items-center space-x-2">
              <span className="text-xs font-medium uppercase opacity-95">Temperature</span>
              {isMounted && !loadingDb && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                  {isDisconnected ? 'No Device' : tempCondition.label}
                </span>
              )}
            </div>
            <Image
              src="/assets/temperature.svg"
              alt=""
              width={16}
              height={16}
              className="w-4 h-4 opacity-85 shrink-0"
            />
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
          className={`relative text-left ${
            isDisconnected ? 'bg-gray-500' : soilCondition.bgClass
          } text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all duration-500 cursor-pointer ${
            metricFilter === 'Soil Moisture'
              ? `ring-4 ${isDisconnected ? 'ring-gray-400/50' : soilCondition.ringClass} scale-[1.01]`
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
            <div className="flex items-center space-x-2">
              <span className="text-xs font-medium uppercase opacity-95">Soil Moisture</span>
              {isMounted && !loadingDb && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                  {isDisconnected ? 'No Device' : soilCondition.label}
                </span>
              )}
            </div>
            <Image
              src="/assets/soil-moisture.svg"
              alt=""
              width={16}
              height={16}
              className="w-4 h-4 opacity-85 shrink-0"
            />
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(soilText)}`}>
            {soilText}
          </span>
        </button>

        {/* 3. SUNLIGHT CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Sunlight')}
          aria-pressed={metricFilter === 'Sunlight'}
          className={`relative text-left ${
            isDisconnected ? 'bg-gray-500' : sunlightCondition.bgClass
          } text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all duration-500 cursor-pointer ${
            metricFilter === 'Sunlight'
              ? `ring-4 ${isDisconnected ? 'ring-gray-400/50' : sunlightCondition.ringClass} scale-[1.01]`
              : 'opacity-90 hover:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 120 100"
            className="absolute right-0 bottom-0 h-28 w-32 pointer-events-none select-none opacity-25"
          >
            {isSunExposed ? (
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
            ) : (
              <g fill="none" stroke="white" strokeLinecap="round">
                <circle
                  cx="88"
                  cy="34"
                  r="12"
                  fill="white"
                  fillOpacity="0.18"
                  strokeWidth="2.5"
                />
                <path
                  d="M42 66 H94 A14 14 0 0 0 92 38 A20 20 0 0 0 54 34 A15 15 0 0 0 42 66 Z"
                  strokeWidth="3.5"
                  fill="white"
                  fillOpacity="0.25"
                />
              </g>
            )}
          </svg>

          <div className="relative z-10 flex items-center justify-between w-full">
            <div className="flex items-center space-x-2">
              <span className="text-xs font-medium uppercase opacity-95">Sunlight</span>
              {isMounted && !loadingDb && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                  {isDisconnected ? 'No Device' : sunlightCondition.label}
                </span>
              )}
            </div>
            <Image
              src="/assets/sun.svg"
              alt=""
              width={16}
              height={16}
              className={`w-4 h-4 shrink-0 ${isSunExposed ? 'opacity-85' : 'opacity-60'}`}
            />
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(sunlightText)}`}>
            {sunlightText}
          </span>
        </button>

        {/* 4. WATER TANK CARD */}
        <button
          type="button"
          onClick={() => handleSelectMetric('Water Tank')}
          aria-pressed={metricFilter === 'Water Tank'}
          className={`relative text-left ${
            isDisconnected ? 'bg-gray-500' : waterCondition.bgClass
          } text-white p-5 sm:p-6 rounded-2xl shadow-md flex flex-col justify-between h-32 sm:h-36 overflow-hidden transition-all duration-500 cursor-pointer ${
            metricFilter === 'Water Tank'
              ? `ring-4 ${isDisconnected ? 'ring-gray-400/50' : waterCondition.ringClass} scale-[1.01]`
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
            <div className="flex items-center space-x-2">
              <span className="text-xs font-medium uppercase opacity-95">Water Tank</span>
              {isMounted && !loadingDb && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                  {isDisconnected ? 'No Device' : waterCondition.label}
                </span>
              )}
            </div>
            <Image
              src="/assets/water-tank.svg"
              alt=""
              width={16}
              height={16}
              className="w-4 h-4 opacity-85 shrink-0"
            />
          </div>
          <span className={`relative z-10 font-extrabold tracking-tight ${getTextSizeClass(waterText)}`}>
            {waterText}
          </span>
        </button>
      </div>

      {/* ENVIRONMENT TRENDS CHART (Grayscale when no ESP32 is connected) */}
      <div
        className={`bg-white border border-gray-100 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5 transition-all duration-500 ${
          isDisconnected ? 'grayscale opacity-80' : ''
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2.5">
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                Environment trends
              </h2>
              {isDisconnected ? (
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-gray-100 border-gray-200 text-gray-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                  <span>No Device</span>
                </span>
              ) : !isViewingToday ? (
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-sky-50 border-sky-200 text-sky-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                  <span>Historical</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsLivePaused((prev) => !prev)}
                  title={
                    isLivePaused
                      ? 'Resume 1m auto-refresh'
                      : 'Pause 1m graph auto-refresh while inspecting'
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
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              {isDisconnected ? (
                <>
                  Showing 0 readings for{' '}
                  <span className="font-semibold text-gray-700">{metricFilter}</span> · No ESP32
                  device connected yet
                </>
              ) : (
                <>
                  Showing {filteredChartData.length} reading
                  {filteredChartData.length === 1 ? '' : 's'} for{' '}
                  <span className="font-semibold text-gray-700">{metricFilter}</span> ·{' '}
                  <span className="font-semibold text-gray-700">{selectedDateLabel}</span>
                  {activeDeviceId ? ` · Device: ${activeDeviceId}` : ''}
                  {latestReadingLabel ? ` · Latest reading: ${latestReadingLabel}` : ''}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Metric filter"
              className="inline-flex flex-wrap bg-gray-100/90 p-1 rounded-xl gap-1"
            >
              {METRIC_KEYS.map((key) => {
                const isActive = metricFilter === key;
                const itemColor = isDisconnected ? '#9ca3af' : conditionMap[key].hex;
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

            <div
              role="group"
              aria-label="Date filter"
              className="inline-flex items-center gap-1.5 bg-gray-100/90 p-1 rounded-xl"
            >
              <label htmlFor="chart-date-filter" className="sr-only">
                Select date
              </label>
              <input
                id="chart-date-filter"
                type="date"
                value={selectedDate}
                max={todayDateStr}
                disabled={isDisconnected}
                onChange={(e) => handleDateChange(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-gray-800 border border-gray-200/80 shadow-xs focus:outline-none focus:border-[#1da055] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              />
              {!isDisconnected && !isViewingToday && (
                <button
                  type="button"
                  onClick={() => handleDateChange(todayDateStr)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-[#1da055] hover:bg-emerald-50 border border-emerald-200/80 transition-colors cursor-pointer"
                >
                  Today
                </button>
              )}
            </div>
          </div>
        </div>

        {/* SUMMARY BAR (Displays placeholder '--' boxes when no device is connected) */}
        {isMounted && !isSwitchingMetric && (isDisconnected || chartSummary) && (
          <>
            {isDisconnected ? (
              metricFilter === 'Sunlight' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  <div className="bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        Sunlight Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-gray-400" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-gray-500">--</span>
                      <span className="text-xs font-medium text-gray-400">(0 exposed sessions)</span>
                    </div>
                  </div>

                  <div className="bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        Shaded Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-gray-400" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-gray-500">--</span>
                      <span className="text-xs font-medium text-gray-400">(0 shaded logs)</span>
                    </div>
                  </div>

                  <div className="bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        Sunlight Exposure
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-200 text-gray-600">
                        Offline
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-gray-500">--</span>
                      <span className="text-xs font-semibold text-gray-400">(0% of readings)</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Day Low
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Day Avg
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Day Peak
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                </div>
              )
            ) : chartSummary?.isSunlight ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                  <div className="bg-amber-50/60 border border-amber-100 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-amber-700/80 uppercase tracking-wider">
                        Saved Sunlight Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-[#d97706]" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-[#d97706]">
                        {formatDuration(chartSummary.sunlightSeconds)}
                      </span>
                      <span className="text-xs font-medium text-gray-500">
                        ({chartSummary.exposedReadings} completed session
                        {chartSummary.exposedReadings === 1 ? '' : 's'})
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                        Shaded Duration
                      </span>
                      <span className="w-2 h-2 rounded-full bg-[#475569]" />
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-[#475569]">
                        {chartSummary.shadedSeconds > 0
                          ? formatDuration(chartSummary.shadedSeconds)
                          : `${chartSummary.shadedReadings} log${
                              chartSummary.shadedReadings === 1 ? '' : 's'
                            }`}
                      </span>
                      <span className="text-xs font-medium text-gray-500">
                        ({chartSummary.shadedReadings} shaded log
                        {chartSummary.shadedReadings === 1 ? '' : 's'})
                      </span>
                    </div>
                  </div>

                  <div className="bg-gray-50/90 border border-gray-100 rounded-xl px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                        Sunlight Exposure
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          chartSummary.latestIsExposed
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        Live: {chartSummary.latestIsExposed ? 'Exposed' : 'Shaded'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline space-x-2">
                      <span className="text-lg sm:text-xl font-extrabold text-gray-900">
                        {chartSummary.exposureEpisodes}{' '}
                        {chartSummary.exposureEpisodes === 1 ? 'session' : 'sessions'}
                      </span>
                      <span className="text-xs font-semibold text-[#d97706]">
                        ({chartSummary.exposureFrequencyPct}% of{' '}
                        {chartSummary.hasDurationData ? 'time' : 'readings'})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-gray-500">
                  <div className="flex items-center space-x-4">
                    <span className="inline-flex items-center space-x-1.5 font-medium">
                      <span className="w-3 h-2.5 rounded-xs bg-[#d97706]/25 border border-[#d97706]" />
                      <span>Completed exposure duration (seconds saved on return to shade)</span>
                    </span>
                    <span className="inline-flex items-center space-x-1.5 font-medium">
                      <span className="w-3 h-2.5 rounded-xs bg-[#475569]/25 border border-[#475569]" />
                      <span>Shaded (0s)</span>
                    </span>
                  </div>
                  <span>Hover any point to inspect saved exposure seconds</span>
                </div>
              </div>
            ) : chartSummary ? (
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Day Low
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.min}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Day Avg
                  </span>
                  <span className="text-sm sm:text-base font-bold" style={{ color: graphColor }}>
                    {chartSummary.avg}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Day Peak
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.max}
                    {graphUnit}
                  </span>
                </div>
              </div>
            ) : null}
          </>
        )}

        <div className="relative w-full h-64 sm:h-80 bg-gray-50/50 border border-gray-100 rounded-xl p-3 sm:p-4 flex items-center justify-center">
          {!isMounted || isSwitchingMetric ? (
            <span className="text-gray-400 text-sm font-medium">
              Loading {metricFilter.toLowerCase()} trends...
            </span>
          ) : displayedChartData.length === 0 ? (
            <span className="text-gray-400 text-sm font-medium">
              No {metricFilter.toLowerCase()} readings logged on {selectedDateLabel}.
            </span>
          ) : (
            <>
              {isDisconnected && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
                  <span className="px-3.5 py-1.5 rounded-full bg-white/95 border border-gray-200 text-xs font-semibold text-gray-500 shadow-xs">
                    No ESP32 device connected yet
                  </span>
                </div>
              )}

              <ResponsiveContainer width="100%" height="100%">
                {metricFilter === 'Sunlight' ? (
                  <ComposedChart
                    data={displayedChartData}
                    margin={{ top: 12, right: 16, left: 4, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="sunlightStateGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={isDisconnected ? '#9ca3af' : '#d97706'}
                          stopOpacity={0.28}
                        />
                        <stop
                          offset="95%"
                          stopColor={isDisconnected ? '#9ca3af' : '#d97706'}
                          stopOpacity={0.04}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />

                    {!isDisconnected &&
                      displayedChartData.map((point: any, idx: number) => {
                        if (!point.nextTime || point.time === point.nextTime) return null;
                        const isExposed = Number(point.value) > 0;
                        return (
                          <ReferenceArea
                            key={`interval-band-${idx}`}
                            x1={point.time}
                            x2={point.nextTime}
                            fill={isExposed ? '#d97706' : '#475569'}
                            fillOpacity={isExposed ? 0.12 : 0.08}
                            ifOverflow="extendDomain"
                          />
                        );
                      })}

                    <ReferenceLine y={0} stroke="#cbd5e1" strokeDasharray="4 4" />
                    <XAxis
                      dataKey="time"
                      stroke="#9ca3af"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={35}
                    />
                    <YAxis
                      domain={graphDomain}
                      padding={{ top: 22, bottom: 22 }}
                      stroke="#6b7280"
                      fontSize={11}
                      fontWeight={600}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={tickFormatter}
                      width={56}
                    />
                    {!isDisconnected && <Tooltip content={renderCustomTooltip} />}
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={isDisconnected ? '#9ca3af' : '#d97706'}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#sunlightStateGradient)"
                      dot={
                        isDisconnected
                          ? false
                          : (props: any) => {
                              const { cx, cy, payload, index } = props;
                              if (cx == null || cy == null)
                                return <g key={`sunlight-empty-${index}`} />;
                              const isExposed = Number(payload?.value) > 0;
                              return (
                                <circle
                                  key={`sunlight-dot-${index}`}
                                  cx={cx}
                                  cy={cy}
                                  r={isExposed ? 5 : 4}
                                  fill={isExposed ? '#d97706' : '#475569'}
                                  stroke="#ffffff"
                                  strokeWidth={1.75}
                                />
                              );
                            }
                      }
                      activeDot={
                        isDisconnected
                          ? false
                          : {
                              r: 6,
                              fill: '#d97706',
                              stroke: '#ffffff',
                              strokeWidth: 2,
                            }
                      }
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                ) : (
                  <AreaChart
                    data={displayedChartData}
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
                      domain={isDisconnected && metricFilter === 'Temperature' ? [0, 40] : graphDomain}
                      ticks={graphTicks}
                      stroke="#9ca3af"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={tickFormatter}
                      width={46}
                    />
                    {!isDisconnected && <Tooltip content={renderCustomTooltip} />}
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={graphColor}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorGradient)"
                      dot={
                        !isDisconnected && displayedChartData.length <= 15
                          ? { r: 3, fill: graphColor, strokeWidth: 0 }
                          : false
                      }
                      activeDot={
                        isDisconnected
                          ? false
                          : { r: 5, fill: graphColor, stroke: '#ffffff', strokeWidth: 2 }
                      }
                      isAnimationActive={false}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </>
          )}
        </div>
      </div>
    </main>
  );
}