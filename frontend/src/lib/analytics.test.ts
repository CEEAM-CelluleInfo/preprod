import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const posthogMock = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
}));

vi.mock('posthog-js', () => ({ default: posthogMock }));

type AnalyticsModule = typeof import('./analytics');

async function loadAnalytics(key = 'phc_test'): Promise<AnalyticsModule> {
  vi.resetModules();
  vi.stubEnv('VITE_POSTHOG_KEY', key);
  const mod = await import('./analytics');
  mod.initAnalytics();
  return mod;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  Object.values(posthogMock).forEach((fn) => fn.mockReset());
  window.localStorage.clear();
});

describe('consentement', () => {
  it("n'envoie rien avant le consentement", async () => {
    const a = await loadAnalytics();
    expect(posthogMock.opt_out_capturing).toHaveBeenCalled();
    a.track('activite_consultee', { activite_id: 1 });
    a.trackPageview();
    a.identifyUser({ id: 7, role: 'student' });
    expect(posthogMock.capture).not.toHaveBeenCalled();
    expect(posthogMock.identify).not.toHaveBeenCalled();
  });

  it("n'envoie rien après un refus, même après resetUser()", async () => {
    const a = await loadAnalytics();
    a.refuseTracking();
    a.resetUser();
    a.track('activite_consultee', { activite_id: 1 });
    expect(posthogMock.opt_in_capturing).not.toHaveBeenCalled();
    expect(posthogMock.capture).not.toHaveBeenCalled();
  });

  it('réactive la capture après reset() si le consentement est donné', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    posthogMock.opt_in_capturing.mockClear();
    a.resetUser();
    expect(posthogMock.reset).toHaveBeenCalled();
    expect(posthogMock.opt_in_capturing).toHaveBeenCalledTimes(1);
  });

  it('beforeSend bloque tout sans consentement', async () => {
    const a = await loadAnalytics();
    expect(a.beforeSend({ event: '$pageview', properties: {} } as never)).toBeNull();
  });
});

describe('identification', () => {
  it("identifie par l'id et le rôle seulement, y compris quand l'acceptation suit la connexion", async () => {
    const a = await loadAnalytics();
    const user = { id: 42, role: 'bureau', email: 'x@example.com', first_name: 'X' };
    a.identifyUser(user);
    expect(posthogMock.identify).not.toHaveBeenCalled();
    a.acceptTracking(user);
    expect(posthogMock.identify).toHaveBeenCalledWith('42', { role: 'bureau' });
  });

  it("n'identifie pas deux fois le même utilisateur", async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    a.identifyUser({ id: 1, role: 'student' });
    a.identifyUser({ id: 1, role: 'student' });
    expect(posthogMock.identify).toHaveBeenCalledTimes(1);
  });

  it('sépare deux utilisateurs successifs', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    a.identifyUser({ id: 1, role: 'student' });
    a.resetUser();
    a.identifyUser({ id: 2, role: 'admin' });
    expect(posthogMock.reset).toHaveBeenCalledTimes(1);
    expect(posthogMock.identify).toHaveBeenLastCalledWith('2', { role: 'admin' });

    // Changement de compte sans déconnexion explicite (session expirée).
    a.identifyUser({ id: 3, role: 'student' });
    expect(posthogMock.reset).toHaveBeenCalledTimes(2);
  });
});

describe('événements', () => {
  it('ne garde que les propriétés autorisées', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    a.track('bulletin_ouvert', { election_id: 3, candidat_id: 9 } as never);
    expect(posthogMock.capture).toHaveBeenCalledWith('bulletin_ouvert', { election_id: 3 });
  });

  it('refuse les événements inconnus, dont bulletin_envoye', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    a.track('bulletin_envoye' as never, {});
    expect(posthogMock.capture).not.toHaveBeenCalled();
  });

  it('beforeSend filtre les événements, les propriétés et les URL', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();

    expect(a.beforeSend({ event: '$autocapture', properties: {} } as never)).toBeNull();
    expect(a.beforeSend({ event: '$opt_in', properties: {} } as never)).toBeNull();

    const result = a.beforeSend({
      event: 'vote_activite_envoye',
      properties: {
        activite_id: 5,
        candidat: 'Jean',
        $current_url: 'https://ceeam.org/reset-password?token=secret#x',
        $referrer: 'https://ceeam.org/verify-email?token=abc',
        $browser: 'Firefox',
      },
      $set: { role: 'student', email: 'x@example.com' },
      $set_once: { $initial_current_url: 'https://ceeam.org/?a=1' },
    } as never);

    expect(result?.properties).toEqual({
      activite_id: 5,
      $current_url: 'https://ceeam.org/reset-password',
      $referrer: 'https://ceeam.org/verify-email',
      $browser: 'Firefox',
    });
    expect(result?.$set).toEqual({ role: 'student' });
    expect(result?.$set_once).toEqual({ $initial_current_url: 'https://ceeam.org/' });
  });
});

describe('robustesse', () => {
  it('reste inactif sans clé', async () => {
    const a = await loadAnalytics('');
    expect(a.isAnalyticsConfigured()).toBe(false);
    a.acceptTracking({ id: 1, role: 'student' });
    a.track('inscription_terminee');
    expect(posthogMock.init).not.toHaveBeenCalled();
    expect(posthogMock.capture).not.toHaveBeenCalled();
  });

  it('ne propage jamais une erreur PostHog', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    posthogMock.capture.mockImplementation(() => {
      throw new Error('bloqué');
    });
    posthogMock.identify.mockImplementation(() => {
      throw new Error('bloqué');
    });
    expect(() => a.track('election_consultee', { election_id: 1 })).not.toThrow();
    expect(() => a.identifyUser({ id: 1, role: 'student' })).not.toThrow();
  });

  it("reste inactif si PostHog échoue au démarrage", async () => {
    posthogMock.init.mockImplementation(() => {
      throw new Error('script bloqué');
    });
    const a = await loadAnalytics();
    expect(() => a.acceptTracking({ id: 1 })).not.toThrow();
    a.track('inscription_terminee');
    expect(posthogMock.capture).not.toHaveBeenCalled();
  });
});

describe('useTrackView', () => {
  it('envoie une seule fois par identifiant malgré les re-rendus', async () => {
    const a = await loadAnalytics();
    a.acceptTracking();
    const { useTrackView } = await import('@/hooks/useTrackView');

    const { rerender } = renderHook(
      ({ id }: { id: number | null }) => useTrackView('activite_consultee', id, { activite_id: id ?? undefined }),
      { initialProps: { id: null as number | null } },
    );
    expect(posthogMock.capture).not.toHaveBeenCalled();

    rerender({ id: 4 });
    rerender({ id: 4 });
    expect(posthogMock.capture).toHaveBeenCalledTimes(1);

    rerender({ id: 5 });
    expect(posthogMock.capture).toHaveBeenCalledTimes(2);
    expect(posthogMock.capture).toHaveBeenLastCalledWith('activite_consultee', { activite_id: 5 });
  });
});
