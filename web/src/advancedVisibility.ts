import type { AppLocation } from './navigation.ts';
// Protect bookmarks, restored locations and disconnects as well as tab visibility.
export function visibleLocation(location: AppLocation, advancedConnected: boolean): AppLocation {
  // Apps are for the original HexBoard.
  const hidden = advancedConnected ? location.view === 'apps' : location.view === 'calibration' || location.view === 'sketchbook' || location.view === 'profiles';
  return hidden ? { view: 'layouts' } : location;
}
