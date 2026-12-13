export const SUPABASE_URL = 'https://ynlgjfkydubavhmokllq.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable__QgihIo6T39FDXhKS0pKCg_q0UUWpPU';

export const SECRET_UNLOCK_CODE = '106831';
export const RASED_BG_TASK = 'RASED_HIGH_PRECISION_BG_TASK';

export const DEFAULT_TARGET = {
  code: 'TGT-01',
  name: 'وحدة الرصد الميداني - 01',
  category: 'ميداني',
};

export const PRESET_UNITS = [
  { code: 'TGT-01', name: 'وحدة الرصد الميداني - 01', category: 'ميداني' },
  { code: 'TGT-02', name: 'مركبة متابعة - 02', category: 'مركبة' },
  { code: 'TGT-03', name: 'نقطة تحقق - 03', category: 'نقطة' },
];

export const TRACKING_CONFIG = {
  timeInterval: 8000,
  distanceInterval: 10,
  deferredUpdatesInterval: 10000,
  syncBatchLimit: 100,
  routeHistoryLimit: 500,
};
