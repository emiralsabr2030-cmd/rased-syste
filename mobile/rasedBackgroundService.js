import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { getRasedDb, saveGpsEventLocally } from './rasedDb';
import { checkNetworkReachability, syncPendingEventsToServer } from './rasedTrackerService';

export const RASED_BACKGROUND_GPS_TASK = 'RASED_BACKGROUND_GPS_TASK';

export async function ensureActiveTargetTable() {
  const db = await getRasedDb();
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS active_target_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      target_code TEXT NOT NULL,
      target_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export async function setActiveBackgroundTarget({ code, name }) {
  await ensureActiveTargetTable();
  const db = await getRasedDb();
  await db.runAsync(
    `INSERT INTO active_target_config (id, target_code, target_name, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       target_code = excluded.target_code,
       target_name = excluded.target_name,
       updated_at = excluded.updated_at`,
    [code, name, new Date().toISOString()]
  );
}

export async function getActiveBackgroundTarget() {
  await ensureActiveTargetTable();
  const db = await getRasedDb();
  const row = await db.getFirstAsync(`SELECT target_code, target_name FROM active_target_config WHERE id = 1`);
  return row ? { code: row.target_code, name: row.target_name } : { code: 'TGT-01', name: 'وحدة الرصد الميداني - 01' };
}

TaskManager.defineTask(RASED_BACKGROUND_GPS_TASK, async ({ data, error }) => {
  if (error) return;
  const locations = data?.locations || [];
  if (!locations.length) return;

  try {
    const activeTarget = await getActiveBackgroundTarget();
    const isOnline = await checkNetworkReachability();
    for (const loc of locations) {
      await saveGpsEventLocally({
        targetCode: activeTarget.code,
        targetName: activeTarget.name,
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? null,
        speed: loc.coords.speed ?? null,
        isOfflineCaptured: !isOnline,
      });
    }
    if (isOnline) {
      await syncPendingEventsToServer().catch(() => null);
    }
  } catch {}
});

export async function startPeriodicBackgroundGps({
  target,
  timeIntervalMs = 30000,
  distanceIntervalMeters = 15,
}) {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error('يلزم منح صلاحية الموقع أثناء الاستخدام أولاً');

  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') throw new Error('يلزم منح صلاحية الموقع في الخلفية لتفعيل الرصد الدوري');

  if (target) await setActiveBackgroundTarget(target);

  const started = await Location.hasStartedLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK);
  if (started) await Location.stopLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK);

  await Location.startLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: timeIntervalMs,
    distanceInterval: distanceIntervalMeters,
    deferredUpdatesInterval: timeIntervalMs,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'نظام راصد — الرصد الدوري نشط',
      notificationBody: 'مطور النظام: الجراح الصبري | حفظ محلي في SQLite',
      notificationColor: '#0284c7',
    },
  });
  return true;
}

export async function stopPeriodicBackgroundGps() {
  const started = await Location.hasStartedLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK);
  if (started) await Location.stopLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK);
  return true;
}

export async function isBackgroundGpsRunning() {
  return Location.hasStartedLocationUpdatesAsync(RASED_BACKGROUND_GPS_TASK);
}
