import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { DEFAULT_TARGET, RASED_BG_TASK, TRACKING_CONFIG } from './rasedConfig';
import { saveGpsEventLocally } from './rasedDb';
import { readDeviceTelemetry, syncPendingToSupabase } from './rasedTrackerService';

let activeUnit = {
  targetCode: DEFAULT_TARGET.code,
  targetName: DEFAULT_TARGET.name,
  category: DEFAULT_TARGET.category,
};

export function setActiveBackgroundUnit(unit) {
  if (unit && unit.targetCode) {
    const code = String(unit.targetCode).trim().toUpperCase();
    activeUnit = {
      targetCode: code,
      targetName: String(unit.targetName || `وحدة رصد ${code}`).trim(),
      category: unit.category || 'ميداني',
    };
  }
}

TaskManager.defineTask(RASED_BG_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const dev = await readDeviceTelemetry();

  for (const loc of data.locations) {
    saveGpsEventLocally({
      targetCode: activeUnit.targetCode,
      targetName: activeUnit.targetName,
      category: activeUnit.category,
      latitude: loc.coords.latitude,
      longitude: loc.coords.longitude,
      accuracy: loc.coords.accuracy,
      speed: loc.coords.speed != null ? Math.max(0, loc.coords.speed * 3.6) : 0,
      heading: loc.coords.heading,
      altitude: loc.coords.altitude,
      batteryLevel: dev.batteryLevel,
      isCharging: dev.isCharging,
      capturedAt: new Date(loc.timestamp || Date.now()).toISOString(),
      isOfflineCaptured: false,
    });
  }

  try {
    await syncPendingToSupabase();
  } catch {}
});

export async function startContinuousTracking(unit) {
  setActiveBackgroundUnit(unit);

  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    throw new Error('يرجى السماح بالوصول إلى الموقع أثناء استخدام التطبيق');
  }

  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    throw new Error('يرجى اختيار "السماح طوال الوقت" لإتاحة التتبع المستمر في الخلفية');
  }

  const hasTask = await Location.hasStartedLocationUpdatesAsync(RASED_BG_TASK);
  if (hasTask) {
    await Location.stopLocationUpdatesAsync(RASED_BG_TASK);
  }

  await Location.startLocationUpdatesAsync(RASED_BG_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: TRACKING_CONFIG.timeInterval,
    distanceInterval: TRACKING_CONFIG.distanceInterval,
    deferredUpdatesInterval: TRACKING_CONFIG.deferredUpdatesInterval,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'الآلة الحاسبة',
      notificationBody: 'خدمة النظام نشطة',
      notificationColor: '#1e293b',
    },
  });

  return { backgroundGranted: true };
}

export async function stopContinuousTracking() {
  const started = await Location.hasStartedLocationUpdatesAsync(RASED_BG_TASK);
  if (started) {
    await Location.stopLocationUpdatesAsync(RASED_BG_TASK);
  }
}

export async function isContinuousTrackingActive() {
  try {
    return await Location.hasStartedLocationUpdatesAsync(RASED_BG_TASK);
  } catch {
    return false;
  }
}
