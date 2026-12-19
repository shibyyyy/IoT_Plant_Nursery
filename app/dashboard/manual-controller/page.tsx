// app/dashboard/manual-controller/page.tsx
'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';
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
  getManualControllerDeviceAction,
  LiveSensorReading,
  ActuatorState,
} from './actions';

type ParameterKey = 'Temperature' | 'Soil Moisture' | 'Sunlight' | 'Water Reservoir';
type StatusLevel = 'Safe' | 'Warning' | 'Danger';

type LiveActuatorUpdate = {
  pumpState?: boolean;
  shadeState?: boolean;
  pumpTimer?: number;
};

const DEFAULT_PARAMETER: ParameterKey = 'Temperature';
const DEFAULT_PUMP_TIMER = 30;
const MAX_LIVE_BUFFER_POINTS = 240;
const BUFFER_RETENTION_MS = 24 * 60 * 60 * 1000;
const REALTIME_DISCOVERY_CHANNEL = 'esp32-discovery';
const MANUAL_PUMP_WATER_MIN_PCT = 40;
const COMMAND_ACK_WINDOW_MS = 4000;
const ACTUATOR_SYNC_INTERVAL_MS = 4000;

const PARAMETER_OPTIONS: { key: ParameterKey; label: string }[] = [
  { key: 'Temperature', label: 'Temperature' },
  { key: 'Soil Moisture', label: 'Soil Moisture' },
  { key: 'Sunlight', label: 'Sunlight' },
  { key: 'Water Reservoir', label: 'Water Tank' },
];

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

function extractBroadcastPayload(raw: any, expectedDeviceId?: string | null): any | null {
  if (!raw || typeof raw !== 'object') return null;

  const payload =
    raw.payload && typeof raw.payload === 'object'
      ? raw.payload
      : raw.data && typeof raw.data === 'object'
      ? raw.data
      : raw;

  if (
    expectedDeviceId &&
    expectedDeviceId !== 'ESP32-WIFIMANAGER-AP' &&
    payload.deviceId &&
    String(payload.deviceId).trim() !== expectedDeviceId
  ) {
    return null;
  }

  return payload;
}

function parseBooleanState(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value > 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['on', 'true', '1', 'running', 'open', 'opened', 'active'].includes(normalized)) {
      return true;
    }
    if (['off', 'false', '0', 'closed', 'close', 'stopped', 'idle', 'inactive'].includes(normalized)) {
      return false;
    }
  }
  return undefined;
}

function parseWebSocketActuatorPayload(
  raw: any,
  expectedDeviceId?: string | null
): LiveActuatorUpdate | null {
  const payload = extractBroadcastPayload(raw, expectedDeviceId);
  if (!payload) return null;

  const rawPump =
    payload.pumpState ??
    payload.pump_state ??
    payload.pumpOn ??
    payload.pump_on ??
    payload.isPumpOn ??
    payload.is_pump_on ??
    payload.isManualPumpOn ??
    payload.pump_running ??
    payload.pumpStatus ??
    payload.pump_status ??
    payload.pump;

  const rawShade =
    payload.shadeState ??
    payload.shade_state ??
    payload.shadeOn ??
    payload.shade_on ??
    payload.isShadeOpen ??
    payload.is_shade_open ??
    payload.isShadeRunning ??
    payload.sunShadeState ??
    payload.sun_shade_state ??
    payload.sunshadeState ??
    payload.sunshade_state ??
    payload.shadeStatus ??
    payload.shade_status ??
    payload.sunshade ??
    payload.shade;

  const rawTimer =
    payload.pumpTimer ?? payload.pump_timer ?? payload.pumpDuration ?? payload.pump_duration;

  const pumpState = rawPump !== undefined ? parseBooleanState(rawPump) : undefined;
  const shadeState = rawShade !== undefined ? parseBooleanState(rawShade) : undefined;

  let pumpTimer: number | undefined;
  if (rawTimer !== undefined) {
    const parsedTimer = Number(rawTimer);
    if (Number.isFinite(parsedTimer) && parsedTimer >= 0 && parsedTimer <= 60) {
      pumpTimer = Math.round(parsedTimer);
    }
  }

  if (pumpState === undefined && shadeState === undefined && pumpTimer === undefined) {
    return null;
  }

  return { pumpState, shadeState, pumpTimer };
}

