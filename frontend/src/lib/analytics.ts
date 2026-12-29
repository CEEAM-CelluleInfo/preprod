/**
 * Mesure d'audience (PostHog, région EU).
 *
 * Seul fichier autorisé à importer `posthog-js`. Règles :
 * - rien n'est envoyé avant le consentement (ni après un refus) ;
 * - seuls les événements et propriétés de ALLOWED_EVENTS partent, jamais un choix de vote ;
 * - l'utilisateur n'est identifié que par son id interne et son rôle ;
 * - aucune erreur PostHog ne doit remonter vers l'application.
 */
import posthog, { type CaptureResult } from 'posthog-js';

export type ConsentStatus = 'granted' | 'denied';

// Événements métier autorisés et leurs seules propriétés permises.
// `bulletin_envoye` est volontairement absent : le modèle Vote garde le lien
// votant ↔ candidat avec un horodatage, la participation se mesure en base.
export const ALLOWED_EVENTS = {
  inscription_terminee: [],
  activite_consultee: ['activite_id'],
  vote_activite_envoye: ['activite_id'],
  election_consultee: ['election_id'],
  bulletin_ouvert: ['election_id'],
  notification_ouverte: ['type'],
  ressource_consultee: ['ressource_id', 'matiere'],
} as const satisfies Record<string, readonly string[]>;

export type AnalyticsEvent = keyof typeof ALLOWED_EVENTS;
type EventProps<E extends AnalyticsEvent> = Partial<
  Record<(typeof ALLOWED_EVENTS)[E][number], string | number>
>;

// Événements internes de PostHog que l'on laisse passer.
const SYSTEM_EVENTS = new Set(['$pageview', '$identify']);

export const CONSENT_STORAGE_KEY = 'ceeam_analytics_consent';
export const OPEN_CONSENT_EVENT = 'ceeam:open-consent-settings';

const URL_PROPERTY_PATTERN = /url|referrer|href|pathname/i;

let initialized = false;
let identifiedId: string | null = null;

function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    // Le suivi ne doit jamais casser l'application.
  }
}

export function getConsent(): ConsentStatus | null {
  try {
    const value = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

function storeConsent(status: ConsentStatus): void {
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, status);
  } catch {
    // Stockage indisponible : le choix ne vaudra que pour cette page.
  }
}

/** Retire query string et ancre (jetons de vérification, de réinitialisation…). */
export function stripUrl(value: string): string {
  return value.split(/[?#]/)[0];
}

function sanitizeUrlProperties(props: Record<string, unknown> | undefined): void {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'string' && URL_PROPERTY_PATTERN.test(key)) {
      props[key] = stripUrl(value);
    }
  }
}

/** Dernier filtre avant l'envoi : liste blanche d'événements et de propriétés. */
export function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event || getConsent() !== 'granted') return null;

  const name = event.event;
  const isBusinessEvent = Object.prototype.hasOwnProperty.call(ALLOWED_EVENTS, name);
  if (!isBusinessEvent && !SYSTEM_EVENTS.has(name)) return null;

  const props = event.properties ?? {};
  if (isBusinessEvent) {
    const allowed: readonly string[] = ALLOWED_EVENTS[name as AnalyticsEvent];
    for (const key of Object.keys(props)) {
      // Les propriétés `$…` sont ajoutées par PostHog (navigateur, session…).
      if (!key.startsWith('$') && !allowed.includes(key)) delete props[key];
    }
  }
  sanitizeUrlProperties(props);

  if (event.$set) {
    for (const key of Object.keys(event.$set)) {
      if (key !== 'role' && !key.startsWith('$')) delete event.$set[key];
    }
    sanitizeUrlProperties(event.$set);
  }
  sanitizeUrlProperties(event.$set_once);

  return event;
}

/** Sans clé, le suivi est inactif et le bandeau n'a pas lieu d'être. */
export function isAnalyticsConfigured(): boolean {
  return Boolean(import.meta.env.VITE_POSTHOG_KEY);
}

export function initAnalytics(): void {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com';
  if (!key || initialized) return;

  safely(() => {
    posthog.init(key, {
      api_host: host,
      defaults: '2026-01-30',
      opt_out_capturing_by_default: true,
      opt_out_persistence_by_default: true,
      disable_session_recording: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      // Pages vues envoyées à la main par trackPageview (une par changement de route).
      capture_pageview: false,
      capture_pageleave: false,
      // Seuls les événements de ALLOWED_EVENTS sont utiles : pas de capture automatique.
      autocapture: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      capture_performance: false,
      rageclick: false,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      disable_web_experiments: true,
      advanced_disable_flags: true,
      disable_capture_url_hashes: true,
      before_send: beforeSend,
    });
    initialized = true;
    applyStoredConsent();
  });
}

/** Aligne PostHog sur le choix mémorisé (nécessaire après un reset()). */
function applyStoredConsent(): void {
  if (!initialized) return;
  if (getConsent() === 'granted') {
    posthog.opt_in_capturing({ captureEventName: false });
  } else {
    posthog.opt_out_capturing();
  }
}

export function acceptTracking(user?: { id: number | string; role?: string } | null): void {
  storeConsent('granted');
  safely(() => {
    applyStoredConsent();
    // Une identification faite avant le consentement est perdue : on la refait.
    if (user) identifyUser(user);
  });
}

export function refuseTracking(): void {
  storeConsent('denied');
  resetUser();
}

export function identifyUser(user: { id: number | string; role?: string } | null | undefined): void {
  if (!user || user.id === undefined || user.id === null) return;
  safely(() => {
    if (!initialized || getConsent() !== 'granted') return;
    const id = String(user.id);
    if (identifiedId === id) return;
    // Un autre compte était identifié dans ce navigateur : on sépare les deux.
    if (identifiedId !== null) resetUser();
    posthog.identify(id, { role: user.role ?? 'inconnu' });
    identifiedId = id;
  });
}

export function resetUser(): void {
  safely(() => {
    if (!initialized) return;
    posthog.reset();
    identifiedId = null;
    // reset() efface aussi le consentement stocké par PostHog : on réapplique le nôtre.
    applyStoredConsent();
  });
}

export function track<E extends AnalyticsEvent>(event: E, properties?: EventProps<E>): void {
  safely(() => {
    if (!initialized || getConsent() !== 'granted') return;
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_EVENTS, event)) return;
    const allowed: readonly string[] = ALLOWED_EVENTS[event];
    const clean: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(properties ?? {})) {
      if (allowed.includes(key) && (typeof value === 'string' || typeof value === 'number')) {
        clean[key] = value;
      }
    }
    posthog.capture(event, clean);
  });
}

export function trackPageview(): void {
  safely(() => {
    if (!initialized || getConsent() !== 'granted') return;
    posthog.capture('$pageview');
  });
}

/** Rouvre le bandeau de consentement (lien du pied de page). */
export function openConsentSettings(): void {
  window.dispatchEvent(new Event(OPEN_CONSENT_EVENT));
}
