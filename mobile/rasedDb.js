import * as SQLite from 'expo-sqlite';
import { TRACKING_CONFIG } from './rasedConfig';

const db = SQLite.openDatabaseSync('rased_target_v3.db');
let initialized = false;

export function initTargetDb() {
  if (initialized) return;
  db.execSync(`
    CREATE TABLE IF NOT EXISTS gps_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE NOT NULL,
      target_code TEXT NOT NULL,
      target_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'ميداني',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      accuracy REAL,
      speed REAL,
      heading REAL,
      altitude REAL,
      battery_level REAL,
      is_charging INTEGER DEFAULT 0,
      captured_at TEXT NOT NULL,
      is_offline_captured INTEGER NOT NULL DEFAULT 0,
      synced INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_gps_queue_target_time
      ON gps_queue (target_code, captured_at ASC);
  `);
  initialized = true;
}

export function saveGpsEventLocally(ev) {
  initTargetDb();
  const eventId =
    ev.eventId ||
    `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });

  const normalizedCode = String(ev.targetCode || 'TGT-01').trim().toUpperCase();
  const normalizedName = String(ev.targetName || `وحدة رصد ${normalizedCode}`).trim();
  const lat = Number(ev.latitude);
  const lon = Number(ev.longitude);
  const capturedAt = ev.capturedAt || new Date().toISOString();

  db.runSync(
    `INSERT OR IGNORE INTO gps_queue (
      event_id, target_code, target_name, category,
      latitude, longitude, accuracy, speed, heading, altitude,
      battery_level, is_charging, captured_at, is_offline_captured, synced
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      eventId,
      normalizedCode,
      normalizedName,
      ev.category || 'ميداني',
      lat,
      lon,
      ev.accuracy != null ? Number(ev.accuracy) : 5,
      ev.speed != null ? Number(ev.speed) : 0,
      ev.heading != null ? Number(ev.heading) : null,
      ev.altitude != null ? Number(ev.altitude) : null,
      ev.batteryLevel != null ? Number(ev.batteryLevel) : null,
      ev.isCharging ? 1 : 0,
      capturedAt,
      ev.isOfflineCaptured ? 1 : 0,
    ]
  );

  return {
    event_id: eventId,
    target_code: normalizedCode,
    target_name: normalizedName,
    latitude: lat,
    longitude: lon,
    accuracy: ev.accuracy != null ? Number(ev.accuracy) : 5,
    speed: ev.speed != null ? Number(ev.speed) : 0,
    captured_at: capturedAt,
    is_offline_captured: Boolean(ev.isOfflineCaptured),
    synced: 0,
  };
}

export function getPendingGpsEvents() {
  initTargetDb();
  return db.getAllSync(
    'SELECT * FROM gps_queue WHERE synced = 0 ORDER BY captured_at ASC LIMIT ?',
    [TRACKING_CONFIG.syncBatchLimit]
  );
}

export function getOrderedTargetRouteEvents(targetCode) {
  initTargetDb();
  const code = String(targetCode || 'TGT-01').trim().toUpperCase();
  return db.getAllSync(
    'SELECT * FROM gps_queue WHERE target_code = ? ORDER BY captured_at ASC, id ASC LIMIT ?',
    [code, TRACKING_CONFIG.routeHistoryLimit]
  );
}

export function getQueueStats() {
  initTargetDb();
  const row = db.getFirstSync(`
    SELECT
      COALESCE(SUM(CASE WHEN synced = 0 THEN 1 ELSE 0 END), 0) AS pending_count,
      COALESCE(SUM(CASE WHEN synced = 1 THEN 1 ELSE 0 END), 0) AS synced_count,
      COUNT(*) AS total_count
    FROM gps_queue
  `);
  return {
    pending: Number(row?.pending_count || 0),
    synced: Number(row?.synced_count || 0),
    total: Number(row?.total_count || 0),
  };
}

export function markEventsAsSynced(eventIds) {
  if (!Array.isArray(eventIds) || !eventIds.length) return;
  initTargetDb();
  const placeholders = eventIds.map(() => '?').join(',');
  db.runSync(`UPDATE gps_queue SET synced = 1 WHERE event_id IN (${placeholders})`, eventIds);
}
