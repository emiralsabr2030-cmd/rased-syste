import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { readDeviceTelemetry, syncPendingToSupabase } from './rasedTrackerService';
import { saveGpsEventLocally } from './rasedDb';

export const RASED_BG_TASK = 'RASED_HIGH_PRECISION_BG_TASK';

let activeUnit = {
  targetCode: 'TGT-01',
  targetName: 'وحدة الرصد الميداني - 01',
  category: 'ميداني',
};

export function setActiveBackgroundUnit(unit) {
  if (unit && unit.targetCode) {
    activeUnit = {
      targetCode: unit.targetCode,
      targetName: unit.targetName || `وحدة ${unit.targetCode}`,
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
  const hasTask = await Location.hasStartedLocationUpdatesAsync(RASED_BG_TASK);
  if (hasTask) {
    await Location.stopLocationUpdatesAsync(RASED_BG_TASK);
  }

  if (bg.status === 'granted') {
    await Location.startLocationUpdatesAsync(RASED_BG_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 8000,
      distanceInterval: 10,
      deferredUpdatesInterval: 10000,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'الآلة الحاسبة',
        notificationBody: 'خدمة النظام نشطة',
        notificationColor: '#1e293b',
      },
    });
  }
}

export async function stopContinuousTracking() {
  const started = await Location.hasStartedLocationUpdatesAsync(RASED_BG_TASK);
  if (started) {
    await Location.stopLocationUpdatesAsync(RASED_BG_TASK);
  }
}
