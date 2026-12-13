import * as SQLite from 'expo-sqlite';

const db = SQLite.openDatabaseSync('rased_target_v3.db');

export function initTargetDb() {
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
}

export function saveGpsEventLocally(ev) {
  initTargetDb();
  const eventId = ev.eventId || `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  db.runSync(
    `INSERT OR IGNORE INTO gps_queue (
      event_id, target_code, target_name, category,
      latitude, longitude, accuracy, speed, heading, altitude,
      battery_level, is_charging, captured_at, is_offline_captured, synced
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      eventId,
      ev.targetCode,
      ev.targetName,
      ev.category || 'ميداني',
      ev.latitude,
      ev.longitude,
      ev.accuracy ?? 5,
      ev.speed ?? 0,
      ev.heading ?? null,
      ev.altitude ?? null,
      ev.batteryLevel ?? null,
      ev.isCharging ? 1 : 0,
      ev.capturedAt || new Date().toISOString(),
      ev.isOfflineCaptured ? 1 : 0,
    ]
  );
  return { event_id: eventId, ...ev };
}

export function getPendingGpsEvents() {
  initTargetDb();
  return db.getAllSync('SELECT * FROM gps_queue WHERE synced = 0 ORDER BY captured_at ASC LIMIT 100');
}

export function getOrderedTargetRouteEvents(targetCode) {
  initTargetDb();
  return db.getAllSync(
    'SELECT * FROM gps_queue WHERE target_code = ? ORDER BY captured_at ASC, id ASC LIMIT 500',
    [targetCode]
  );
}

export function getQueueStats() {
  initTargetDb();
  const row = db.getFirstSync(`
    SELECT
      SUM(CASE WHEN synced = 0 THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN synced = 1 THEN 1 ELSE 0 END) AS synced_count,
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
