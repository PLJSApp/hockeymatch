-- HockeyMatch web : confidentialité (14/12/2026)
-- À exécuter dans Supabase > SQL Editor > New query, PARTIE PAR PARTIE, dans l'ordre.
-- Avant la partie 3 : publier la nouvelle version de l'appli et l'ouvrir sur chaque téléphone qui arbitre.

-- =====================================================================
-- PARTIE 1. Suppression du compte par l'arbitre (bouton dans l'écran Compte)
-- Efface l'utilisateur ; ses matchs et ses partages partent avec lui (on delete cascade).
-- =====================================================================

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Pas connecté';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;


-- =====================================================================
-- PARTIE 2. Effacement automatique, chaque nuit à 3 h (heure UTC)
-- D'abord : Database > Extensions > chercher "pg_cron" > Enable.
-- =====================================================================

-- La règle de nettoyage, dans une fonction (plus facile à relancer à la main pour tester)
create or replace function public.hmm_nettoyage()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n_matchs int;
  n_supprimes int;
  n_partages int;
begin
  -- Matchs de plus de 12 mois (date du match, sinon date de création, sinon dernière modification).
  -- Leurs partages partent avec eux (on delete cascade).
  delete from public.matches m
  where not m.deleted
    and coalesce(
          case when m.data->'info'->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (m.data->'info'->>'date')::date end,
          case when m.data->>'createdAt' ~ '^\d+$' then to_timestamp((m.data->>'createdAt')::bigint / 1000.0)::date end,
          m.updated_at::date
        ) < current_date - 365;
  get diagnostics n_matchs = row_count;

  -- Lignes « match supprimé » (servent à prévenir l'autre téléphone) : gardées 90 jours
  delete from public.matches m
  where m.deleted and m.updated_at < now() - interval '90 days';
  get diagnostics n_supprimes = row_count;

  -- Partages expirés depuis plus de 7 jours
  delete from public.shares s
  where coalesce(s.expires_at, s.updated_at) < now() - interval '7 days';
  get diagnostics n_partages = row_count;

  return jsonb_build_object('matchs', n_matchs, 'matchs_supprimes', n_supprimes, 'partages', n_partages);
end;
$$;

revoke all on function public.hmm_nettoyage() from public, anon, authenticated;

-- La tâche de nuit
select cron.schedule('hmm-nettoyage', '0 3 * * *', $$ select public.hmm_nettoyage(); $$);

-- Pour vérifier : la tâche existe, puis ses derniers passages
--   select jobid, jobname, schedule from cron.job;
--   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Pour la lancer tout de suite à la main (affiche le nombre de lignes effacées) :
--   select public.hmm_nettoyage();


-- =====================================================================
-- PARTIE 3. Nettoyage unique des noms déjà en ligne
-- SEULEMENT après avoir publié la nouvelle version et ouvert l'appli sur chaque téléphone qui arbitre
-- (sinon une ancienne version renverrait les noms à la modification suivante).
-- =====================================================================

-- 3a. Combien de matchs en ligne contiennent au moins un nom ?
select count(*) as matchs_avec_noms
from public.matches m
where not m.deleted
  and exists (
    select 1
    from jsonb_array_elements(coalesce(m.data->'teamA'->'players', '[]'::jsonb) || coalesce(m.data->'teamB'->'players', '[]'::jsonb)) p
    where coalesce(p->>'name', '') <> ''
  );

-- 3b. Vider les noms (numéros, gardien et capitaine gardés, ordre des joueurs gardé)
update public.matches m
set data = jsonb_set(
             jsonb_set(m.data, '{teamA,players}',
               (select coalesce(jsonb_agg(p || '{"name": ""}'::jsonb order by i), '[]'::jsonb)
                from jsonb_array_elements(coalesce(m.data->'teamA'->'players', '[]'::jsonb)) with ordinality as t(p, i))),
             '{teamB,players}',
               (select coalesce(jsonb_agg(p || '{"name": ""}'::jsonb order by i), '[]'::jsonb)
                from jsonb_array_elements(coalesce(m.data->'teamB'->'players', '[]'::jsonb)) with ordinality as t(p, i)))
where not m.deleted
  and m.data ? 'teamA' and m.data ? 'teamB';

-- 3c. Relancer 3a : le résultat doit être 0.
