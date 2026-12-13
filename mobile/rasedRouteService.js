import { SUPABASE_ANON_KEY, SUPABASE_URL } from './rasedConfig';
import { getOrderedTargetRouteEvents } from './rasedDb';
import { isNetworkAvailable } from './rasedTrackerService';

export function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildLocalRouteFromEvents(events) {
  const list = Array.isArray(events) ? events : [];
  let totalMeters = 0;
  for (let i = 1; i < list.length; i++) {
    totalMeters += haversineDistanceMeters(
      Number(list[i - 1].latitude),
      Number(list[i - 1].longitude),
      Number(list[i].latitude),
      Number(list[i].longitude)
    );
  }
  return {
    points_count: list.length,
    total_distance_meters: Math.round(totalMeters),
    waypoints: list,
    source: 'SQLite المحلي',
  };
}

export async function getTargetFullRoute(targetCode) {
  const cleanCode = String(targetCode || 'TGT-01').trim().toUpperCase();
  const localEvents = getOrderedTargetRouteEvents(cleanCode);
  const localRoute = buildLocalRouteFromEvents(localEvents);
  const online = await isNetworkAvailable();

  if (online && SUPABASE_URL.startsWith('https://')) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rased_get_target_route`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ p_target_code: cleanCode }),
      });
      if (res.ok) {
        const remote = await res.json();
        if (remote && Array.isArray(remote.waypoints) && remote.waypoints.length >= localRoute.points_count) {
          return {
            points_count: remote.points_count ?? remote.waypoints.length,
            total_distance_meters: Number(remote.total_distance_meters || 0),
            waypoints: remote.waypoints,
            source: 'Supabase PostGIS',
          };
        }
      }
    } catch {}
  }

  return localRoute;
}
