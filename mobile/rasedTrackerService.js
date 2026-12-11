import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { getPendingGpsEvents, markEventsAsSynced, saveGpsEventLocally } from './rasedDb';

export const SUPABASE_URL = 'https://ynlgjfkydubavhmokllq.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable__QgihIo6T39FDXhKS0pKCg_q0UUWpPU';

export async function isNetworkAvailable() {
  const state = await Network.getNetworkStateAsync();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

export async function readDeviceTelemetry() {
  let batteryLevel = null;
  let isCharging = false;
  try {
    const lvl = await Battery.getBatteryLevelAsync();
    if (typeof lvl === 'number' && lvl >= 0) batteryLevel = Math.round(lvl * 100);
    const pState = await Battery.getPowerStateAsync();
    isCharging = pState.batteryState === Battery.BatteryState.CHARGING;
  } catch {}
  return { batteryLevel, isCharging };
}

export async function captureHighPrecisionPoint({ targetCode, targetName, category = 'ميداني' }) {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') {
    throw new Error('لم يتم منح إذن الوصول إلى موقع GPS');
  }

  const loc = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.BestForNavigation,
    mayShowUserSettingsDialog: true,
  });

  const online = await isNetworkAvailable();
  const dev = await readDeviceTelemetry();

  const saved = saveGpsEventLocally({
    targetCode,
    targetName,
    category,
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    accuracy: loc.coords.accuracy,
    speed: loc.coords.speed != null ? Math.max(0, loc.coords.speed * 3.6) : 0,
    heading: loc.coords.heading,
    altitude: loc.coords.altitude,
    batteryLevel: dev.batteryLevel,
    isCharging: dev.isCharging,
    capturedAt: new Date(loc.timestamp || Date.now()).toISOString(),
    isOfflineCaptured: !online,
  });

  let syncStatus = { synced: 0, online };
  if (online) {
    syncStatus = await syncPendingToSupabase();
  }

  return { saved, syncStatus, online };
}

export async function syncPendingToSupabase() {
  const online = await isNetworkAvailable();
  if (!online) return { synced: 0, online: false, state: 'OFFLINE' };

  const pending = getPendingGpsEvents();
  if (!pending.length) return { synced: 0, online: true, state: 'UP_TO_DATE' };

  const payload = pending.map((item) => ({
    event_id: item.event_id,
    target_code: item.target_code,
    target_name: item.target_name,
    category: item.category || 'ميداني',
    latitude: item.latitude,
    longitude: item.longitude,
    accuracy: item.accuracy ?? 5,
    speed: item.speed ?? 0,
    heading: item.heading,
    altitude: item.altitude,
    battery_level: item.battery_level,
    is_charging: Boolean(item.is_charging),
    source_type: item.is_offline_captured ? 'GPS_OFFLINE_SYNCED' : 'GPS_HIGH_ACCURACY',
    captured_at: item.captured_at,
    is_offline_synced: Boolean(item.is_offline_captured),
  }));

  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rased_sync_events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ p_events: payload }),
  });

  if (!res.ok) {
    throw new Error(`فشل إرسال البيانات إلى Supabase (${res.status})`);
  }

  const ids = pending.map((p) => p.event_id);
  markEventsAsSynced(ids);
  return { synced: ids.length, online: true, state: 'SYNCED' };
}
