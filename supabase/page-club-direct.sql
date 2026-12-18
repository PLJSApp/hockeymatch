-- HockeyMatch web : page « En direct » du club (18/12/2026)
-- À exécuter UNE FOIS dans Supabase > SQL Editor > New query, AVANT de mettre en ligne la nouvelle version de l'appli.
-- Sans risque pour les données existantes : ajoute une colonne (désactivée par défaut) et une fonction de lecture.

-- 1. Chaque partage peut être affiché sur la page du club, seulement si l'arbitre l'active (désactivé par défaut)
alter table public.shares add column if not exists club_page boolean not null default false;

-- 2. Lecture publique de la liste : uniquement les partages actifs que l'arbitre a mis sur la page du club,
--    mis à jour dans les 18 dernières heures. La copie contient les numéros des joueurs, jamais les noms.
create or replace function public.list_club_live()
returns table (token text, snapshot jsonb, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.token, s.snapshot, s.updated_at
  from public.shares s
  where s.enabled
    and s.club_page
    and s.snapshot is not null
    and (s.expires_at is null or s.expires_at > now())
    and s.updated_at > now() - interval '18 hours'
  order by s.updated_at desc
  limit 50;
$$;

revoke all on function public.list_club_live() from public;
grant execute on function public.list_club_live() to anon, authenticated;

-- Pour vérifier (doit renvoyer 0 ligne tant qu'aucun arbitre n'a activé l'option) :
--   select * from public.list_club_live();
