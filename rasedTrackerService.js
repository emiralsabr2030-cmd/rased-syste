import * as Location from 'expo-location';
import * as Network from 'expo-network';
import { getPendingGpsEvents, markEventsAsSynced, saveGpsEventLocally } from './rasedDb';

// ضع رابط مشروع Supabase ومفتاح Anon Key هنا
export const SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
export const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

export async function checkNetworkReachability() {
  const state = await Network.getNetworkStateAsync();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

export async function captureAndStoreRealGps({ targetCode, targetName }) {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('تم رفض صلاحية الوصول إلى موقع GPS من الجهاز');
  }

  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  const isOnline = await checkNetworkReachability();

  const savedRecord = await saveGpsEventLocally({
    targetCode,
    targetName,
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
    speed: position.coords.speed,
    isOfflineCaptured: !isOnline,
  });

  let syncResult = { synced: 0, online: isOnline };
  if (isOnline) {
    syncResult = await syncPendingEventsToServer();
  }

  return { savedRecord, syncResult, isOnline };
}

export async function syncPendingEventsToServer() {
  const isOnline = await checkNetworkReachability();
  if (!isOnline) return { synced: 0, online: false, status: 'OFFLINE' };
  if (!SUPABASE_URL.startsWith('https://') || SUPABASE_URL.includes('YOUR-PROJECT')) {
    return { synced: 0, online: true, status: 'CONFIG_REQUIRED' };
  }

  const pending = await getPendingGpsEvents();
  if (pending.length === 0) return { synced: 0, online: true, status: 'NO_PENDING' };

  const payloadEvents = pending.map((item) => ({
    event_id: item.event_id,
    target_code: item.target_code,
    target_name: item.target_name,
    latitude: item.latitude,
    longitude: item.longitude,
    accuracy: item.accuracy ?? 10,
    speed: item.speed ?? 0,
    source_type: item.is_offline_captured ? 'GPS_OFFLINE_SYNCED' : 'GPS_LIVE',
    captured_at: item.captured_at,
    is_offline_synced: Boolean(item.is_offline_captured),
  }));

  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rased_sync_events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ p_events: payloadEvents }),
  });

  if (!response.ok) {
    throw new Error(`فشلت المزامنة مع Supabase (${response.status})`);
  }

  const idsToMark = pending.map((item) => item.event_id);
  await markEventsAsSynced(idsToMark);
  return { synced: idsToMark.length, online: true, status: 'SYNCED' };
}
