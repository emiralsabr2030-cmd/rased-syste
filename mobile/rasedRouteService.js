import { getOrderedTargetRouteEvents } from './rasedDb';
import { checkNetworkReachability, SUPABASE_ANON_KEY, SUPABASE_URL } from './rasedTrackerService';

export function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildLocalRouteFromEvents(events) {
  let totalMeters = 0;
  for (let i = 1; i < events.length; i++) {
    totalMeters += haversineDistanceMeters(
      Number(events[i - 1].latitude),
      Number(events[i - 1].longitude),
      Number(events[i].latitude),
      Number(events[i].longitude)
    );
  }
  return {
    points_count: events.length,
    total_distance_meters: Math.round(totalMeters),
    waypoints: events,
    source: 'SQLite المحلي',
  };
}

export async function getTargetFullRoute(targetCode) {
  const localEvents = await getOrderedTargetRouteEvents(targetCode);
  const isOnline = await checkNetworkReachability();

  if (isOnline && SUPABASE_URL.startsWith('https://') && !SUPABASE_URL.includes('YOUR-PROJECT')) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rased_get_target_route`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ p_target_code: targetCode }),
      });
      if (res.ok) {
        const remote = await res.json();
        if (remote && Array.isArray(remote.waypoints) && remote.waypoints.length > 0) {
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

  return buildLocalRouteFromEvents(localEvents);
}
