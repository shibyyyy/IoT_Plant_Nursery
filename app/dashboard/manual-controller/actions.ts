// app/dashboard/manual-controller/actions.ts
'use server';

import { revalidatePath } from 'next/cache';
import { getSavedEsp32LinkAction } from '../actions';
import { getSupabaseAdmin, requireAuthenticatedUser } from '../rbac';

const MANUAL_LOCK_TIMEOUT_SECONDS = 100;
const DEFAULT_PUMP_TIMER_SECONDS = 30;
const CAREACT_SYNC_LIMIT = 100;

export interface LiveSensorReading {
  id?: string | number;
  temperature: number;
  soil: number;
  sunlight: number;
  water_lvl: number;
  timestamp: number;
  isoTime: string;
  source: 'esp32-websocket';
}

export interface ActuatorState {
  pumpState: boolean;
  shadeState: boolean;
  pumpTimer: number;
  source: 'careact' | 'default';
  updatedAt: string | null;
}

export type ManualCareCommand =
  | { type: 'pump'; state: boolean }
  | { type: 'shade'; state: boolean }
  | { type: 'pump_timer'; seconds: number };

const DEFAULT_ACTUATOR_STATE: ActuatorState = {
  pumpState: false,
  shadeState: false,
  pumpTimer: DEFAULT_PUMP_TIMER_SECONDS,
  source: 'default',
  updatedAt: null,
};

function formatCareCommandDescription(command: ManualCareCommand): string | null {
  if (!command || typeof command !== 'object') return null;

  if (command.type === 'pump' && typeof command.state === 'boolean') {
    return `Water pump turned ${command.state ? 'ON' : 'OFF'}`;
  }

  if (command.type === 'shade' && typeof command.state === 'boolean') {
    return `Sun shade set to ${command.state ? 'RUNNING' : 'CLOSED'}`;
  }

  if (
    command.type === 'pump_timer' &&
    typeof command.seconds === 'number' &&
    Number.isFinite(command.seconds)
  ) {
    const rounded = Math.round(command.seconds);
    if (rounded >= 0 && rounded <= 60) {
      return `Water pump timer adjusted to ${rounded} seconds`;
    }
  }

  return null;
}

async function getActiveDeviceId(): Promise<string | null> {
  try {
    const savedRes = await getSavedEsp32LinkAction();
    const deviceId = savedRes?.success ? savedRes.savedDevice?.deviceId ?? null : null;
    if (!deviceId || deviceId === 'ESP32-WIFIMANAGER-AP') {
      return null;
    }
    return deviceId;
  } catch (err: any) {
    console.error('Error resolving active device_id:', err?.code || err?.message || 'Unknown error');
    return null;
  }
}

