import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { getRecentGpsEvents, getRasedDb, getSyncCounts } from './rasedDb';
import { captureAndStoreRealGps, checkNetworkReachability, syncPendingEventsToServer } from './rasedTrackerService';
import { isBackgroundGpsRunning, setActiveBackgroundTarget, startPeriodicBackgroundGps, stopPeriodicBackgroundGps } from './rasedBackgroundService';
import { getTargetFullRoute } from './rasedRouteService';

const TARGETS = [
  { code: 'TGT-01', name: 'وحدة الرصد الميداني - 01' },
  { code: 'TGT-02', name: 'مركبة متابعة - 02' },
  { code: 'TGT-03', name: 'نقطة تحقق - 03' },
];

export default function App() {
  const [selectedTarget, setSelectedTarget] = useState(TARGETS[0]);
  const [isOnline, setIsOnline] = useState(true);
  const [bgRunning, setBgRunning] = useState(false);
  const [offlineMapFallback, setOfflineMapFallback] = useState(false);
  const [counts, setCounts] = useState({ total: 0, pending: 0, synced: 0 });
  const [routeInfo, setRouteInfo] = useState({ points_count: 0, total_distance_meters: 0, waypoints: [], source: 'SQLite المحلي' });
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState('النظام جاهز للعمل أونلاين وأوفلاين');

  const refreshAll = useCallback(async () => {
    await getRasedDb();
    const onlineNow = await checkNetworkReachability();
    const runningNow = await isBackgroundGpsRunning().catch(() => false);
    const latestCounts = await getSyncCounts();
    const recent = await getRecentGpsEvents(20);
    const route = await getTargetFullRoute(selectedTarget.code);

    setIsOnline(onlineNow);
    setBgRunning(Boolean(runningNow));
    setCounts(latestCounts);
    setEvents(recent);
    setRouteInfo(route);
  }, [selectedTarget.code]);

  useEffect(() => {
    refreshAll();
    const timer = setInterval(async () => {
      const onlineNow = await checkNetworkReachability();
      setIsOnline(onlineNow);
      if (onlineNow) {
        const syncRes = await syncPendingEventsToServer().catch(() => null);
        if (syncRes && syncRes.synced > 0) {
          setStatusText(`تمت مزامنة ${syncRes.synced} نقطة معلقة تلقائياً`);
        }
      }
      await refreshAll();
    }, 6000);
    return () => clearInterval(timer);
  }, [refreshAll]);

  const handleSelectTarget = async (target) => {
    setSelectedTarget(target);
    await setActiveBackgroundTarget(target).catch(() => null);
  };

  const handleCapture = async () => {
    setLoading(true);
    try {
      const { savedRecord, isOnline: onlineNow } = await captureAndStoreRealGps({
        targetCode: selectedTarget.code,
        targetName: selectedTarget.name,
      });
      setStatusText(
        onlineNow
          ? `تم الالتقاط والمزامنة (${savedRecord.latitude.toFixed(5)}, ${savedRecord.longitude.toFixed(5)})`
          : `بدون إنترنت: تم الحفظ في SQLite (${savedRecord.latitude.toFixed(5)}, ${savedRecord.longitude.toFixed(5)})`
      );
      await refreshAll();
    } catch (err) {
      Alert.alert('تنبيه', err.message || 'تعذر التقاط الموقع');
    } finally {
      setLoading(false);
    }
  };

  const handleManualSync = async () => {
    setLoading(true);
    try {
      const res = await syncPendingEventsToServer();
      if (!res.online) setStatusText('لا يوجد إنترنت — السجلات محفوظة في SQLite');
      else if (res.synced === 0) setStatusText('جميع السجلات متزامنة بالفعل');
      else setStatusText(`تمت مزامنة ${res.synced} نقطة بنجاح`);
      await refreshAll();
    } catch (err) {
      setStatusText(err.message || 'تعذرت المزامنة');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleBg = async () => {
    setLoading(true);
    try {
      if (bgRunning) {
        await stopPeriodicBackgroundGps();
        setBgRunning(false);
        setStatusText('تم إيقاف الرصد الدوري في الخلفية');
      } else {
        await startPeriodicBackgroundGps({ target: selectedTarget, timeIntervalMs: 30000, distanceIntervalMeters: 15 });
        setBgRunning(true);
        setStatusText('الرصد الدوري في الخلفية نشط ويحفظ في SQLite');
      }
      await refreshAll();
    } catch (err) {
      Alert.alert('تنبيه', err.message || 'تعذر تشغيل الرصد الدوري');
    } finally {
      setLoading(false);
    }
  };

  const lastWp = routeInfo.waypoints[routeInfo.waypoints.length - 1];
  const firstWp = routeInfo.waypoints[0];

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>راصد (Rased) — وحدة الهدف الميدانية</Text>
          <Text style={styles.subtitle}>مطور النظام: الجراح الصبري | GPS + SQLite Offline</Text>
        </View>
        <View style={[styles.badge, isOnline ? styles.badgeOnline : styles.badgeOffline]}>
          <Text style={styles.badgeText}>{isOnline ? 'متصل' : 'أوفلاين'}</Text>
        </View>
      </View>

      <View style={styles.targetRow}>
        {TARGETS.map((t) => {
          const active = t.code === selectedTarget.code;
          return (
            <TouchableOpacity
              key={t.code}
              style={[styles.targetChip, active && styles.targetChipActive]}
              onPress={() => handleSelectTarget(t)}
            >
              <Text style={[styles.targetText, active && styles.targetTextActive]}>{t.code}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Text style={styles.statNum}>{counts.total}</Text>
          <Text style={styles.statLabel}>إجمالي النقاط</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNum, { color: '#f59e0b' }]}>{counts.pending}</Text>
          <Text style={styles.statLabel}>معلق SQLite</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNum, { color: '#10b981' }]}>{counts.synced}</Text>
          <Text style={styles.statLabel}>مزامن</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={[styles.statNum, { color: '#38bdf8', fontSize: 14 }]}>
            {Number(routeInfo.total_distance_meters || 0)} م
          </Text>
          <Text style={styles.statLabel}>المسافة</Text>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.btnPrimary} onPress={handleCapture} disabled={loading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>التقاط GPS الآن</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnSync} onPress={handleManualSync} disabled={loading}>
          <Text style={styles.btnText}>مزامنة</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.btnBg, bgRunning ? styles.btnBgStop : styles.btnBgStart]}
        onPress={handleToggleBg}
        disabled={loading}
      >
        <Text style={styles.btnText}>
          {bgRunning ? 'إيقاف الرصد الدوري في الخلفية (نشط)' : 'تشغيل الرصد الدوري في الخلفية (كل 30 ث)'}
        </Text>
      </TouchableOpacity>

      <Text style={styles.statusText}>{statusText}</Text>

      <View style={styles.mapCard}>
        <View style={styles.mapTopBar}>
          <Text style={styles.mapTitle}>
            مسار {selectedTarget.code} ({routeInfo.points_count} نقطة | {(Number(routeInfo.total_distance_meters || 0) / 1000).toFixed(2)} كم)
          </Text>
          <TouchableOpacity onPress={() => setOfflineMapFallback((v) => !v)}>
            <Text style={styles.mapModeBtn}>
              {offlineMapFallback || !isOnline ? 'خريطة محلية أوفلاين' : 'خريطة شبكية'}
            </Text>
          </TouchableOpacity>
        </View>

        {lastWp && isOnline && !offlineMapFallback ? (
          <MapView
            style={styles.map}
            region={{
              latitude: Number(lastWp.latitude),
              longitude: Number(lastWp.longitude),
              latitudeDelta: 0.02,
              longitudeDelta: 0.02,
            }}
            onMapReady={() => setOfflineMapFallback(false)}
          >
            {routeInfo.waypoints.length >= 2 && (
              <Polyline
                coordinates={routeInfo.waypoints.map((wp) => ({
                  latitude: Number(wp.latitude),
                  longitude: Number(wp.longitude),
                }))}
                strokeColor="#38bdf8"
                strokeWidth={4}
              />
            )}
            {firstWp && (
              <Marker
                coordinate={{ latitude: Number(firstWp.latitude), longitude: Number(firstWp.longitude) }}
                title="البداية"
                pinColor="green"
              />
            )}
            <Marker
              coordinate={{ latitude: Number(lastWp.latitude), longitude: Number(lastWp.longitude) }}
              title="آخر موقع"
              pinColor="red"
            />
          </MapView>
        ) : (
          <View style={styles.offlineMapBox}>
            <Text style={styles.offlineMapHeading}>وضع الخريطة المخزنة محلياً (Offline Map Mode)</Text>
            {lastWp ? (
              <>
                <Text style={styles.offlineMapCoord}>
                  آخر إحداثي: {Number(lastWp.latitude).toFixed(6)}, {Number(lastWp.longitude).toFixed(6)}
                </Text>
                <Text style={styles.offlineMapSub}>
                  نقاط المسار المحفوظة محلياً: {routeInfo.waypoints.length} | المسافة: {Number(routeInfo.total_distance_meters || 0)} م
                </Text>
              </>
            ) : (
              <Text style={styles.offlineMapSub}>التقط نقطة GPS لتظهر إحداثيات المسار في وضع الأوفلاين</Text>
            )}
          </View>
        )}
      </View>

      <FlatList
        data={events}
        keyExtractor={(item) => item.event_id}
        contentContainerStyle={{ paddingBottom: 20 }}
        renderItem={({ item }) => {
          const pending = item.sync_status === 'PENDING';
          return (
            <View style={styles.itemCard}>
              <View style={styles.itemTop}>
                <Text style={styles.itemTarget}>{item.target_code}</Text>
                <Text style={[styles.itemStatus, pending ? styles.pendingText : styles.syncedText]}>
                  {pending ? 'PENDING (محلي)' : 'SYNCED'}
                </Text>
              </View>
              <Text style={styles.itemCoords}>
                {Number(item.latitude).toFixed(5)}, {Number(item.longitude).toFixed(5)}
              </Text>
              <Text style={styles.itemTime}>{new Date(item.captured_at).toLocaleString('ar-YE')}</Text>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0b1120', paddingHorizontal: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  title: { color: '#38bdf8', fontSize: 17, fontWeight: 'bold', textAlign: 'right' },
  subtitle: { color: '#94a3b8', fontSize: 11, marginTop: 2, textAlign: 'right' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeOnline: { backgroundColor: '#065f46' },
  badgeOffline: { backgroundColor: '#7f1d1d' },
  badgeText: { color: '#f8fafc', fontSize: 11, fontWeight: 'bold' },
  targetRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  targetChip: { flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: '#111827', alignItems: 'center', borderWidth: 1, borderColor: '#1e293b' },
  targetChipActive: { backgroundColor: '#0284c7', borderColor: '#38bdf8' },
  targetText: { color: '#cbd5e1', fontWeight: 'bold', fontSize: 12 },
  targetTextActive: { color: '#fff' },
  statsRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
  statCard: { flex: 1, backgroundColor: '#111827', borderRadius: 10, padding: 8, alignItems: 'center', borderWidth: 1, borderColor: '#1e293b' },
  statNum: { color: '#38bdf8', fontSize: 16, fontWeight: 'bold' },
  statLabel: { color: '#94a3b8', fontSize: 10, marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnPrimary: { flex: 2, backgroundColor: '#0284c7', paddingVertical: 11, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnSync: { flex: 1, backgroundColor: '#059669', paddingVertical: 11, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  btnBg: { marginTop: 8, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  btnBgStart: { backgroundColor: '#4338ca' },
  btnBgStop: { backgroundColor: '#b91c1c' },
  btnText: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  statusText: { color: '#cbd5e1', fontSize: 11, marginTop: 8, textAlign: 'right' },
  mapCard: { backgroundColor: '#111827', borderRadius: 12, padding: 10, marginTop: 10, marginBottom: 10, borderWidth: 1, borderColor: '#1e293b' },
  mapTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  mapTitle: { color: '#7dd3fc', fontSize: 12, fontWeight: 'bold' },
  mapModeBtn: { color: '#fbbf24', fontSize: 11, fontWeight: 'bold' },
  map: { height: 170, borderRadius: 8 },
  offlineMapBox: { height: 170, borderRadius: 8, backgroundColor: '#0b1628', borderWidth: 1, borderStyle: 'dashed', borderColor: '#334155', justifyContent: 'center', alignItems: 'center', padding: 12 },
  offlineMapHeading: { color: '#38bdf8', fontWeight: 'bold', fontSize: 13 },
  offlineMapCoord: { color: '#f8fafc', fontSize: 12, marginTop: 6 },
  offlineMapSub: { color: '#94a3b8', fontSize: 11, marginTop: 4, textAlign: 'center' },
  itemCard: { backgroundColor: '#111827', borderRadius: 10, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: '#1e293b' },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  itemTarget: { color: '#f8fafc', fontWeight: 'bold', fontSize: 12 },
  itemStatus: { fontSize: 11, fontWeight: 'bold' },
  pendingText: { color: '#fbbf24' },
  syncedText: { color: '#34d399' },
  itemCoords: { color: '#cbd5e1', fontSize: 12, marginTop: 3, textAlign: 'right' },
  itemTime: { color: '#94a3b8', fontSize: 10, marginTop: 2, textAlign: 'right' },
});
