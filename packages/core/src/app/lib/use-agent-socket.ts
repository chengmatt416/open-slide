import { useEffect, useState } from 'react';
import { onServerEvent } from './server-events';

export function useAgentSocketConnected() {
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    const offConnect = onServerEvent('connect', () => setConnected(true));
    const offDisconnect = onServerEvent('disconnect', () => setConnected(false));
    return () => {
      offConnect();
      offDisconnect();
    };
  }, []);
  return connected;
}