async function resolveCurrentActuatorState(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  activeDeviceId: string | null
): Promise<ActuatorState> {
  if (!activeDeviceId) {
    return { ...DEFAULT_ACTUATOR_STATE };
  }

  const { data, error } = await supabase
    .from('CareAct')
    .select('desc, created_at')
    .eq('device_id', activeDeviceId)
    .order('created_at', { ascending: false })
    .limit(CAREACT_SYNC_LIMIT);

  if (error || !Array.isArray(data) || data.length === 0) {
    if (error) {
      console.error(
        'Error resolving actuator state from CareAct:',
        error.code || error.message || 'Unknown error'
      );
    }
    return { ...DEFAULT_ACTUATOR_STATE };
  }

  let pumpState = false;
  let shadeState = false;
  let pumpTimer = DEFAULT_PUMP_TIMER_SECONDS;
  let pumpResolved = false;
  let shadeResolved = false;
  let timerResolved = false;
  let updatedAt: string | null = null;

  for (const row of data) {
    const desc = typeof row?.desc === 'string' ? row.desc.trim() : '';
    if (!desc) continue;
    const lower = desc.toLowerCase();

    if (!timerResolved) {
      const timerMatch = desc.match(/water pump timer adjusted to\s+(\d+)\s*seconds?/i);
      if (timerMatch) {
        const parsedTimer = Number(timerMatch[1]);
        if (Number.isFinite(parsedTimer) && parsedTimer >= 0 && parsedTimer <= 60) {
          pumpTimer = Math.round(parsedTimer);
          timerResolved = true;
          if (!updatedAt) updatedAt = row.created_at ?? null;
        }
      }
    }

    const isAutoReset =
      lower.includes('equipment reset to off') ||
      lower.includes('switched to automatic control') ||
      lower.includes('reverted to automatic control');

    if (isAutoReset) {
      if (!pumpResolved) {
        pumpState = false;
        pumpResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      }
      if (!shadeResolved) {
        shadeState = false;
        shadeResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      }
    }

    if (!pumpResolved && lower.includes('water pump') && !lower.includes('timer')) {
      if (lower.includes('turned off') || lower.includes('blocked') || lower.includes('stopped')) {
        pumpState = false;
        pumpResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      } else if (lower.includes('turned on')) {
        pumpState = true;
        pumpResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      }
    }

    if (!shadeResolved && (lower.includes('sun shade') || lower.includes('sunshade'))) {
      if (
        lower.includes('closed') ||
        lower.includes('set to off') ||
        lower.includes('turned off') ||
        lower.includes('stopped')
      ) {
        shadeState = false;
        shadeResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      } else if (
        lower.includes('running') ||
        lower.includes('open') ||
        lower.includes('set to on') ||
        lower.includes('turned on')
      ) {
        shadeState = true;
        shadeResolved = true;
        if (!updatedAt) updatedAt = row.created_at ?? null;
      }
    }

    if (pumpResolved && shadeResolved && timerResolved) {
      break;
    }
  }

  return {
    pumpState,
    shadeState,
    pumpTimer,
    source: pumpResolved || shadeResolved || timerResolved ? 'careact' : 'default',
    updatedAt,
  };
}

export async function getManualControllerDeviceAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return {
        success: false,
        hasConnectedDevice: false,
        activeDeviceId: null,
        activeDeviceName: null,
        error: 'Not authenticated',
      };
    }

    const savedRes = await getSavedEsp32LinkAction();
    const savedDevice = savedRes?.success ? savedRes.savedDevice ?? null : null;
    const activeDeviceId = savedDevice?.deviceId ?? null;

    return {
      success: true,
      hasConnectedDevice: Boolean(activeDeviceId),
      activeDeviceId,
      activeDeviceName: savedDevice?.name ?? activeDeviceId,
    };
  } catch (err: any) {
    console.error(
      'Error checking connected ESP32 device:',
      err?.code || err?.message || 'Unknown error'
    );
    return {
      success: false,
      hasConnectedDevice: false,
      activeDeviceId: null,
      activeDeviceName: null,
    };
  }
}

