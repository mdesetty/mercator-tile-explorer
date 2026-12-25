import { useEffect, useState } from 'react';
import {
  createSimulatorState,
  stepSimulatorState,
  type SimulatorState,
} from './simulator';
import type { OpsMode, SimulatorScenarioId } from '../types/dispatch';

export function useDispatchSimulator(opsMode: OpsMode) {
  const [scenarioId, setScenarioId] = useState<SimulatorScenarioId>('convective-storm');
  const [simPlaying, setSimPlaying] = useState<boolean>(true);
  const [simSpeed, setSimSpeed] = useState<1 | 5 | 20>(5);
  const [simState, setSimState] = useState<SimulatorState>(() =>
    createSimulatorState('convective-storm'),
  );

  useEffect(() => {
    if (opsMode !== 'simulator' || !simPlaying) return;
    const tickMs = 250;
    const interval = window.setInterval(() => {
      const simDeltaSec = (tickMs / 1000) * simSpeed * 2.4;
      setSimState((prev) => stepSimulatorState(prev, simDeltaSec));
    }, tickMs);
    return () => window.clearInterval(interval);
  }, [opsMode, simPlaying, simSpeed]);

  return {
    scenarioId,
    setScenarioId,
    simPlaying,
    setSimPlaying,
    simSpeed,
    setSimSpeed,
    simState,
    setSimState,
  };
}
