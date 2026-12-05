'use client';

import { isPendingEntityId } from '@bookself/shared';
import { useEffect, useMemo, useState } from 'react';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { useBookself } from '@/lib/bookself-provider';

type WebClient = ReturnType<typeof createWebApiClient>;

export async function readResumeBook(client: WebClient, bookId: string, signal: AbortSignal) {
  return client.GET('/v1/books/{bookId}', { params: { path: { bookId } }, signal });
}

export async function readResumeMedia(client: WebClient, itemId: string, signal: AbortSignal) {
  return client.GET('/v1/media/{itemId}', { params: { path: { itemId } }, signal });
}

export function useResumeTarget<T>(
  id: string | null,
  read: (
    client: WebClient,
    id: string,
    signal: AbortSignal,
  ) => Promise<{ data?: T; response: Response }>,
  cached: (id: string) => T | undefined,
) {
  const { getToken } = useAuth();
  const { syncMode, pendingOperations } = useBookself();
  const client = useMemo(() => createWebApiClient(getToken), [getToken]);
  const [target, setTarget] = useState<T | null>();
  const [retryCount, setRetryCount] = useState(0);
  const isLocal =
    id !== null &&
    (syncMode === 'demo' ||
      isPendingEntityId(id) ||
      pendingOperations.some((op) => op.entityId === id));

  useEffect(() => {
    if (!id) return;
    if (isLocal) {
      setTarget(cached(id) ?? null);
      return;
    }
    const controller = new AbortController();
    setTarget(undefined);
    void read(client, id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setTarget(result.data ?? (result.response.status >= 500 ? cached(id) : undefined) ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setTarget(cached(id) ?? null);
      });
    return () => controller.abort();
  }, [cached, client, id, isLocal, read, retryCount]);

  function retry() {
    setRetryCount((value) => value + 1);
  }

  return { target, setTarget, retry };
}