export async function getGlobalManualStateAction() {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) {
      return {
        success: false,
        isManualActive: false,
        holderAccID: null,
        holderUsername: null,
        currentAccID: null,
        actuatorState: null,
        error: 'Not authenticated',
      };
    }

    const currentAccID = auth.user.AccID;
    const supabase = getSupabaseAdmin();
    const [activeDeviceId, activeHoldersRes] = await Promise.all([
      getActiveDeviceId(),
      supabase
        .from('UserAcc')
        .select('AccID, username, is_global_manual, manual_updated_at')
        .eq('is_global_manual', true)
        .order('manual_updated_at', { ascending: false }),
    ]);

    if (activeHoldersRes.error) throw activeHoldersRes.error;

    const holders = Array.isArray(activeHoldersRes.data) ? activeHoldersRes.data : [];
    if (holders.length === 0) {
      const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
      return {
        success: true,
        isManualActive: false,
        holderAccID: null,
        holderUsername: null,
        currentAccID,
        actuatorState,
      };
    }

    const primary = holders[0];
    const nowMs = Date.now();
    const lastUpdatedMs = primary.manual_updated_at
      ? new Date(primary.manual_updated_at).getTime()
      : 0;
    const elapsedSeconds = (nowMs - lastUpdatedMs) / 1000;

    if (!lastUpdatedMs || elapsedSeconds > MANUAL_LOCK_TIMEOUT_SECONDS) {
      const holderIds = holders.map((h) => h.AccID);
      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .in('AccID', holderIds);

      const timeoutDesc = `System automatically reverted to Automatic control due to ${MANUAL_LOCK_TIMEOUT_SECONDS}s timeout (Equipment reset to OFF)`;
      const nowIso = new Date(nowMs).toISOString();

      if (activeDeviceId) {
        await supabase.from('CareAct').insert([
          {
            desc: timeoutDesc,
            AccID: primary.AccID,
            device_id: activeDeviceId,
            created_at: nowIso,
          },
        ]);
        revalidatePath('/dashboard/care-activity');
      }

      const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
      return {
        success: true,
        isManualActive: false,
        holderAccID: null,
        holderUsername: null,
        currentAccID,
        actuatorState,
      };
    }

    if (holders.length > 1) {
      const duplicateIds = holders.slice(1).map((h) => h.AccID);
      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .in('AccID', duplicateIds);
    }

    const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
    return {
      success: true,
      isManualActive: true,
      holderAccID: primary.AccID,
      holderUsername: primary.username,
      currentAccID,
      actuatorState,
    };
  } catch (err: any) {
    console.error(
      'Error fetching global manual state:',
      err?.code || err?.message || 'Unknown error'
    );
    return {
      success: false,
      isManualActive: false,
      holderAccID: null,
      holderUsername: null,
      currentAccID: null,
      actuatorState: null,
    };
  }
}

export async function handleModeToggleAction(isManual: boolean) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) return { success: false, error: 'Not authenticated' };

    const accID = auth.user.AccID;
    const supabase = getSupabaseAdmin();
    const activeDeviceId = await getActiveDeviceId();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (isManual) {
      const { data: activeHolders, error: holderError } = await supabase
        .from('UserAcc')
        .select('AccID, username, manual_updated_at')
        .eq('is_global_manual', true)
        .order('manual_updated_at', { ascending: false });

      if (holderError) throw holderError;

      const otherActiveHolder = (activeHolders || []).find((holder) => {
        if (holder.AccID === accID) return false;
        const updatedMs = holder.manual_updated_at
          ? new Date(holder.manual_updated_at).getTime()
          : 0;
        return updatedMs > 0 && (nowMs - updatedMs) / 1000 <= MANUAL_LOCK_TIMEOUT_SECONDS;
      });

      if (otherActiveHolder) {
        const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
        return {
          success: false,
          lockedByOther: true,
          holderUsername: otherActiveHolder.username,
          error: `Manual override is currently active and locked by '${otherActiveHolder.username}'.`,
          actuatorState,
        };
      }

      await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .neq('AccID', accID)
        .eq('is_global_manual', true);

      const { error: lockError } = await supabase
        .from('UserAcc')
        .update({ is_global_manual: true, manual_updated_at: nowIso })
        .eq('AccID', accID);

      if (lockError) throw lockError;
    } else {
      const { error: releaseError } = await supabase
        .from('UserAcc')
        .update({ is_global_manual: false, manual_updated_at: null })
        .eq('AccID', accID);

      if (releaseError) throw releaseError;
    }

    const description = isManual
      ? 'System switched to Manual control'
      : 'System switched to Automatic control (Equipment reset to OFF)';

    if (activeDeviceId) {
      await supabase.from('CareAct').insert([
        {
          desc: description,
          AccID: accID,
          device_id: activeDeviceId,
          created_at: nowIso,
        },
      ]);
      revalidatePath('/dashboard/care-activity');
    }

    const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
    return { success: true, actuatorState };
  } catch (err: any) {
    console.error(
      'Unexpected error in server action:',
      err?.code || err?.message || 'Unknown error'
    );
    return { success: false, error: 'Failed to toggle control mode.' };
  }
}

