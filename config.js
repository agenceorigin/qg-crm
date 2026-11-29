// Réglages de connexion à TA base Supabase (projet « qg-crm »).
// Où les trouver : Supabase › ton projet qg-crm › Project Settings › API.
//  - URL : « Project URL »
//  - CLE_PUBLIQUE : la clé « anon » / « publishable » (JAMAIS la clé « service_role » / « secret »).
// La clé publique peut être visible : sans compte autorisé, elle ne donne accès à rien (sécurité RLS).
export const URL_SUPABASE = 'https://bhicentschzvltoljvkf.supabase.co';
export const CLE_PUBLIQUE = 'sb_publishable_SfMNFUZBfN9fhugkyU8bVQ_QdHr-_kn';

// Déconnexion automatique après ce nombre de minutes sans activité.
export const MINUTES_INACTIVITE = 60;