function parseWebSocketSensorPayload(
  raw: any,
  expectedDeviceId?: string | null
): LiveSensorReading | null {
  const payload = extractBroadcastPayload(raw, expectedDeviceId);
  if (!payload) return null;

  const rawTemp = payload.temperature ?? payload.temp ?? payload.t;
  const rawSoil =
    payload.soil ?? payload.soil_moisture ?? payload.soilMoisture ?? payload.moisture;
  const rawSun = payload.sunlight ?? payload.sun ?? payload.light ?? payload.is_sunny;
  const rawWater =
    payload.water_lvl ??
    payload.waterLvl ??
    payload.water_level ??
    payload.waterLevel ??
    payload.water ??
    payload.tank;

  if (
    rawTemp === undefined &&
    rawSoil === undefined &&
    rawSun === undefined &&
    rawWater === undefined
  ) {
    return null;
  }

  const temperature = Number(rawTemp ?? 0);
  const soil = Number(rawSoil ?? 0);
  const sunlight =
    typeof rawSun === 'boolean' ? (rawSun ? 1 : 0) : Number(rawSun ?? 0) > 0 ? 1 : 0;
  const water_lvl = Number(rawWater ?? 0);

  if (!Number.isFinite(temperature) || !Number.isFinite(soil) || !Number.isFinite(water_lvl)) {
    return null;
  }

  const now = Date.now();
  const isoTime = new Date(now).toISOString();

  return {
    temperature,
    soil,
    sunlight,
    water_lvl,
    timestamp: now,
    isoTime,
    source: 'esp32-websocket',
  };
}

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
  const [pumpTimer, setPumpTimer] = useState(DEFAULT_PUMP_TIMER);
  const [shadeState, setShadeState] = useState(false);
  const [isUpdatingPump, setIsUpdatingPump] = useState(false);
  const [isUpdatingShade, setIsUpdatingShade] = useState(false);
  const [actuatorSyncSource, setActuatorSyncSource] = useState<'esp32' | 'careact' | 'default'>(
    'default'
  );
  const [latestWaterLevel, setLatestWaterLevel] = useState<number | null>(null);

  const [selectedParameter, setSelectedParameter] = useState<ParameterKey>(DEFAULT_PARAMETER);
  const [liveBuffer, setLiveBuffer] = useState<LiveSensorReading[]>([]);
  const [isLivePaused, setIsLivePaused] = useState(false);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>(
    'connecting'
  );

  const isLivePausedRef = useRef(isLivePaused);
  useEffect(() => {
    isLivePausedRef.current = isLivePaused;
  }, [isLivePaused]);

  const activeDeviceIdRef = useRef<string | null>(activeDeviceId);
  useEffect(() => {
    activeDeviceIdRef.current = activeDeviceId;
  }, [activeDeviceId]);

  const isTogglingModeRef = useRef(isTogglingMode);
  useEffect(() => {
    isTogglingModeRef.current = isTogglingMode;
  }, [isTogglingMode]);

  const pumpStateRef = useRef(pumpState);
  useEffect(() => {
    pumpStateRef.current = pumpState;
  }, [pumpState]);

  const shadeStateRef = useRef(shadeState);
  useEffect(() => {
    shadeStateRef.current = shadeState;
  }, [shadeState]);

  const pumpTimerRef = useRef(pumpTimer);
  useEffect(() => {
    pumpTimerRef.current = pumpTimer;
  }, [pumpTimer]);

  const latestWaterLevelRef = useRef<number | null>(latestWaterLevel);
  useEffect(() => {
    latestWaterLevelRef.current = latestWaterLevel;
  }, [latestWaterLevel]);

  // Track whether ESP32 sends live actuator state over WebSocket (takes priority over CareAct)
  const hasLiveActuatorPumpRef = useRef(false);
  const hasLiveActuatorShadeRef = useRef(false);
  const hasLiveActuatorTimerRef = useRef(false);

  // Brief optimistic-update guards so stale in-flight frames never snap a toggle back
  const pendingPumpRef = useRef<{ target: boolean; expiresAt: number } | null>(null);
  const pendingShadeRef = useRef<{ target: boolean; expiresAt: number } | null>(null);
  const pendingTimerRef = useRef<{ target: number; expiresAt: number } | null>(null);

  // Sequence guard so older async sync responses cannot overwrite newer user actions
  const commandSeqRef = useRef(0);

  const isDisconnected = !isCheckingDevice && !hasConnectedDevice;
  const isFiltered = selectedParameter !== DEFAULT_PARAMETER;

  const resetEquipmentUi = useCallback(() => {
    hasLiveActuatorPumpRef.current = false;
    hasLiveActuatorShadeRef.current = false;
    hasLiveActuatorTimerRef.current = false;
    pendingPumpRef.current = null;
    pendingShadeRef.current = null;
    pendingTimerRef.current = null;
    pumpStateRef.current = false;
    shadeStateRef.current = false;
    pumpTimerRef.current = DEFAULT_PUMP_TIMER;
    setPumpState(false);
    setShadeState(false);
    setPumpTimer(DEFAULT_PUMP_TIMER);
    setActuatorSyncSource('default');
  }, []);

  const applyLiveActuatorPayload = useCallback((update: LiveActuatorUpdate) => {
    const now = Date.now();

    if (update.pumpState !== undefined) {
      hasLiveActuatorPumpRef.current = true;
      setActuatorSyncSource('esp32');
      const pending = pendingPumpRef.current;

      if (pending && now < pending.expiresAt) {
        if (update.pumpState === pending.target) {
          pendingPumpRef.current = null;
          if (pumpStateRef.current !== update.pumpState) {
            pumpStateRef.current = update.pumpState;
            setPumpState(update.pumpState);
          }
        }
      } else {
        pendingPumpRef.current = null;
        if (pumpStateRef.current !== update.pumpState) {
          pumpStateRef.current = update.pumpState;
          setPumpState(update.pumpState);
        }
      }
    }

    if (update.shadeState !== undefined) {
      hasLiveActuatorShadeRef.current = true;
      setActuatorSyncSource('esp32');
      const pending = pendingShadeRef.current;

      if (pending && now < pending.expiresAt) {
        if (update.shadeState === pending.target) {
          pendingShadeRef.current = null;
          if (shadeStateRef.current !== update.shadeState) {
            shadeStateRef.current = update.shadeState;
            setShadeState(update.shadeState);
          }
        }
      } else {
        pendingShadeRef.current = null;
        if (shadeStateRef.current !== update.shadeState) {
          shadeStateRef.current = update.shadeState;
          setShadeState(update.shadeState);
        }
      }
    }

    if (update.pumpTimer !== undefined) {
      hasLiveActuatorTimerRef.current = true;
      const pending = pendingTimerRef.current;

      if (pending && now < pending.expiresAt) {
        if (update.pumpTimer === pending.target) {
          pendingTimerRef.current = null;
          if (pumpTimerRef.current !== update.pumpTimer) {
            pumpTimerRef.current = update.pumpTimer;
            setPumpTimer(update.pumpTimer);
          }
        }
      } else {
        pendingTimerRef.current = null;
        if (pumpTimerRef.current !== update.pumpTimer) {
          pumpTimerRef.current = update.pumpTimer;
          setPumpTimer(update.pumpTimer);
        }
      }
    }
  }, []);

  const applyServerActuatorState = useCallback((state?: ActuatorState | null) => {
    if (!state) return;
    const now = Date.now();

    if (!hasLiveActuatorPumpRef.current) {
      const pending = pendingPumpRef.current;
      if (!pending || now >= pending.expiresAt) {
        pendingPumpRef.current = null;
        if (pumpStateRef.current !== state.pumpState) {
          pumpStateRef.current = state.pumpState;
          setPumpState(state.pumpState);
        }
      }
    }

    if (!hasLiveActuatorShadeRef.current) {
      const pending = pendingShadeRef.current;
      if (!pending || now >= pending.expiresAt) {
        pendingShadeRef.current = null;
        if (shadeStateRef.current !== state.shadeState) {
          shadeStateRef.current = state.shadeState;
          setShadeState(state.shadeState);
        }
      }
    }

    if (!hasLiveActuatorTimerRef.current) {
      const pending = pendingTimerRef.current;
      if (!pending || now >= pending.expiresAt) {
        pendingTimerRef.current = null;
        if (pumpTimerRef.current !== state.pumpTimer) {
          pumpTimerRef.current = state.pumpTimer;
          setPumpTimer(state.pumpTimer);
        }
      }
    }

    if (!hasLiveActuatorPumpRef.current && !hasLiveActuatorShadeRef.current) {
      setActuatorSyncSource(state.source === 'careact' ? 'careact' : 'default');
    }
  }, []);

  const appendWebSocketReading = useCallback(
    (incoming: LiveSensorReading, deviceIdOverride?: string | null) => {
      if (isLivePausedRef.current) return;

      setLiveBuffer((prev) => {
        const lastTs = prev.length > 0 ? prev[prev.length - 1].timestamp : 0;
        const normalizedTs = incoming.timestamp <= lastTs ? lastTs + 1 : incoming.timestamp;
        const sample: LiveSensorReading = {
          ...incoming,
          timestamp: normalizedTs,
          isoTime: new Date(normalizedTs).toISOString(),
        };

        const cutoff = Date.now() - BUFFER_RETENTION_MS;
        const updated = [...prev.filter((item) => item.timestamp >= cutoff), sample].slice(
          -MAX_LIVE_BUFFER_POINTS
        );

        const keyDevice = deviceIdOverride || activeDeviceIdRef.current;
        if (keyDevice && typeof window !== 'undefined') {
          try {
            sessionStorage.setItem(`sproutly:live-buffer:${keyDevice}`, JSON.stringify(updated));
          } catch {
            // Ignore storage quota errors
          }
        }
        return updated;
      });
    },
    []
  );

  // Restore current tab's WebSocket session buffer and reset per-device live actuator flags
  useEffect(() => {
    latestWaterLevelRef.current = null;
    setLatestWaterLevel(null);
    hasLiveActuatorPumpRef.current = false;
    hasLiveActuatorShadeRef.current = false;
    hasLiveActuatorTimerRef.current = false;
    pendingPumpRef.current = null;
    pendingShadeRef.current = null;
    pendingTimerRef.current = null;

    if (!activeDeviceId || typeof window === 'undefined') {
      setLiveBuffer([]);
      return;
    }
    try {
      const raw = sessionStorage.getItem(`sproutly:live-buffer:${activeDeviceId}`);
      if (!raw) {
        setLiveBuffer([]);
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cutoff = Date.now() - BUFFER_RETENTION_MS;
        const valid = parsed
          .filter(
            (item) =>
              item &&
              typeof item.timestamp === 'number' &&
              Number.isFinite(item.timestamp) &&
              item.timestamp >= cutoff &&
              typeof item.temperature === 'number' &&
              Number.isFinite(item.temperature) &&
              typeof item.soil === 'number' &&
              Number.isFinite(item.soil) &&
              typeof item.sunlight === 'number' &&
              Number.isFinite(item.sunlight) &&
              typeof item.water_lvl === 'number' &&
              Number.isFinite(item.water_lvl)
          )
          .slice(-MAX_LIVE_BUFFER_POINTS);
        setLiveBuffer(valid);
      }
    } catch {
      setLiveBuffer([]);
    }
  }, [activeDeviceId]);

  const syncConnectedDevice = useCallback(async () => {
    try {
      const res = await getManualControllerDeviceAction();
      if (res.error === 'Not authenticated') {
        window.location.href = '/';
        return;
      }
      const connected = Boolean(res.hasConnectedDevice && res.activeDeviceId);
      setHasConnectedDevice(connected);
      setActiveDeviceId(res.activeDeviceId ?? null);

      if (!connected) {
        latestWaterLevelRef.current = null;
        setLatestWaterLevel(null);
        setLiveBuffer([]);
        resetEquipmentUi();
      }
    } catch (err) {
      console.error('Device link check error:', err);
    } finally {
      setIsCheckingDevice(false);
    }
  }, [resetEquipmentUi]);

  const syncGlobalManualState = useCallback(async () => {
    const syncSeq = commandSeqRef.current;
    const res = await getGlobalManualStateAction();

    if (res.error === 'Not authenticated') {
      window.location.href = '/';
      return;
    }

    if (!res.success || syncSeq !== commandSeqRef.current) {
      return;
    }

    if (res.isManualActive) {
      if (res.holderAccID && res.currentAccID && res.holderAccID === res.currentAccID) {
        setIsManualControl(true);
        setIsLockedByOther(false);
        setLockHolderName(null);
      } else {
        setIsManualControl(false);
        setIsLockedByOther(true);
        setLockHolderName(res.holderUsername || 'Another user');
      }
    } else {
      setIsManualControl(false);
      setIsLockedByOther(false);
      setLockHolderName(null);
    }

    if (activeDeviceIdRef.current) {
      applyServerActuatorState(res.actuatorState);
    }
  }, [applyServerActuatorState]);

  useEffect(() => {
    setIsMounted(true);
    syncConnectedDevice();
    syncGlobalManualState();

    const handleDeviceSync = () => {
      syncConnectedDevice().then(() => syncGlobalManualState());
    };

    window.addEventListener('sproutly:device-changed', handleDeviceSync);

    return () => {
      window.removeEventListener('sproutly:device-changed', handleDeviceSync);
    };
  }, [syncConnectedDevice, syncGlobalManualState]);

  // Periodically sync manual lock ownership and fallback CareAct actuator state when visible
  useEffect(() => {
    if (!hasConnectedDevice || !activeDeviceId) return;

    const runSyncIfIdle = () => {
      if (document.visibilityState === 'visible' && !isTogglingModeRef.current) {
        syncGlobalManualState();
      }
    };

    const interval = setInterval(runSyncIfIdle, ACTUATOR_SYNC_INTERVAL_MS);
    window.addEventListener('focus', runSyncIfIdle);
    document.addEventListener('visibilitychange', runSyncIfIdle);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', runSyncIfIdle);
      document.removeEventListener('visibilitychange', runSyncIfIdle);
    };
  }, [hasConnectedDevice, activeDeviceId, syncGlobalManualState]);

  // Subscribe directly to Supabase Realtime WebSocket (`esp32-discovery` -> `sensor-live`)
  useEffect(() => {
    if (!hasConnectedDevice || !activeDeviceId) {
      setWsStatus('disconnected');
      return;
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      setWsStatus('disconnected');
      return;
    }

    setWsStatus('connecting');

    const realtimeClient = createClient(supabaseUrl, supabaseAnonKey);
    const channel = realtimeClient
      .channel(REALTIME_DISCOVERY_CHANNEL, {
        config: {
          broadcast: { ack: false, self: false },
        },
      })
      .on('broadcast', { event: 'sensor-live' }, (msg) => {
        // Apply actuator state BEFORE water level so an ESP32 auto-shutoff does not double-log OFF
        const actuatorUpdate = parseWebSocketActuatorPayload(msg, activeDeviceIdRef.current);
        if (actuatorUpdate) {
          applyLiveActuatorPayload(actuatorUpdate);
        }

        const parsed = parseWebSocketSensorPayload(msg, activeDeviceIdRef.current);
        if (parsed) {
          latestWaterLevelRef.current = parsed.water_lvl;
          setLatestWaterLevel(parsed.water_lvl);
          appendWebSocketReading(parsed, activeDeviceIdRef.current);
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setWsStatus('connected');
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setWsStatus('disconnected');
        }
      });

    return () => {
      realtimeClient.removeChannel(channel);
    };
  }, [hasConnectedDevice, activeDeviceId, appendWebSocketReading, applyLiveActuatorPayload]);

  const isWaitingForWaterLevel = hasConnectedDevice && latestWaterLevel === null;
  const isWaterLevelLow =
    latestWaterLevel !== null && latestWaterLevel < MANUAL_PUMP_WATER_MIN_PCT;
  const isPumpBlockedByWater = isWaitingForWaterLevel || isWaterLevelLow;
  const isPumpToggleDisabled =
    !isManualControl ||
    isLockedByOther ||
    isDisconnected ||
    isUpdatingPump ||
    (!pumpState && isPumpBlockedByWater);
  const isShadeToggleDisabled =
    !isManualControl || isLockedByOther || isDisconnected || isUpdatingShade;

  const formatWaterPct = (val: number) => val.toFixed(1).replace(/\.0$/, '');

  // Automatically turn OFF the manual pump toggle once water drops below 40%
  useEffect(() => {
    if (
      !hasConnectedDevice ||
      !isManualControl ||
      isLockedByOther ||
      !pumpState ||
      !pumpStateRef.current ||
      pendingPumpRef.current?.target === false ||
      latestWaterLevel === null ||
      latestWaterLevel >= MANUAL_PUMP_WATER_MIN_PCT
    ) {
      return;
    }

    // Flip synchronously so back-to-back 1s broadcasts cannot double-log CareAct
    commandSeqRef.current += 1;
    pendingPumpRef.current = { target: false, expiresAt: Date.now() + COMMAND_ACK_WINDOW_MS };
    pumpStateRef.current = false;
    setPumpState(false);
    setModeNotice(
      `Water pump automatically turned OFF because water level dropped below ${MANUAL_PUMP_WATER_MIN_PCT}% (${formatWaterPct(
        latestWaterLevel
      )}%).`
    );

    logCareActivityAction({ type: 'pump', state: false }).then((res) => {
      if (!res.success) {
        pendingPumpRef.current = null;
        if (res.error === 'Not authenticated' || res.lockExpired || res.lockedByOther) {
          setIsManualControl(false);
          if (res.actuatorState) {
            applyServerActuatorState(res.actuatorState);
          }
          syncGlobalManualState();
        }
        if (res.error) {
          setModeNotice(res.error);
        }
      } else if (!hasLiveActuatorPumpRef.current) {
        pendingPumpRef.current = null;
        applyServerActuatorState(res.actuatorState);
      }
    });
  }, [
    hasConnectedDevice,
    isManualControl,
    isLockedByOther,
    pumpState,
    latestWaterLevel,
    applyServerActuatorState,
    syncGlobalManualState,
  ]);

  const handleTogglePump = async () => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice || isUpdatingPump) return;
    const prevState = pumpStateRef.current;
    const newState = !prevState;

    if (newState && isPumpBlockedByWater) {
      setModeNotice(
        latestWaterLevel === null
          ? 'Waiting for live water tank reading before turning on the pump.'
          : `Water pump cannot be turned ON while water level is below ${MANUAL_PUMP_WATER_MIN_PCT}% (${formatWaterPct(
              latestWaterLevel
            )}%).`
      );
      return;
    }

    setModeNotice(null);
    commandSeqRef.current += 1;
    pendingPumpRef.current = { target: newState, expiresAt: Date.now() + COMMAND_ACK_WINDOW_MS };
    pumpStateRef.current = newState;
    setPumpState(newState);
    setIsUpdatingPump(true);

    const res = await logCareActivityAction({ type: 'pump', state: newState });
    setIsUpdatingPump(false);

    if (!res.success) {
      pendingPumpRef.current = null;
      if (!hasLiveActuatorPumpRef.current && res.actuatorState) {
        applyServerActuatorState(res.actuatorState);
      } else {
        pumpStateRef.current = prevState;
        setPumpState(prevState);
      }

      if (res.error === 'Not authenticated' || res.lockExpired || res.lockedByOther) {
        setIsManualControl(false);
        syncGlobalManualState();
      }
      if (res.error) {
        setModeNotice(res.error);
      }
    } else if (!hasLiveActuatorPumpRef.current) {
      pendingPumpRef.current = null;
      applyServerActuatorState(res.actuatorState);
    }
  };

  const handleAdjustTimer = async (amount: number) => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice) return;
    const prevTimer = pumpTimerRef.current;
    const nextTimer = prevTimer + amount;
    if (nextTimer < 0 || nextTimer > 60 || nextTimer === prevTimer) return;

    commandSeqRef.current += 1;
    pendingTimerRef.current = { target: nextTimer, expiresAt: Date.now() + COMMAND_ACK_WINDOW_MS };
    pumpTimerRef.current = nextTimer;
    setPumpTimer(nextTimer);

    const res = await logCareActivityAction({ type: 'pump_timer', seconds: nextTimer });
    if (!res.success) {
      pendingTimerRef.current = null;
      if (!hasLiveActuatorTimerRef.current && res.actuatorState) {
        applyServerActuatorState(res.actuatorState);
      } else {
        pumpTimerRef.current = prevTimer;
        setPumpTimer(prevTimer);
      }

      if (res.error === 'Not authenticated' || res.lockExpired || res.lockedByOther) {
        setIsManualControl(false);
        syncGlobalManualState();
      }
      if (res.error) {
        setModeNotice(res.error);
      }
    } else if (!hasLiveActuatorTimerRef.current) {
      pendingTimerRef.current = null;
      applyServerActuatorState(res.actuatorState);
    }
  };

  const handleToggleShade = async () => {
    if (!isManualControl || isLockedByOther || !hasConnectedDevice || isUpdatingShade) return;
    const prevState = shadeStateRef.current;
    const newState = !prevState;

    setModeNotice(null);
    commandSeqRef.current += 1;
    pendingShadeRef.current = { target: newState, expiresAt: Date.now() + COMMAND_ACK_WINDOW_MS };
    shadeStateRef.current = newState;
    setShadeState(newState);
    setIsUpdatingShade(true);

    const res = await logCareActivityAction({ type: 'shade', state: newState });
    setIsUpdatingShade(false);

    if (!res.success) {
      pendingShadeRef.current = null;
      if (!hasLiveActuatorShadeRef.current && res.actuatorState) {
        applyServerActuatorState(res.actuatorState);
      } else {
        shadeStateRef.current = prevState;
        setShadeState(prevState);
      }

      if (res.error === 'Not authenticated' || res.lockExpired || res.lockedByOther) {
        setIsManualControl(false);
        syncGlobalManualState();
      }
      if (res.error) {
        setModeNotice(res.error);
      }
    } else if (!hasLiveActuatorShadeRef.current) {
      pendingShadeRef.current = null;
      applyServerActuatorState(res.actuatorState);
    }
  };

  const handleToggleMode = async () => {
    if (isLockedByOther || isTogglingMode || !hasConnectedDevice) return;

    commandSeqRef.current += 1;
    setIsTogglingMode(true);
    setModeNotice(null);

    const newState = !isManualControl;
    const res = await handleModeToggleAction(newState);
    setIsTogglingMode(false);

    if (!res.success) {
      setModeNotice(res.error || 'Unable to switch control mode.');
      if (res.actuatorState) {
        applyServerActuatorState(res.actuatorState);
      }
      await syncGlobalManualState();
      return;
    }

    setIsManualControl(newState);
    if (res.actuatorState) {
      applyServerActuatorState(res.actuatorState);
    }
    await syncGlobalManualState();
  };

  const handleSelectParameter = (nextParam: ParameterKey) => {
    if (nextParam === selectedParameter) return;
    setSelectedParameter(nextParam);
  };

  const handleBackToLive = () => {
    setSelectedParameter(DEFAULT_PARAMETER);
    setIsLivePaused(false);
  };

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

  const disconnectedPlaceholderChartData = useMemo(
    () => [
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
      { time: '--:--', value: 0 },
    ],
    []
  );

  const normalizedChartData = useMemo(() => {
    return liveBuffer.map((sample) => {
      let rawVal = 0;
      switch (selectedParameter) {
        case 'Temperature':
          rawVal = sample.temperature;
          break;
        case 'Soil Moisture':
          rawVal = sample.soil;
          break;
        case 'Sunlight':
          rawVal = sample.sunlight;
          break;
        case 'Water Reservoir':
          rawVal = sample.water_lvl;
          break;
      }

      const date = new Date(sample.timestamp);
      const dateLabel = date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
      const timeLabel = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });

      return {
        timestamp: sample.timestamp,
        time: `${dateLabel}, ${timeLabel}`,
        value:
          selectedParameter === 'Sunlight'
            ? rawVal > 0
              ? 1
              : 0
            : Number(rawVal.toFixed(1)),
      };
    });
  }, [liveBuffer, selectedParameter]);

  const displayedChartData = isDisconnected
    ? disconnectedPlaceholderChartData
    : normalizedChartData;

  const { activeGraphColor, currentStatus, chartSummary } = useMemo(() => {
    if (isDisconnected || normalizedChartData.length === 0) {
      return {
        activeGraphColor: isDisconnected ? '#6b7280' : STATUS_COLORS.Safe,
        currentStatus: null as StatusLevel | null,
        chartSummary: null,
      };
    }

    const latestVal = normalizedChartData[normalizedChartData.length - 1].value as number;
    const status = evaluateStatus(latestVal);
    const color = STATUS_COLORS[status];

    if (selectedParameter === 'Sunlight') {
      const exposedCount = normalizedChartData.filter((d) => d.value === 1).length;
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

    const values = normalizedChartData.map((d) => d.value as number);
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
  }, [isDisconnected, normalizedChartData, selectedParameter, evaluateStatus]);

  const renderCustomTooltip = ({ active, payload, label }: any) => {
    if (isDisconnected || !active || !payload || !payload.length) return null;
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

      {/* Mode Banner */}
      <div
        className={`space-y-2 transition-all duration-500 ${
          isDisconnected ? 'grayscale opacity-75' : ''
        }`}
      >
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
              {isDisconnected
                ? 'No ESP32 device connected yet (Controls Disabled)'
                : isLockedByOther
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
              disabled={isLockedByOther || isTogglingMode || isDisconnected}
              className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none shrink-0 ${
                isLockedByOther || isTogglingMode || isDisconnected
                  ? 'opacity-50 cursor-not-allowed bg-gray-300'
                  : isManualControl
                  ? 'bg-green-500 cursor-pointer'
                  : 'bg-gray-300 cursor-pointer'
              }`}
            >
              <div
                className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                  isManualControl && !isDisconnected ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {modeNotice && !isDisconnected && (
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

      {/* Equipment Controls */}
      <div
        className={`transition-all duration-300 ${
          isDisconnected
            ? 'grayscale opacity-65 pointer-events-none select-none'
            : !isManualControl || isLockedByOther
            ? 'opacity-65 pointer-events-none select-none'
            : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-2.5 mb-4">
          <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
            Equipment controls
          </h2>
          {!isDisconnected && actuatorSyncSource !== 'default' && (
            <span
              className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                actuatorSyncSource === 'esp32'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-gray-100 border-gray-200 text-gray-600'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  actuatorSyncSource === 'esp32' ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'
                }`}
              />
              <span>
                {actuatorSyncSource === 'esp32'
                  ? 'Synced with ESP32'
                  : 'Synced from Care Activity'}
              </span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          {/* Water Pump Card */}
          <div className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between min-h-40 sm:min-h-44 gap-3 transition-shadow hover:shadow-md">
            <div className="flex justify-between items-start gap-2">
              <div className="space-y-1">
                <span className="font-bold text-gray-900 text-base sm:text-lg block">Water pump</span>
                {hasConnectedDevice && isWaterLevelLow && latestWaterLevel !== null && (
                  <span className="inline-block text-[11px] font-semibold text-red-600">
                    Tank below {MANUAL_PUMP_WATER_MIN_PCT}% ({formatWaterPct(latestWaterLevel)}%) — trigger disabled
                  </span>
                )}
                {hasConnectedDevice && isWaitingForWaterLevel && (
                  <span className="inline-block text-[11px] font-medium text-gray-500">
                    Waiting for live water tank reading...
                  </span>
                )}
              </div>
              <div className="flex items-center space-x-2 bg-gray-50 border border-gray-100 px-2.5 py-1.5 rounded-lg shrink-0">
                <span className="text-[10px] sm:text-xs font-bold text-gray-800 flex items-center uppercase tracking-wide">
                  {pumpState && !isDisconnected ? (
                    <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span>
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>
                  )}
                  {pumpState && !isDisconnected ? 'ON' : 'OFF'}
                </span>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <button
                  type="button"
                  onClick={handleTogglePump}
                  disabled={isPumpToggleDisabled}
                  title={
                    !pumpState && isWaterLevelLow
                      ? `Disabled: water level is below ${MANUAL_PUMP_WATER_MIN_PCT}%`
                      : !pumpState && isWaitingForWaterLevel
                      ? 'Waiting for live water tank reading'
                      : undefined
                  }
                  className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none ${
                    pumpState && !isDisconnected ? 'bg-green-500' : 'bg-gray-200'
                  } ${
                    isPumpToggleDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                      pumpState && !isDisconnected ? 'translate-x-5' : 'translate-x-0'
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
                  disabled={!isManualControl || isLockedByOther || isDisconnected}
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
                  disabled={!isManualControl || isLockedByOther || isDisconnected}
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
                  {shadeState && !isDisconnected ? (
                    <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5"></span>
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-gray-400 mr-1.5"></span>
                  )}
                  {shadeState && !isDisconnected ? 'RUNNING' : 'CLOSED'}
                </span>
                <div className="h-4 w-px bg-gray-200 mx-1"></div>
                <button
                  type="button"
                  onClick={handleToggleShade}
                  disabled={isShadeToggleDisabled}
                  className={`w-11 h-6 rounded-full transition-colors flex items-center px-1 focus:outline-none ${
                    shadeState && !isDisconnected ? 'bg-green-500' : 'bg-gray-200'
                  } ${
                    isShadeToggleDisabled
                      ? 'opacity-60 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <div
                    className={`w-4 h-4 bg-white rounded-full shadow-sm transform transition-transform ${
                      shadeState && !isDisconnected ? 'translate-x-5' : 'translate-x-0'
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

      {/* LIVE WEBSOCKET SENSOR TELEMETRY CHART */}
      <div
        className={`bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm mt-8 space-y-5 transition-all duration-500 ${
          isDisconnected ? 'grayscale opacity-80' : ''
        }`}
      >
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900">Environment</h2>

              {isDisconnected ? (
                <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-gray-100 border-gray-200 text-gray-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                  <span>No Device</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsLivePaused((prev) => !prev)}
                  title={
                    isLivePaused
                      ? 'Resume WebSocket sensor stream'
                      : 'Pause WebSocket sensor stream'
                  }
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    isLivePaused
                      ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                      : wsStatus === 'connected'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                      : 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isLivePaused
                        ? 'bg-amber-500'
                        : wsStatus === 'connected'
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-sky-500 animate-pulse'
                    }`}
                  />
                  <span>
                    {isLivePaused
                      ? 'Paused'
                      : wsStatus === 'connected'
                      ? 'Live'
                      : 'Connecting WS...'}
                  </span>
                </button>
              )}

              {!isDisconnected && (isFiltered || isLivePaused) && (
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
                  <span>{isFiltered ? 'Reset view · Live' : 'Resume live'}</span>
                </button>
              )}

              {!isDisconnected && currentStatus && !isCheckingDevice && (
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
                {isDisconnected ? (
                  <>· 0 readings · No ESP32 device connected yet</>
                ) : (
                  <>
                    · WebSocket reading
                    {normalizedChartData.length === 1 ? '' : 's'}
                    {activeDeviceId ? ` · Sensor: ${activeDeviceId}` : ''}
                  </>
                )}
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
                        style={{ backgroundColor: isDisconnected ? '#9ca3af' : activeGraphColor }}
                      />
                    )}
                    <span>{param.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Summary Strip */}
        {!isCheckingDevice && (isDisconnected || chartSummary) && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            {isDisconnected ? (
              selectedParameter === 'Sunlight' ? (
                <>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Latest
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Shaded Intervals
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Exposed Intervals
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Exposure Frequency
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Latest
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Low
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Avg
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                  <div className="bg-gray-50/80 border border-gray-200/70 rounded-xl px-3.5 py-2.5">
                    <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                      Peak
                    </span>
                    <span className="text-sm sm:text-base font-bold text-gray-500">--</span>
                  </div>
                </>
              )
            ) : chartSummary?.isSunlight ? (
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
                    Exposure Frequency
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.exposurePct}%
                  </span>
                </div>
              </>
            ) : chartSummary ? (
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
                    Low
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.min}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Avg
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.avg}
                    {graphUnit}
                  </span>
                </div>
                <div className="bg-gray-50/80 border border-gray-100 rounded-xl px-3.5 py-2.5">
                  <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                    Peak
                  </span>
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {chartSummary.max}
                    {graphUnit}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* Chart Canvas */}
        <div className="w-full h-64 sm:h-80 bg-gray-50/50 border border-gray-100 rounded-xl p-3 sm:p-4 relative">
          {isCheckingDevice ? (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium">
              Checking connected ESP32 device...
            </div>
          ) : displayedChartData.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400 font-medium text-center px-4">
              Waiting for live {selectedParameter.toLowerCase()} WebSocket data from sensor
              {activeDeviceId ? ` (${activeDeviceId})` : ''}...
            </div>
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
                {selectedParameter === 'Sunlight' ? (
                  <BarChart
                    data={displayedChartData}
                    margin={{ top: 12, right: 16, left: 4, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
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
                      ticks={graphTicks}
                      stroke="#9ca3af"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={tickFormatter}
                      width={54}
                    />
                    {!isDisconnected && (
                      <Tooltip content={renderCustomTooltip} cursor={{ fill: '#f3f4f6' }} />
                    )}
                    <Bar
                      dataKey="value"
                      fill={isDisconnected ? '#9ca3af' : activeGraphColor}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                  </BarChart>
                ) : (
                  <AreaChart
                    data={displayedChartData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="dynamicGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor={isDisconnected ? '#9ca3af' : activeGraphColor}
                          stopOpacity={0.3}
                        />
                        <stop
                          offset="95%"
                          stopColor={isDisconnected ? '#9ca3af' : activeGraphColor}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                    <XAxis
                      dataKey="time"
                      stroke="#9ca3af"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={35}
                    />
                    <YAxis
                      domain={
                        isDisconnected && selectedParameter === 'Temperature'
                          ? [0, 40]
                          : graphDomain
                      }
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
                      stroke={isDisconnected ? '#9ca3af' : activeGraphColor}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#dynamicGradient)"
                      dot={
                        !isDisconnected && displayedChartData.length <= 20
                          ? { r: 3, fill: activeGraphColor, strokeWidth: 0 }
                          : false
                      }
                      activeDot={
                        isDisconnected
                          ? false
                          : {
                              r: 5,
                              fill: activeGraphColor,
                              stroke: '#ffffff',
                              strokeWidth: 2,
                            }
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