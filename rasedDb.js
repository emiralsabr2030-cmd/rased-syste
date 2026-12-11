import * as SQLite from 'expo-sqlite';

let dbInstance = null;

export async function getRasedDb() {
  if (!dbInstance) {
    dbInstance = await SQLite.openDatabaseAsync('rased_mobile.db');
    await dbInstance.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS gps_events (
        event_id TEXT PRIMARY KEY NOT NULL,
        target_code TEXT NOT NULL,
        target_name TEXT NOT NULL,
        developer_name TEXT NOT NULL DEFAULT 'الجراح الصبري',
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        accuracy REAL,
        speed REAL,
        captured_at TEXT NOT NULL,
        is_offline_captured INTEGER NOT NULL DEFAULT 0,
        sync_status TEXT NOT NULL DEFAULT 'PENDING',
        synced_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_gps_sync_captured
        ON gps_events (sync_status, captured_at ASC);
    `);
  }
  return dbInstance;
}

function createEventId() {
  if (global.crypto && typeof global.crypto.randomUUID === 'function') {
    return global.crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export async function saveGpsEventLocally({
  targetCode,
  targetName,
  latitude,
  longitude,
  accuracy = null,
  speed = null,
  isOfflineCaptured = false,
}) {
  const db = await getRasedDb();
  const eventId = createEventId();
  const capturedAt = new Date().toISOString();

  await db.runAsync(
    `INSERT INTO gps_events (
      event_id, target_code, target_name, developer_name,
      latitude, longitude, accuracy, speed, captured_at,
      is_offline_captured, sync_status
    ) VALUES (?, ?, ?, 'الجراح الصبري', ?, ?, ?, ?, ?, ?, 'PENDING')`,
    [eventId, targetCode, targetName, latitude, longitude, accuracy, speed, capturedAt, isOfflineCaptured ? 1 : 0]
  );

  return {
    event_id: eventId,
    target_code: targetCode,
    target_name: targetName,
    latitude,
    longitude,
    accuracy,
    speed,
    captured_at: capturedAt,
    is_offline_synced: Boolean(isOfflineCaptured),
    sync_status: 'PENDING',
  };
}

export async function getPendingGpsEvents() {
  const db = await getRasedDb();
  return db.getAllAsync(`SELECT * FROM gps_events WHERE sync_status = 'PENDING' ORDER BY captured_at ASC`);
}

export async function markEventsAsSynced(eventIds) {
  if (!eventIds || eventIds.length === 0) return;
  const db = await getRasedDb();
  const syncedAt = new Date().toISOString();
  const placeholders = eventIds.map(() => '?').join(', ');
  await db.runAsync(
    `UPDATE gps_events SET sync_status = 'SYNCED', synced_at = ? WHERE event_id IN (${placeholders})`,
    [syncedAt, ...eventIds]
  );
}

export async function getRecentGpsEvents(limit = 25) {
  const db = await getRasedDb();
  return db.getAllAsync(`SELECT * FROM gps_events ORDER BY captured_at DESC LIMIT ?`, [limit]);
}

export async function getOrderedTargetRouteEvents(targetCode) {
  const db = await getRasedDb();
  return db.getAllAsync(`SELECT * FROM gps_events WHERE target_code = ? ORDER BY captured_at ASC`, [targetCode]);
}

export async function getSyncCounts() {
  const db = await getRasedDb();
  const row = await db.getFirstAsync(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN sync_status = 'PENDING' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN sync_status = 'SYNCED' THEN 1 ELSE 0 END) AS synced
    FROM gps_events
  `);
  return { total: row?.total || 0, pending: row?.pending || 0, synced: row?.synced || 0 };
}
