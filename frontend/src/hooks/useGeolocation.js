import { useCallback, useState } from 'react';

/**
 * Ask the browser for the current position (the user must allow it).
 *
 *   const { locate, locating, error } = useGeolocation();
 *   const pos = await locate();   // { lat: '23.022500', lng: '72.571400' } or null on failure
 *
 * Coordinates are strings with 6 decimals (~10 cm), ready for inputs and URLs.
 */
export default function useGeolocation() {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');

  const locate = useCallback(
    () =>
      new Promise((resolve) => {
        setError('');
        if (!navigator.geolocation) {
          setError('Your browser does not support location. Please enter it manually.');
          resolve(null);
          return;
        }
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            setLocating(false);
            resolve({ lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6) });
          },
          () => {
            setLocating(false);
            setError('Could not get your location. Please allow location access or enter it manually.');
            resolve(null);
          },
          { enableHighAccuracy: true, timeout: 10000 }
        );
      }),
    []
  );

  return { locate, locating, error };
}
