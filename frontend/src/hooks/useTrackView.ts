import { useEffect, useRef } from 'react';
import { track, type AnalyticsEvent } from '@/lib/analytics';

/**
 * Envoie un événement de consultation une seule fois par identifiant affiché,
 * même si le composant se re-rend (ou si les effets sont rejoués en mode strict).
 * `id` vaut null tant que la réponse de l'API n'est pas arrivée.
 */
export function useTrackView(
  event: AnalyticsEvent,
  id: number | string | null | undefined,
  properties: Parameters<typeof track>[1] = {},
): void {
  const lastTracked = useRef<string | null>(null);

  useEffect(() => {
    if (id === null || id === undefined) return;
    const key = `${event}:${id}`;
    if (lastTracked.current === key) return;
    lastTracked.current = key;
    track(event, properties);
    // Les propriétés dérivent de l'id : seul son changement compte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, id]);
}
