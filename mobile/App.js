import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DEFAULT_TARGET, PRESET_UNITS, SECRET_UNLOCK_CODE } from './rasedConfig';
import { getQueueStats, initTargetDb } from './rasedDb';
import { getTargetFullRoute } from './rasedRouteService';
import {
  captureHighPrecisionPoint,
  isNetworkAvailable,
  syncPendingToSupabase,
} from './rasedTrackerService';
import {
  isContinuousTrackingActive,
  setActiveBackgroundUnit,
  startContinuousTracking,
  stopContinuousTracking,
} from './rasedBackgroundService';

export default function App() {
  // واجهة الآلة الحاسبة الظاهرية
  const [unlocked, setUnlocked] = useState(false);
  const [expr, setExpr] = useState('');
  const [display, setDisplay] = useState('0');
  const [justEvaluated, setJustEvaluated] = useState(false);

  // وحدة الرصد الميداني المخفية
  const [targetCode, setTargetCode] = useState(DEFAULT_TARGET.code);
  const [targetName, setTargetName] = useState(DEFAULT_TARGET.name);
  const [tracking, setTracking] = useState(false);
  const [online, setOnline] = useState(true);
  const [lastFix, setLastFix] = useState(null);
  const [stats, setStats] = useState({ pending: 0, synced: 0, total: 0 });
  const [routeSummary, setRouteSummary] = useState({
    points_count: 0,
    total_distance_meters: 0,
    source: 'SQLite المحلي',
  });
  const [statusMsg, setStatusMsg] = useState('جاهز للتشغيل الميداني عالي الدقة');

  useEffect(() => {
    initTargetDb();
    refreshState();
    const timer = setInterval(refreshState, 6000);
    return () => clearInterval(timer);
  }, [targetCode]);

  useEffect(() => {
    setActiveBackgroundUnit({ targetCode, targetName, category: 'ميداني' });
    getTargetFullRoute(targetCode)
      .then(setRouteSummary)
      .catch(() => {});
  }, [targetCode, targetName]);

  async function refreshState() {
    try {
      const net = await isNetworkAvailable();
      setOnline(net);
      setStats(getQueueStats());
      const activeBg = await isContinuousTrackingActive();
      setTracking(activeBg);

      const rt = await getTargetFullRoute(targetCode);
      setRouteSummary(rt);

      if (net) {
        await syncPendingToSupabase();
        setStats(getQueueStats());
      }
    } catch {}
  }

  function evaluateMath(rawExpression) {
    const cleaned = rawExpression
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/[^0-9+\-*/.%() ]/g, '');
    if (!cleaned.trim()) return '0';

    const tokens = cleaned.match(/(\d+\.?\d*|\.\d+|[+\-*/%()])/g);
    if (!tokens) return '0';

    let pos = 0;
    function parseExpression() {
      let left = parseTerm();
      while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
        const op = tokens[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }
    function parseTerm() {
      let left = parseFactor();
      while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/' || tokens[pos] === '%')) {
        const op = tokens[pos++];
        const right = parseFactor();
        if (op === '*') left = left * right;
        else if (op === '/') {
          if (right === 0) throw new Error('DIV_ZERO');
          left = left / right;
        } else {
          left = left % right;
        }
      }
      return left;
    }
    function parseFactor() {
      if (tokens[pos] === '+') {
        pos++;
        return parseFactor();
      }
      if (tokens[pos] === '-') {
        pos++;
        return -parseFactor();
      }
      if (tokens[pos] === '(') {
        pos++;
        const val = parseExpression();
        if (tokens[pos] === ')') pos++;
        return val;
      }
      const num = parseFloat(tokens[pos++]);
      if (Number.isNaN(num)) throw new Error('SYNTAX');
      return num;
    }

    const result = parseExpression();
    if (!Number.isFinite(result)) return 'خطأ';
    return String(Math.round(result * 100000000) / 100000000);
  }

  function onCalcPress(btn) {
    if (btn === 'C') {
      setExpr('');
      setDisplay('0');
      setJustEvaluated(false);
      return;
    }
    if (btn === '⌫') {
      if (justEvaluated) {
        setExpr('');
        setDisplay('0');
        setJustEvaluated(false);
        return;
      }
      const next = expr.slice(0, -1);
      setExpr(next);
      setDisplay(next || '0');
      return;
    }
    if (btn === '=') {
      const trimmed = expr.trim();
      if (trimmed === SECRET_UNLOCK_CODE) {
        setExpr('');
        setDisplay('0');
        setJustEvaluated(false);
        setUnlocked(true);
        refreshState();
        return;
      }
      try {
        const out = evaluateMath(trimmed || display);
        setDisplay(out);
        setExpr(out === 'خطأ' ? '' : out);
        setJustEvaluated(true);
      } catch {
        setDisplay('خطأ');
        setExpr('');
        setJustEvaluated(true);
      }
      return;
    }

    const isOp = ['+', '-', '×', '÷', '%'].includes(btn);
    if (justEvaluated && !isOp) {
      setExpr(btn);
      setDisplay(btn);
      setJustEvaluated(false);
      return;
    }

    setJustEvaluated(false);
    const nextExpr = expr === '0' && !isOp && btn !== '.' ? btn : expr + btn;
    setExpr(nextExpr);
    setDisplay(nextExpr);
  }

  async function handleSingleCapture() {
    try {
      setStatusMsg('جاري التقاط موقع GPS عالي الدقة...');
      const res = await captureHighPrecisionPoint({ targetCode, targetName });
      setLastFix(res.saved);
      setStats(getQueueStats());
      try {
        const rt = await getTargetFullRoute(targetCode);
        setRouteSummary(rt);
      } catch {}
      setStatusMsg(
        res.online
          ? `تم الالتقاط والمزامنة (${res.syncStatus.synced} نقطة)`
          : 'تم الحفظ محلياً في SQLite بدون إنترنت'
      );
    } catch (e) {
      setStatusMsg(e.message || 'خطأ في التقاط الموقع');
    }
  }

  async function handleToggleTracking() {
    try {
      if (!tracking) {
        await startContinuousTracking({ targetCode, targetName });
        setTracking(true);
        setStatusMsg('تم تشغيل التتبع المستمر في الخلفية');
      } else {
        await stopContinuousTracking();
        setTracking(false);
        setStatusMsg('تم إيقاف التتبع المستمر');
      }
    } catch (e) {
      setStatusMsg(e.message || 'تعذر تبديل التتبع');
    }
  }

  if (!unlocked) {
    const rows = [
      ['C', '⌫', '%', '÷'],
      ['7', '8', '9', '×'],
      ['4', '5', '6', '-'],
      ['1', '2', '3', '+'],
      ['0', '.', '='],
    ];

    return (
      <SafeAreaView style={calcStyles.screen}>
        <View style={calcStyles.topBar}>
          <Text style={calcStyles.appTitle}>الآلة الحاسبة</Text>
        </View>

        <View style={calcStyles.displayBox}>
          <Text style={calcStyles.exprText} numberOfLines={1}>
            {expr || ' '}
          </Text>
          <Text style={calcStyles.resultText} numberOfLines={1} adjustsFontSizeToFit>
            {display}
          </Text>
        </View>

        <View style={calcStyles.keypad}>
          {rows.map((row, rIdx) => (
            <View key={rIdx} style={calcStyles.keyRow}>
              {row.map((key) => {
                const isEq = key === '=';
                const isOp = ['÷', '×', '-', '+', '%', 'C', '⌫'].includes(key);
                return (
                  <TouchableOpacity
                    key={key}
                    style={[
                      calcStyles.keyBtn,
                      key === '0' && calcStyles.zeroBtn,
                      isOp && calcStyles.opBtn,
                      isEq && calcStyles.eqBtn,
                    ]}
                    onPress={() => onCalcPress(key)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        calcStyles.keyTxt,
                        isOp && calcStyles.opTxt,
                        isEq && calcStyles.eqTxt,
                      ]}
                    >
                      {key}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <Text style={styles.badge}>RASED FIELD UNIT // V3</Text>
            <TouchableOpacity style={styles.lockBtn} onPress={() => setUnlocked(false)}>
              <Text style={styles.lockBtnTxt}>إخفاء والعودة للحاسبة</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.title}>راصد — وحدة الرصد الميداني</Text>
          <Text style={styles.sub}>مطور النظام: الجراح الصبري</Text>
          <Text style={[styles.netTag, online ? styles.on : styles.off]}>
            {online ? 'متصل بقاعدة البيانات (ONLINE)' : 'وضع الأوفلاين — حفظ محلي SQLite'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>اختيار رمز الهدف السريع</Text>
          <View style={styles.row}>
            {PRESET_UNITS.map((u) => (
              <TouchableOpacity
                key={u.code}
                style={[styles.presetBtn, targetCode === u.code && styles.presetActive]}
                onPress={() => {
                  setTargetCode(u.code);
                  setTargetName(u.name);
                }}
              >
                <Text
                  style={[
                    styles.presetTxt,
                    targetCode === u.code && styles.presetActiveTxt,
                  ]}
                >
                  {u.code}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>رمز الهدف (Target Code)</Text>
          <TextInput
            style={styles.input}
            value={targetCode}
            onChangeText={(v) => setTargetCode(v.toUpperCase())}
          />

          <Text style={styles.label}>اسم / وصف الهدف</Text>
          <TextInput style={styles.input} value={targetName} onChangeText={setTargetName} />

          <TouchableOpacity style={styles.btnGold} onPress={handleSingleCapture}>
            <Text style={styles.btnGoldTxt}>التقاط وإرسال موقع فوري بدقة عالية</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnDark, tracking && styles.btnActive]}
            onPress={handleToggleTracking}
          >
            <Text style={styles.btnDarkTxt}>
              {tracking ? 'إيقاف التتبع المستمر (نشط)' : 'تشغيل التتبع المستمر (خلفية)'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.btnEmerald}
            onPress={async () => {
              try {
                const res = await syncPendingToSupabase();
                setStats(getQueueStats());
                const rt = await getTargetFullRoute(targetCode);
                setRouteSummary(rt);
                setStatusMsg(`تمت المزامنة (${res.synced || 0} نقطة معطاة)`);
              } catch (e) {
                setStatusMsg(e.message || 'تعذر المزامنة حالياً');
              }
            }}
          >
            <Text style={styles.btnDarkTxt}>مزامنة الطابور المعلق الآن</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statNum}>{stats.pending}</Text>
            <Text style={styles.statLbl}>معلق</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statNum}>{stats.synced}</Text>
            <Text style={styles.statLbl}>مزامن</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statNum}>{routeSummary.total_distance_meters}م</Text>
            <Text style={styles.statLbl}>مسافة المسار ({routeSummary.points_count}ن)</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>حالة النظام وآخر إحداثي</Text>
          <Text style={styles.msg}>{statusMsg}</Text>
          {lastFix && (
            <Text style={styles.fixText}>
              {Number(lastFix.latitude).toFixed(6)}, {Number(lastFix.longitude).toFixed(6)} | دقة ±
              {Number(lastFix.accuracy || 5).toFixed(1)}m | سرعة{' '}
              {Number(lastFix.speed || 0).toFixed(1)} km/h
            </Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const calcStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0f172a', justifyContent: 'space-between' },
  topBar: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  appTitle: { color: '#94a3b8', fontSize: 15, fontWeight: '700' },
  displayBox: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingHorizontal: 24,
    paddingBottom: 20,
  },
  exprText: { color: '#64748b', fontSize: 22, marginBottom: 6 },
  resultText: { color: '#f8fafc', fontSize: 54, fontWeight: '700' },
  keypad: { paddingHorizontal: 14, paddingBottom: 20, gap: 10 },
  keyRow: { flexDirection: 'row', gap: 10 },
  keyBtn: {
    flex: 1,
    height: 70,
    borderRadius: 18,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zeroBtn: { flex: 2.12 },
  opBtn: { backgroundColor: '#334155' },
  eqBtn: { backgroundColor: '#2563eb' },
  keyTxt: { color: '#f8fafc', fontSize: 26, fontWeight: '600' },
  opTxt: { color: '#38bdf8' },
  eqTxt: { color: '#ffffff', fontWeight: '800' },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#060910' },
  container: { padding: 16 },
  header: {
    backgroundColor: '#0b111c',
    borderWidth: 1,
    borderColor: '#223047',
    borderTopWidth: 3,
    borderTopColor: '#d4af37',
    borderRadius: 10,
    padding: 16,
    marginBottom: 14,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  badge: { color: '#d4af37', fontSize: 11, fontWeight: '800' },
  lockBtn: {
    backgroundColor: '#162135',
    borderWidth: 1,
    borderColor: '#d4af37',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  lockBtnTxt: { color: '#d4af37', fontSize: 11, fontWeight: '800' },
  title: { color: '#f1f5f9', fontSize: 20, fontWeight: '800' },
  sub: { color: '#94a3b8', fontSize: 12, marginTop: 2 },
  netTag: { marginTop: 10, fontSize: 12, fontWeight: '700', padding: 6, borderRadius: 6 },
  on: { backgroundColor: 'rgba(16,185,129,0.14)', color: '#6ee7b7' },
  off: { backgroundColor: 'rgba(239,68,68,0.14)', color: '#fca5a5' },
  card: {
    backgroundColor: '#0b111c',
    borderWidth: 1,
    borderColor: '#223047',
    borderRadius: 10,
    padding: 14,
    marginBottom: 14,
  },
  label: { color: '#94a3b8', fontSize: 12, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: '#060910',
    borderWidth: 1,
    borderColor: '#223047',
    borderRadius: 6,
    color: '#f1f5f9',
    padding: 10,
    fontSize: 13,
  },
  row: { flexDirection: 'row', gap: 8 },
  presetBtn: {
    flex: 1,
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#223047',
    backgroundColor: '#060910',
    alignItems: 'center',
  },
  presetActive: { borderColor: '#d4af37', backgroundColor: 'rgba(212,175,55,0.14)' },
  presetTxt: { color: '#94a3b8', fontWeight: '700', fontSize: 12 },
  presetActiveTxt: { color: '#d4af37' },
  btnGold: {
    marginTop: 14,
    backgroundColor: '#d4af37',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnGoldTxt: { color: '#060910', fontWeight: '800', fontSize: 13 },
  btnDark: {
    marginTop: 10,
    backgroundColor: '#162135',
    borderWidth: 1,
    borderColor: '#223047',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnActive: { borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.16)' },
  btnEmerald: {
    marginTop: 10,
    backgroundColor: '#059669',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnDarkTxt: { color: '#f1f5f9', fontWeight: '800', fontSize: 13 },
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  statBox: {
    flex: 1,
    backgroundColor: '#0b111c',
    borderWidth: 1,
    borderColor: '#223047',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  statNum: { color: '#d4af37', fontSize: 16, fontWeight: '800' },
  statLbl: { color: '#94a3b8', fontSize: 10, marginTop: 2, textAlign: 'center' },
  msg: { color: '#f1f5f9', fontSize: 13, fontWeight: '700', marginTop: 4 },
  fixText: { color: '#6ee7b7', fontSize: 12, marginTop: 6 },
});
