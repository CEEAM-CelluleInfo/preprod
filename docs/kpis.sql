-- ============================================================================
-- CEEAM : KPIs issus de la base (PostgreSQL)
-- ============================================================================
-- Lecture seule, résultats agrégés uniquement :
--   * aucune liste nominative ;
--   * aucune lecture de api_vote.candidate_id (pas de croisement votant ↔ choix).
--
-- Utilisation : psql "$DATABASE_URL" -f docs/kpis.sql
-- Idéalement avec un rôle PostgreSQL en lecture seule (GRANT SELECT uniquement).
--
-- « Membre » = compte actif dont l'e-mail est vérifié (is_active AND email_verified).
-- Limites du schéma :
--   * l'historique de is_active / email_verified n'est pas conservé : les
--     dénominateurs reflètent l'état actuel des comptes ;
--   * il n'existe pas de vote d'activité : la participation par activité est
--     mesurée par les likes (api_activitylike), comme l'événement PostHog
--     vote_activite_envoye ;
--   * aucune règle d'éligibilité aux élections n'est stockée : un électeur
--     autorisé est un membre inscrit avant la clôture de la session.
-- ============================================================================

BEGIN TRANSACTION READ ONLY;

-- ----------------------------------------------------------------------------
-- 1. Total des membres
-- ----------------------------------------------------------------------------
SELECT
    COUNT(*)                                             AS comptes_total,
    COUNT(*) FILTER (WHERE is_active AND email_verified) AS membres
FROM api_user;

-- ----------------------------------------------------------------------------
-- 2. Nouveaux membres par mois (date de création du compte)
-- ----------------------------------------------------------------------------
SELECT
    to_char(date_trunc('month', date_joined), 'YYYY-MM') AS mois,
    COUNT(*)                                             AS nouveaux_membres
FROM api_user
WHERE is_active AND email_verified
GROUP BY 1
ORDER BY 1;

-- ----------------------------------------------------------------------------
-- 3. Participation par activité : membres ayant liké ÷ membres
-- ----------------------------------------------------------------------------
WITH membres AS (
    SELECT id FROM api_user WHERE is_active AND email_verified
),
total AS (
    SELECT COUNT(*) AS nb FROM membres
)
SELECT
    a.id                                                        AS activite_id,
    a.title                                                     AS activite,
    COUNT(DISTINCT l.user_id)                                   AS votants,
    total.nb                                                    AS membres_pouvant_voter,
    ROUND(100.0 * COUNT(DISTINCT l.user_id) / NULLIF(total.nb, 0), 1) AS participation_pct
FROM api_activity a
CROSS JOIN total
LEFT JOIN api_activitylike l
       ON l.activity_id = a.id
      AND l.user_id IN (SELECT id FROM membres)
WHERE a.is_published
GROUP BY a.id, a.title, total.nb
ORDER BY a.id DESC;

-- ----------------------------------------------------------------------------
-- 4. Participation par élection : votants ÷ électeurs autorisés
--    Un électeur vote une fois par poste : on compte les votants distincts.
-- ----------------------------------------------------------------------------
WITH participation AS (
    SELECT
        s.id         AS election_id,
        s.title      AS election,
        s.status     AS statut,
        s.start_date AS debut,
        (SELECT COUNT(DISTINCT v.user_id)
           FROM api_vote v
          WHERE v.vote_session_id = s.id)          AS votants,
        (SELECT COUNT(*)
           FROM api_user u
          WHERE u.is_active
            AND u.email_verified
            AND u.date_joined <= s.end_date)       AS electeurs_autorises
    FROM api_votesession s
    WHERE s.status <> 'draft'
)
SELECT
    election_id,
    election,
    statut,
    votants,
    electeurs_autorises,
    ROUND(100.0 * votants / NULLIF(electeurs_autorises, 0), 1) AS participation_pct
FROM participation
ORDER BY debut DESC;

-- ----------------------------------------------------------------------------
-- 5. Notifications envoyées par type et par mois
-- ----------------------------------------------------------------------------
SELECT
    to_char(date_trunc('month', created_at), 'YYYY-MM') AS mois,
    type,
    COUNT(*)                                            AS notifications
FROM api_notification
GROUP BY 1, 2
ORDER BY 1, 2;

ROLLBACK;
