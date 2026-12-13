import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EMPTY_QUEUE_SNAPSHOT,
  tauriApi,
  type AudioDeviceInfo,
  type ProsodyOptions,
  type QueueSnapshot,
} from '../lib/tauri';

export interface UseAudioQueueResult {
  queue: QueueSnapshot;
  devices: AudioDeviceInfo[];
  devicesLoading: boolean;
  devicesError: string | null;
  hasVirtualCable: boolean;
  isBusy: boolean;
  speak: (
    text: string,
    voice: string,
    prosody: ProsodyOptions,
    returnFocus?: boolean,
  ) => Promise<QueueSnapshot | null>;
  stop: () => Promise<void>;
  refreshDevices: () => Promise<void>;
}

export function useAudioQueue(): UseAudioQueueResult {
  const [queue, setQueue] = useState<QueueSnapshot>(EMPTY_QUEUE_SNAPSHOT);
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState<string | null>(null);

  const refreshDevices = useCallback(async () => {
    setDevicesLoading(true);
    setDevicesError(null);
    try {
      const list = await tauriApi.listAudioDevices();
      setDevices(list);
    } catch (err) {
      setDevicesError(err instanceof Error ? err.message : String(err));
    } finally {
      setDevicesLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenQueue: (() => void) | null = null;

    void (async () => {
      try {
        const status = await tauriApi.getQueueStatus();
        if (active) setQueue(status);
      } catch {
        // Ignore initial queue read failure outside Tauri.
      }

      try {
        const stopListen = await tauriApi.listenEvent('queue-updated', (snapshot) => {
          if (active) setQueue(snapshot);
        });
        if (!active) {
          stopListen();
        } else {
          unlistenQueue = stopListen;
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    })();

    void refreshDevices();

    return () => {
      active = false;
      unlistenQueue?.();
    };
  }, [refreshDevices]);

  const speak = useCallback(
    async (
      text: string,
      voice: string,
      prosody: ProsodyOptions,
      returnFocus?: boolean,
    ): Promise<QueueSnapshot | null> => {
      const clean = text.trim();
      if (!clean) return null;

      try {
        const snapshot = await tauriApi.speakText({
          text: clean,
          voice,
          prosody,
          returnFocus,
        });
        setQueue(snapshot);
        return snapshot;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setQueue((prev) => ({
          ...prev,
          lastError: message,
        }));
        return null;
      }
    },
    [],
  );

  const stop = useCallback(async () => {
    try {
      const snapshot = await tauriApi.stopSpeech();
      setQueue(snapshot);
    } catch {
      setQueue(EMPTY_QUEUE_SNAPSHOT);
    }
  }, []);

  const hasVirtualCable = useMemo(
    () => devices.some((device) => device.isVirtualCable),
    [devices],
  );

  const isBusy = queue.phase !== 'idle' || queue.pendingCount > 0;

  return {
    queue,
    devices,
    devicesLoading,
    devicesError,
    hasVirtualCable,
    isBusy,
    speak,
    stop,
    refreshDevices,
  };
}
