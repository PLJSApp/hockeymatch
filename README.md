# HockeyMatch (version web)

Version web (PWA) de HockeyMatchManager.
Étape 3 : sauvegarde en ligne (Supabase) et suivi en direct pour les parents.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique de l'appli |
| `model.js` | Données et logique de match (traduction de `SDModels.swift` et `MatchHelpers.swift`) |
| `app.js` | Écrans Matchs, Nouveau match, Match en direct et feuilles (buteur, PC, stroke, carton, timeline, rapport). Dans la timeline, toucher un événement permet de le corriger, l'annuler ou le rétablir, et « Ajouter un événement oublié » en crée un après coup ; chaque correction est gardée dans l'historique de l'événement (mention « corrigé » / « ajouté ») |
| `styles.css` | Mise en page |
| `manifest.webmanifest`, `icons/` | Installation sur l'écran d'accueil |
| `sw.js` | Fonctionnement hors ligne |
| `calendar.js` | Import des matchs depuis le calendrier hockey.be (fichier du robot Pronos Hockey) |
| `share-image.js` | Image du rapport à partager (dessinée dans l'appli, numéros seulement, logos ou initiales) |
| `colors.js` | Couleurs des équipes (d'après les logos des clubs, contraste, couleurs trop proches) |
| `data/club-colors.json` | Couleurs des clubs et liste des logos copiés, recalculées chaque lundi par la tâche GitHub |
| `data/logos/` | Copie des logos des clubs (PNG), pour l'image partagée : le site d'origine interdit de les dessiner dans une image |
| `scripts/club_colors.py`, `.github/workflows/club-colors.yml` | Tâche GitHub « Couleurs des clubs » |
| `vendor/fonts/` | Police Oswald (chiffres du chrono et du score), pour marcher hors ligne |
| `config.js` | Adresse et clé publique du projet Supabase |
| `sync.js` | Compte arbitre, synchro des matchs, partage et direct |
| `suivi.html`, `suivi.js` | Page de suivi pour les parents (numéros uniquement) |
| `vendor/` | Bibliothèques Supabase et QR code (copiées pour marcher hors ligne) |
| `supabase/schema.sql` | Tables et règles de sécurité, à exécuter une fois dans Supabase |
| `supabase/confidentialite-2026-12-14.sql` | Suppression du compte, effacement automatique (tâche de nuit), nettoyage des noms déjà en ligne |
| `supabase/inscription-code-club.sql` | Création de compte avec le code du club (crochet Supabase « Before User Created ») |
| `aide.html`, `aide/` | Mode d'emploi (rubrique Aide de l'écran Compte, « Comment ça marche » de la page parents) et ses captures |
| `confidentialite.html` | Page « vos données », liée depuis l'écran Compte et la page parents |

## Tester sur ton Mac

Le service worker ne marche pas en ouvrant `index.html` par double-clic. Lance un petit serveur dans le dossier :

```
cd chemin/vers/hmm-web
python3 -m http.server 8000
```

Puis ouvre http://localhost:8000 dans Safari.

## En ligne

- Adresse de l'appli : https://pljsapp.github.io/hockeymatch/ (page parents : suivi.html, tableau iPad : tableau.html)
- Dépôt GitHub : organisation **PLJSApp**, dépôt **hockeymatch** (anciennement pierresmons/hockeymatchumpire, déplacé le 16/12/2026). Les autres applis pourront rejoindre l'organisation : chacune aura l'adresse https://pljsapp.github.io/<nom du dépôt>/.
- Mise en ligne : glisser les fichiers de ce dossier dans le dépôt (Add file, Upload files, Commit changes). GitHub Pages : branche `main`, dossier `/ (root)`.
- Supabase (Authentication > URL Configuration) : Site URL et Redirect URLs = https://pljsapp.github.io/hockeymatch/
- Organisation : Settings > Actions > General > Workflow permissions = Read and write (pour la tâche « Couleurs des clubs »).
- Sur l'iPhone : ouvrir l'adresse dans Safari, puis Partager, puis « Sur l'écran d'accueil ».

À chaque nouvelle version : change `CACHE` dans `sw.js` (par exemple `hmm-v2` devient `hmm-v3`), sinon les téléphones gardent l'ancienne version. Change aussi `APP_VERSION` dans `app.js` avec le même numéro : il s'affiche en bas de l'écran Compte (« HockeyMatch Web · version 23 »), ce qui permet de vérifier sur le téléphone quelle version est chargée. Après une mise à jour, ouvre l'appli, ferme-la, puis rouvre-la.

## Limites connues (web)

- Pas de Live Activity ni de Dynamic Island.
- Écran verrouillé : le chrono reste juste (calculé depuis l'heure de départ), mais l'alerte sonore de fin de période ne joue qu'au retour dans l'appli.
- L'appli demande à garder l'écran allumé pendant un match (si le navigateur le permet).
- Le son ne fonctionne qu'après un premier tap dans l'appli.
- Données stockées dans le navigateur. Safari peut effacer les données d'un site non installé après 7 jours sans visite : installe l'appli sur l'écran d'accueil.

## Tâche « Couleurs des clubs »

Elle tourne sur GitHub (fichier `.github/workflows/club-colors.yml` du dépôt, créé à la main le 10/12/2026) et met à jour
`data/club-colors.json` et `data/logos/` chaque lundi (ligne `git add data/club-colors.json data/logos` dans le fichier de la tâche). Pour la relancer à la main : onglet Actions, « Couleurs des clubs », Run workflow.
Le fichier de la tâche n'est pas dans ce dossier iCloud (macOS cache les dossiers qui commencent par un point) : la version de référence est celle de GitHub.

## Confidentialité (version du 15/12/2026, cache hmm-v16)

- Les noms des joueurs restent sur le téléphone : la copie en ligne n'a que les numéros, gardien et capitaine (`withoutNames` / `restoreNames` dans model.js).
- Les matchs de plus de 12 mois sont effacés du téléphone à l'ouverture et ne sont plus envoyés ni récupérés (`isExpired`). En ligne, la tâche de nuit `hmm-nettoyage` (pg_cron, 3 h UTC) efface les matchs de plus de 12 mois, les lignes « match supprimé » de plus de 90 jours et les partages expirés depuis plus de 7 jours.
- Arrêter un partage vide la copie des parents tout de suite.
- Bouton « Supprimer mon compte » dans l'écran Compte (fonction Supabase `delete_my_account`).
- Projet Supabase : région eu-central-1 (Francfort). Contact : hockeymatchapp@icloud.com.

## Création de compte avec le code du club (15/12/2026, cache hmm-v18 : bouton Retour sur la page confidentialité)

- « Créer un compte » demande le code du club. Supabase le vérifie avant de créer le compte (Authentication > Hooks > Before User Created > fonction `public.hmm_verifier_inscription`). Sans le bon code : « Code du club incorrect ».
- Le code est rangé dans la table `public.hmm_config` (clé `club_code`), lisible seulement par Supabase Auth. Il n'est jamais dans ce dossier ni sur GitHub. Le changer : `update public.hmm_config set value = 'NOUVEAU-CODE' where key = 'club_code';`
- « Allow new users to sign up » reste activé dans Supabase. « Add user » du tableau de bord est refusé tant que le crochet est actif.

- Cache hmm-v19 (15/12/2026) : sw.js télécharge toujours les fichiers sur le serveur (cache: 'reload' à l'installation, 'no-cache' en arrière-plan). Avant, une nouvelle version pouvait garder d'anciens fichiers pendant 10 minutes sur l'iPhone.

## Mots de passe (15/12/2026, cache hmm-v20)

- 8 caractères minimum pour un nouveau compte (appli + Supabase > Authentication > Sign In / Providers > Email > Minimum password length = 8). Les comptes créés avant avec 6 caractères se connectent toujours.
- « Changer mon mot de passe » dans l'écran Compte (arbitre connecté, sans e-mail).
- Mot de passe oublié (pas encore d'envoi d'e-mails automatiques) : l'arbitre écrit à hockeymatchapp@icloud.com, puis dans SQL Editor :

      update auth.users
      set encrypted_password = extensions.crypt('MotDePasseProvisoire', extensions.gen_salt('bf'))
      where email = 'adresse.de.l.arbitre@exemple.be';

  On lui envoie ce mot de passe provisoire, il se connecte puis le change avec « Changer mon mot de passe ». Ses matchs ne sont pas touchés.

## Mode d'emploi (16/12/2026, cache hmm-v23)

- `aide.html` reprend le document Claude « HockeyMatch Web - Fonctionnalités » (guide de l'arbitre, parents, tableau iPad, club, données, limites, adresses), avec les captures dans `aide/`. Il marche hors ligne (fichiers dans `sw.js`).
- **Règle : à chaque changement de fonctionnalité, on met à jour ensemble l'appli, `aide.html` (et ses captures si l'écran change), le document Claude, et son export PDF `aide/HockeyMatch-mode-emploi.pdf`.**
- Le PDF est en ligne à https://pljsapp.github.io/hockeymatch/aide/HockeyMatch-mode-emploi.pdf (à envoyer par e-mail ou WhatsApp, ou à imprimer).
