import type { AppLocation } from './navigation.ts';
// Protect bookmarks, restored locations and disconnects as well as tab visibility.
export function visibleLocation(location: AppLocation, advancedConnected: boolean): AppLocation {
  return !advancedConnected && (location.view === 'calibration' || location.view === 'sketchbook' || location.view === 'profiles')
    ? { view: 'layouts' } : location;
}
