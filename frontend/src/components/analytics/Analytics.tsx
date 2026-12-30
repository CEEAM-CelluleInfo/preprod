import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { getCachedUser } from '@/services/api.config';
import {
  OPEN_CONSENT_EVENT,
  acceptTracking,
  getConsent,
  isAnalyticsConfigured,
  refuseTracking,
  trackPageview,
} from '@/lib/analytics';

/** Une page vue par changement de chemin (les query strings ne comptent pas). */
const PageviewTracker = () => {
  const { pathname } = useLocation();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    trackPageview();
  }, [pathname]);

  return null;
};

/**
 * Bandeau de consentement à la mesure d'audience.
 * Accepter suppose de confirmer avoir 15 ans ou plus : aucun suivi pour les mineurs.
 */
const ConsentBanner = () => {
  const [open, setOpen] = useState(() => isAnalyticsConfigured() && getConsent() === null);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [showAgeError, setShowAgeError] = useState(false);
  const checkboxRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const ageId = useId();
  const errorId = useId();

  useEffect(() => {
    const reopen = () => {
      if (!isAnalyticsConfigured()) return;
      setAgeConfirmed(false);
      setShowAgeError(false);
      setOpen(true);
    };
    window.addEventListener(OPEN_CONSENT_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, reopen);
  }, []);

  if (!open) return null;

  const handleAccept = () => {
    if (!ageConfirmed) {
      setShowAgeError(true);
      checkboxRef.current?.focus();
      return;
    }
    acceptTracking(getCachedUser());
    trackPageview();
    setOpen(false);
  };

  const handleRefuse = () => {
    refuseTracking();
    setOpen(false);
  };

  return (
    <section
      role="region"
      aria-labelledby={titleId}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background shadow-lg"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2 text-sm text-foreground">
          <h2 id={titleId} className="text-base font-semibold">
            Mesure d'audience
          </h2>
          <p>
            Avec votre accord, nous mesurons l'usage du site (pages vues, consultation des activités et des
            ressources) pour l'améliorer. Vos votes, votre nom et votre e-mail ne sont jamais transmis.{' '}
            <Link to="/politique-de-confidentialite" className="underline">
              En savoir plus
            </Link>
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id={ageId}
              ref={checkboxRef}
              checked={ageConfirmed}
              onCheckedChange={(value) => {
                setAgeConfirmed(value === true);
                setShowAgeError(false);
              }}
              aria-describedby={showAgeError ? errorId : undefined}
            />
            <label htmlFor={ageId}>J'ai 15 ans ou plus</label>
          </div>
          {showAgeError && (
            <p id={errorId} role="alert" className="text-destructive">
              Cochez cette case pour accepter. Sinon, choisissez « Refuser ».
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-3">
          <Button type="button" className="flex-1 md:flex-none" onClick={handleRefuse}>
            Refuser
          </Button>
          <Button type="button" className="flex-1 md:flex-none" onClick={handleAccept}>
            Accepter
          </Button>
        </div>
      </div>
    </section>
  );
};

/** À placer dans le routeur : bandeau de consentement + pages vues. */
const Analytics = () => (
  <>
    <PageviewTracker />
    <ConsentBanner />
  </>
);

export default Analytics;
