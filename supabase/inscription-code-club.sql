-- HockeyMatch web : création de compte avec le code du club (15/12/2026)
-- À exécuter une fois dans Supabase > SQL Editor > New query > Run.
-- Ensuite : Authentication > Hooks > Before User Created > Postgres > fonction public.hmm_verifier_inscription.
--
-- IMPORTANT : ce fichier est dans le dépôt GitHub public. N'y écris JAMAIS le vrai code :
-- tape-le seulement dans Supabase (étape 2 ci-dessous).

-- 1. Réglages privés (lisibles seulement par Supabase Auth, jamais par l'appli ou un visiteur)
create table if not exists public.hmm_config (
  key   text primary key,
  value text not null
);
alter table public.hmm_config enable row level security;
revoke all on public.hmm_config from anon, authenticated, public;
grant select on public.hmm_config to supabase_auth_admin;
-- Les règles RLS s'appliquent aussi à Supabase Auth : sans cette règle, il ne voit aucune ligne (corrigé le 15/12/2026)
drop policy if exists "auth lit la config" on public.hmm_config;
create policy "auth lit la config" on public.hmm_config
  for select to supabase_auth_admin using (true);

-- 2. Le code du club. Lance ce fichier tel quel, PUIS, dans une autre requête, avec ton code :
--      insert into public.hmm_config (key, value) values ('club_code', 'TON-CODE')
--      on conflict (key) do update set value = excluded.value;
--    (majuscules ou minuscules : peu importe, les espaces autour sont ignorés).
--    Cette ligne ne remplace pas un code déjà choisi :
insert into public.hmm_config (key, value) values ('club_code', 'CODE-A-CHOISIR')
on conflict (key) do nothing;

-- 3. Le contrôle, appelé par Supabase juste avant chaque création de compte
create or replace function public.hmm_verifier_inscription(event jsonb)
returns jsonb
language plpgsql
as $$
declare
  donne  text := upper(trim(coalesce(event->'user'->'user_metadata'->>'club_code', '')));
  attendu text;
begin
  select upper(trim(value)) into attendu from public.hmm_config where key = 'club_code';
  if attendu is null or attendu = '' or attendu = 'CODE-A-CHOISIR' or donne <> attendu then
    return jsonb_build_object('error', jsonb_build_object(
      'message', 'Code du club incorrect.',
      'http_code', 403));
  end if;
  return '{}'::jsonb;
end;
$$;

grant execute on function public.hmm_verifier_inscription(jsonb) to supabase_auth_admin;
revoke execute on function public.hmm_verifier_inscription(jsonb) from authenticated, anon, public;


-- =====================================================================
-- Plus tard : changer le code (si le code a circulé). Les comptes existants ne sont pas touchés.
--   update public.hmm_config set value = 'NOUVEAU-CODE' where key = 'club_code';
--
-- Voir le code actuel :
--   select value from public.hmm_config where key = 'club_code';
--
-- Attention : avec le crochet actif, « Add user » dans le tableau de bord Supabase peut aussi être refusé
-- (pas de code). Pour créer un compte à la main : désactiver le crochet le temps de l'ajout, puis le réactiver.
-- =====================================================================
