// config.js
// Paramètres publics du projet Supabase.
// La clé "publishable" est faite pour être dans l'appli : la sécurité vient des règles RLS du schéma.
// Ne jamais mettre ici la clé secrète (sb_secret_...) ni la clé service_role.

export const SUPABASE_URL = 'https://ejseygwjukzfkhmlqvkd.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_e-m4nTc9z2uy5LSysDmg_Q_QgvRn1ep';

// Clé publique des notifications (VAPID). Vide = notifications désactivées sur la page « En direct ».
// La clé privée correspondante est uniquement dans Supabase (Edge Functions > Secrets).
export const VAPID_PUBLIC_KEY = 'BJi5apWfOPxPepkYMkpseJTXecFVr1cm4AZr3St4mNLAOTV4dizd6VQ9elqhxqfF0l5uf2o9v-MnVXXA46l1KuE';
