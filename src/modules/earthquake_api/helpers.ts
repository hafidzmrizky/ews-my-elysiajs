import { REGIONAL_BOUNDS } from "./constants";
import type { MagnitudeCategory, RegionScope, StandardizedEarthquake } from "./types";
import {
  haversineDistanceKm,
  calculateCompassDirection,
  findDistrictByCoordinates,
} from "../geolocation";

/**
 * classify the magnitude of the earthquake (based on richter & mercalli's) 
 */
export function classifyMagnitude(val: number): MagnitudeCategory {
  if (val < 3.0) return "micro";
  if (val < 4.0) return "minor";
  if (val < 5.0) return "light";
  if (val < 6.0) return "moderate";
  if (val < 7.0) return "strong";
  if (val < 8.0) return "major";
  return "great";
}

/**
 * classify where does it happen (in malaysia, regional, global)
 */
export function classifyRegionScope(
  lat: number,
  lng: number,
  distanceKm: number
): RegionScope {
  // Directly in or immediately adjacent to Malaysia
  if (distanceKm <= 75) return "malaysia";

  // Regional: within Southeast Asia / Ring of Fire bounding box or <= 2500km
  const inRegionalBox =
    lat >= REGIONAL_BOUNDS.minLat &&
    lat <= REGIONAL_BOUNDS.maxLat &&
    lng >= REGIONAL_BOUNDS.minLng &&
    lng <= REGIONAL_BOUNDS.maxLng;

  if (inRegionalBox || distanceKm <= 2500) {
    return "regional";
  }

  return "global";
}

/**
 * time format to a human readable
 */
export function formatTimeAgo(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

/**
 * convert to myt gmt+8
 */
export function toMalaysianIsoString(date: Date): string {
  const mytDate = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const iso = mytDate.toISOString();
  return `${iso.substring(0, 19)}+08:00`;
}

/**
 * generate map img using yandex static map
 */
export function generateMapImageUrl(
  lat: number,
  lon: number,
  usgsImageUrl?: string | null
): string {
  if (
    usgsImageUrl &&
    (usgsImageUrl.endsWith(".png") ||
      usgsImageUrl.endsWith(".jpg") ||
      usgsImageUrl.endsWith(".jpeg"))
  ) {
    return usgsImageUrl;
  }
  const cleanLat = Math.round(lat * 10000) / 10000;
  const cleanLon = Math.round(lon * 10000) / 10000;
  return `https://static-maps.yandex.ru/1.x/?ll=${cleanLon},${cleanLat}&z=6&size=600,400&l=map&pt=${cleanLon},${cleanLat},pm2rdm`;
}

/**
 * resolve label for custom ref coord
 */
export function resolveCoordinateReferenceLabel(latitude: number, longitude: number): string {
  const loc = findDistrictByCoordinates(latitude, longitude);
  if (loc.found && loc.district_name && loc.state_name) {
    return loc.district_name === loc.state_name
      ? loc.state_name
      : `${loc.district_name}, ${loc.state_name}`;
  }
  const cleanLat = Math.round(latitude * 10000) / 10000;
  const cleanLng = Math.round(longitude * 10000) / 10000;
  return `${cleanLat}, ${cleanLng}`;
}

/**
 * this function is the application formula of: 
 * Bakun & Wentworth (1997): MMI = 3.67 + 1.17 * M - 3.19 * log10(hypocentral_km).
 * this is the formula to measure the intensity of shaking at a given distance from the earthquake's epicenter.
 */
export function estimateMmiAtDistance(
  magnitude: number,
  depthKm: number,
  distanceKm: number
): number {
  const safeDepth = typeof depthKm === "number" && !isNaN(depthKm) ? Math.max(1, depthKm) : 10;
  const hypocentralDist = Math.sqrt(distanceKm * distanceKm + safeDepth * safeDepth);
  return 3.67 + 1.17 * magnitude - 3.19 * Math.log10(hypocentralDist);
}

/**
 * determines if the earthquake is likely to be felt at a given location based on its magnitude, depth, and distance from the epicenter.
 * (estimated MMI >= 2.5, roughly Mercalli II-III).
 */
export function isEarthquakeFeltAtLocation(
  magnitude: number,
  depthKm: number,
  distanceKm: number
): boolean {
  if (magnitude <= 0 || isNaN(magnitude) || isNaN(distanceKm)) return false;
  return estimateMmiAtDistance(magnitude, depthKm, distanceKm) >= 2.5;
}

/**
 * apply distance from coordinates to the earthquake object, returning a new object with updated malaysia_context!
 */
export function applyDistanceFromCoordinates<T extends StandardizedEarthquake>(
  earthquake: T,
  latitude: number,
  longitude: number,
  referenceLabel?: string
): T {
  const distKm = haversineDistanceKm(
    latitude,
    longitude,
    earthquake.coordinates.latitude,
    earthquake.coordinates.longitude
  );
  const direction = calculateCompassDirection(
    latitude,
    longitude,
    earthquake.coordinates.latitude,
    earthquake.coordinates.longitude
  );
  const isFelt = isEarthquakeFeltAtLocation(
    earthquake.magnitude.value,
    earthquake.coordinates.depth_km,
    distKm
  );

  return {
    ...earthquake,
    malaysia_context: {
      ...earthquake.malaysia_context,
      distance_km: Math.round(distKm),
      direction,
      nearest_reference_point:
        referenceLabel ?? resolveCoordinateReferenceLabel(latitude, longitude),
    },
    is_felt: isFelt,
  };
}
