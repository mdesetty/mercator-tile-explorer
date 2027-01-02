import { useEffect, useRef, useState } from 'react';
import { fetchAviationWeather, fetchFlightRoute, fetchLiveFlights } from './api';
import { deadReckonLiveFlights, distanceNm } from './geodesy';
import type { AviationWeatherPayload, OpsMode, TrackableAsset } from '../types/dispatch';

export function useAviationFeeds(
  opsMode: OpsMode,
  selectedCarriers: string[],
  includeAllCarriers: boolean,
) {
  const [rawLiveFlights, setRawLiveFlights] = useState<TrackableAsset[]>([]);
  const [liveFlightsRendered, setLiveFlightsRendered] = useState<TrackableAsset[]>([]);
  const [liveTotalTracked, setLiveTotalTracked] = useState<number>(0);
  const [liveUpstreamNote, setLiveUpstreamNote] = useState<string | undefined>(
    'Connecting to live adsb.lol corridors…',
  );
  const [liveWeather, setLiveWeather] = useState<AviationWeatherPayload>({
    updatedAtMs: 0,
    airports: [],
    sigmets: [],
    radar: null,
  });

  // Poll live Aviation Weather (METARs, SIGMETs, RainViewer radar) every 3 minutes
  useEffect(() => {
    let mounted = true;
    const load = () => {
      fetchAviationWeather()
        .then((data) => {
          if (mounted) setLiveWeather(data);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 180_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, []);

  // Poll live ADS-B flights sequentially (10s after each response) when in Live mode
  useEffect(() => {
    if (opsMode !== 'live') return;
    let mounted = true;
    let activeController: AbortController | null = null;
    let timerId: number | null = null;
    let inFlight = false;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (!mounted) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      timerId = window.setTimeout(() => {
        timerId = null;
        void poll();
      }, 10_000);
    };

    const poll = async () => {
      if (!mounted || (typeof document !== 'undefined' && document.hidden)) return;
      clearTimer();
      activeController?.abort();
      const reqController = new AbortController();
      activeController = reqController;
      inFlight = true;
      try {
        const res = await fetchLiveFlights(
          selectedCarriers,
          includeAllCarriers,
          reqController.signal,
        );
        if (!mounted || reqController.signal.aborted) return;
        const isDegradedEmpty = !res.upstreamOk && res.flights.length === 0;
        if (!isDegradedEmpty) {
          setRawLiveFlights(res.flights);
          setLiveFlightsRendered(res.flights);
          setLiveTotalTracked(res.totalTracked);
        }
        setLiveUpstreamNote(res.upstreamNote);
      } catch (err) {
        if ((err as Error).name !== 'AbortError' && mounted && !reqController.signal.aborted) {
          setLiveUpstreamNote('Live ADS-B feed temporarily unreachable — switch to Simulator');
        }
      } finally {
        if (activeController === reqController) {
          activeController = null;
          inFlight = false;
        }
        scheduleNext();
      }
    };

    const handleVisibilityChange = () => {
      if (!mounted || typeof document === 'undefined') return;
      if (document.hidden) {
        clearTimer();
        return;
      }
      if (!inFlight) {
        clearTimer();
        void poll();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    void poll();
    return () => {
      mounted = false;
      clearTimer();
      activeController?.abort();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [opsMode, selectedCarriers, includeAllCarriers]);

  // Smooth dead-reckoning interpolation between live 10s ADS-B polls (paused when tab is hidden)
  useEffect(() => {
    if (opsMode !== 'live' || rawLiveFlights.length === 0) return;

    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setLiveFlightsRendered(deadReckonLiveFlights(rawLiveFlights, Date.now()));
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        tick();
      }
    };

    const interval = window.setInterval(tick, 350);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      window.clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [opsMode, rawLiveFlights]);

  return {
    liveFlightsRendered,
    liveTotalTracked,
    liveUpstreamNote,
    liveWeather,
    setRawLiveFlights,
    setLiveFlightsRendered,
  };
}

export function useRouteEnrichment(
  opsMode: OpsMode,
  selectedFlight: TrackableAsset | null,
  setRawLiveFlights: React.Dispatch<React.SetStateAction<TrackableAsset[]>>,
  setLiveFlightsRendered: React.Dispatch<React.SetStateAction<TrackableAsset[]>>,
) {
  const fetchedRouteCallsignsRef = useRef(new Set<string>());

  useEffect(() => {
    if (
      opsMode !== 'live' ||
      !selectedFlight ||
      (selectedFlight.origin && selectedFlight.destination)
    ) {
      return;
    }

    const callsign = selectedFlight.callsign;
    if (fetchedRouteCallsignsRef.current.has(callsign)) return;
    fetchedRouteCallsignsRef.current.add(callsign);

    const controller = new AbortController();
    fetchFlightRoute(
      callsign,
      {
        lat: selectedFlight.lat,
        lon: selectedFlight.lon,
        headingDeg: selectedFlight.headingDeg,
        altitudeFt: selectedFlight.altitudeFt,
        verticalRateFpm: selectedFlight.verticalRateFpm,
      },
      controller.signal,
    )
      .then((route) => {
        if (controller.signal.aborted || !route?.origin || !route?.destination) return;
        const orig = route.origin;
        const dest = route.destination;
        const patch = (list: TrackableAsset[]) =>
          list.map((f) => {
            if (f.callsign !== callsign) return f;
            const remNm = Math.round(distanceNm(f.lat, f.lon, dest.lat, dest.lon));
            const etaMinutes =
              f.groundSpeedKts > 60 ? Math.round((remNm / f.groundSpeedKts) * 60) : undefined;
            return {
              ...f,
              origin: orig,
              destination: dest,
              carrierName:
                route.carrierName && f.carrierName === f.carrierIcao
                  ? route.carrierName
                  : f.carrierName,
              remainingNm: remNm,
              etaMinutes,
            };
          });
        setRawLiveFlights(patch);
        setLiveFlightsRendered(patch);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [opsMode, selectedFlight, setRawLiveFlights, setLiveFlightsRendered]);
}