export async function logCareActivityAction(command: ManualCareCommand) {
  try {
    const auth = await requireAuthenticatedUser();
    if (!auth.authorized) return { success: false, error: 'Not authenticated' };

    const accID = auth.user.AccID;
    const cleanDesc = formatCareCommandDescription(command);
    if (!cleanDesc) {
      return { success: false, error: 'Invalid activity command.' };
    }

    const activeDeviceId = await getActiveDeviceId();
    if (!activeDeviceId) {
      return { success: false, error: 'No connected device found for care activity.' };
    }

    const supabase = getSupabaseAdmin();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const { data: lockRows, error: lockCheckError } = await supabase
      .from('UserAcc')
      .select('AccID, username, is_global_manual, manual_updated_at')
      .or(`AccID.eq.${accID},is_global_manual.eq.true`);

    if (lockCheckError) throw lockCheckError;

    const rows = Array.isArray(lockRows) ? lockRows : [];
    const myRow = rows.find((r) => r.AccID === accID);
    const otherActiveHolder = rows.find((r) => {
      if (r.AccID === accID || !r.is_global_manual) return false;
      const updatedMs = r.manual_updated_at ? new Date(r.manual_updated_at).getTime() : 0;
      return updatedMs > 0 && (nowMs - updatedMs) / 1000 <= MANUAL_LOCK_TIMEOUT_SECONDS;
    });

    const myUpdatedMs = myRow?.manual_updated_at
      ? new Date(myRow.manual_updated_at).getTime()
      : 0;
    const isMyLockValid =
      Boolean(myRow?.is_global_manual) &&
      myUpdatedMs > 0 &&
      (nowMs - myUpdatedMs) / 1000 <= MANUAL_LOCK_TIMEOUT_SECONDS;

    if (!isMyLockValid) {
      if (myRow?.is_global_manual) {
        await supabase
          .from('UserAcc')
          .update({ is_global_manual: false, manual_updated_at: null })
          .eq('AccID', accID);

        await supabase.from('CareAct').insert([
          {
            desc: `System automatically reverted to Automatic control due to ${MANUAL_LOCK_TIMEOUT_SECONDS}s timeout (Equipment reset to OFF)`,
            AccID: accID,
            device_id: activeDeviceId,
            created_at: nowIso,
          },
        ]);
        revalidatePath('/dashboard/care-activity');
      }

      const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);

      if (otherActiveHolder) {
        return {
          success: false,
          lockedByOther: true,
          holderUsername: otherActiveHolder.username,
          error: `Manual control is currently locked by '${otherActiveHolder.username}'.`,
          actuatorState,
        };
      }

      return {
        success: false,
        lockExpired: true,
        error: 'Manual control is not active or has expired. Switch back to Manual mode first.',
        actuatorState,
      };
    }

    await supabase
      .from('UserAcc')
      .update({ manual_updated_at: nowIso })
      .eq('AccID', accID)
      .eq('is_global_manual', true);

    const { error: insertError } = await supabase.from('CareAct').insert([
      {
        desc: cleanDesc,
        AccID: accID,
        device_id: activeDeviceId,
        created_at: nowIso,
      },
    ]);

    if (insertError) throw insertError;

    revalidatePath('/dashboard/care-activity');
    const actuatorState = await resolveCurrentActuatorState(supabase, activeDeviceId);
    return { success: true, actuatorState };
  } catch (err: any) {
    console.error(
      'Unexpected error in server action:',
      err?.code || err?.message || 'Unknown error'
    );
    return { success: false, error: 'Failed to log care activity.' };
  }
}