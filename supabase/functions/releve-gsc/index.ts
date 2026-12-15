// Relevé automatique Google Search Console pour le QG.
// GET ?code=…&state=… : retour de la connexion Google (Camille autorise la lecture) → jeton gardé en privé.
// POST + en-tête x-cle : relevé de nuit (clics, affichages, CTR, position, top recherches et pages) pour chaque site visible.
// Clés lues dans cles_privees : GSC_CLIENT_ID, GSC_CLIENT_SECRET (collée par Camille), GSC_STATE, GSC_REFRESH:<email>.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ICI = 'https://bhicentschzvltoljvkf.supabase.co/functions/v1/releve-gsc';
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o, null, 1), { status: s, headers: { 'Content-Type': 'application/json' } });
const page = (t: string) => new Response('<!doctype html><meta charset="utf-8"><body style="font:18px system-ui;padding:40px;text-align:center">' + t + '</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const ENT: [RegExp, string][] = [[/brasseriecaquot/, 'brasserie'], [/ours/, 'festival'], [/agence-origin/, 'agence'], [/charcutierdunivolet/, 'Charcutier du Nivolet'],
  [/chezpejo/, 'Chez Pejo'], [/gresi/, 'Grési Paysage'], [/cosette/, 'Un brin de Cosette'], [/banche/, 'La Banche'], [/grandsmoulins|grands-moulins/, 'Pharmacie des Grands Moulins'], [/giphoto|gi-photo/, 'GI-Photo']];
const entite = (site: string) => { const d = site.replace(/^sc-domain:|^https?:\/\/|\/$/g, '').replace(/^www\./, ''); for (const [re, e] of ENT) if (re.test(d)) return e; return d; };
const jour = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  let cleS = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  try { const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = Object.values(o)[0]; if (typeof v === 'string' && v) cleS = v; } catch (_) { /* format inattendu */ }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, cleS);
  const cle = async (nom: string) => (await sb.from('cles_privees').select('valeur').eq('nom', nom).maybeSingle()).data?.valeur as string | undefined;
  const url = new URL(req.url);

  // ---- 1. retour de la connexion Google ----
  if (req.method === 'GET') {
    const pg = url.searchParams.get('page');
    if (pg === 'confidentialite') return page('<h2>QG Relevé · confidentialité</h2><p style="max-width:640px;margin:auto;text-align:left">QG Relevé est un outil interne de l’Agence Origin (Camille Aubert). Il lit uniquement, en lecture seule, les statistiques Google Search Console des sites que la personne connectée gère, pour les afficher dans son tableau de bord privé. Aucune donnée n’est vendue ni partagée. L’accès peut être retiré à tout moment depuis myaccount.google.com › Sécurité › Applications tierces. Contact : contact@agence-origin.fr</p>');
    if (pg === 'conditions') return page('<h2>QG Relevé · conditions</h2><p>Outil interne réservé à l’Agence Origin et à ses partenaires. Lecture seule des statistiques. Contact : contact@agence-origin.fr</p>');
    if (pg) return page('<h2>QG Relevé</h2><p>Relevé automatique des statistiques Google Search Console pour le tableau de bord de l’Agence Origin.</p>');
    const code = url.searchParams.get('code'), state = url.searchParams.get('state');
    if (!code || !state) return page('Lien incomplet.');
    if (state !== await cle('GSC_STATE')) return page('Lien expiré : recommence depuis le QG (Analytique › Connecter Google).');
    const [id, secret] = [await cle('GSC_CLIENT_ID'), await cle('GSC_CLIENT_SECRET')];
    if (!id || !secret) return page('Il manque la clé secrète Google dans le QG.');
    const r = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: ICI, grant_type: 'authorization_code' }) })).json();
    if (!r.refresh_token) return page('Google n’a pas donné d’accès durable (' + (r.error_description || r.error || 'inconnu') + '). Recommence depuis le QG.');
    let email = 'compte';
    try { const p = JSON.parse(atob(String(r.id_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); email = p.email || email; } catch (_) { /* pas d'id_token */ }
    await sb.from('cles_privees').upsert({ nom: 'GSC_REFRESH:' + email, valeur: r.refresh_token, maj: new Date().toISOString() });
    await sb.from('cles_privees').delete().eq('nom', 'GSC_STATE');
    return page('✅ Google Search Console est connecté pour <b>' + email + '</b>.<br><br>Tu peux fermer cet onglet et revenir au QG : le premier relevé part tout de suite.');
  }

  // ---- 2. relevé ----
  if (req.headers.get('x-cle') !== Deno.env.get('CLE_RELEVE')) return json({ erreur: 'non autorisé' }, 401);
  const journal: string[] = [];
  const [id, secret] = [await cle('GSC_CLIENT_ID'), await cle('GSC_CLIENT_SECRET')];
  const { data: comptes } = await sb.from('cles_privees').select('nom, valeur').like('nom', 'GSC_REFRESH:%');
  if (!id || !secret || !(comptes || []).length) { journal.push('Google Search Console pas encore connecté'); await sb.from('meta_releves').insert({ journal: ['[Google] ' + journal[0]] }); return json({ journal }); }
  const auj = jour(0), fin = jour(-3), debut = jour(-30); // Search Console a ~2-3 jours de retard
  const vus = new Set<string>();
  for (const c of comptes || []) {
    const email = c.nom.slice(12);
    try {
      const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ refresh_token: c.valeur, client_id: id, client_secret: secret, grant_type: 'refresh_token' }) })).json();
      if (!t.access_token) { journal.push(email + ' : accès refusé (' + (t.error_description || t.error) + ') — reconnecter Google dans le QG'); continue; }
      const H = { Authorization: 'Bearer ' + t.access_token, 'Content-Type': 'application/json' };
      const sites = ((await (await fetch('https://www.googleapis.com/webmasters/v3/sites', { headers: H })).json()).siteEntry || []).filter((s: any) => s.permissionLevel !== 'siteUnverifiedUser');
      for (const s of sites) {
        const ent = entite(s.siteUrl), cleSite = ent + '|' + s.siteUrl.replace(/^sc-domain:|^https?:\/\/|\/$|www\./g, '');
        if (vus.has(ent)) continue; // une seule propriété par site (domaine ou URL)
        const q = async (body: unknown) => (await (await fetch('https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(s.siteUrl) + '/searchAnalytics/query', { method: 'POST', headers: H, body: JSON.stringify(body) })).json());
        const tot = await q({ startDate: debut, endDate: fin, dataState: 'final' });
        if (tot.error) { journal.push(s.siteUrl + ' : ' + tot.error.message); continue; }
        const r0 = (tot.rows || [])[0] || { clicks: 0, impressions: 0, ctr: 0, position: 0 };
        vus.add(ent);
        await sb.from('stats').upsert([
          { le: auj, entite: ent, mesure: 'Google · clics 28 j', valeur: r0.clicks, note: 'auto Search Console' },
          { le: auj, entite: ent, mesure: 'Google · affichages 28 j', valeur: r0.impressions, note: 'auto Search Console' },
          { le: auj, entite: ent, mesure: 'Google · taux de clic 28 j (%)', valeur: Math.round(r0.ctr * 1000) / 10, note: 'auto Search Console' },
          { le: auj, entite: ent, mesure: 'Google · position moyenne', valeur: Math.round(r0.position * 10) / 10, note: 'auto Search Console' }], { onConflict: 'le,entite,mesure' });
        const jours = await q({ startDate: jour(-93), endDate: fin, dimensions: ['date'], rowLimit: 200 });
        const lj = (jours.rows || []).map((x: any) => ({ entite: ent, jour: x.keys[0], clics: x.clicks, affichages: x.impressions, ctr: Math.round(x.ctr * 1000) / 10, position: Math.round(x.position * 10) / 10 }));
        if (lj.length) await sb.from('gsc_jours').upsert(lj, { onConflict: 'entite,jour' });
        await sb.from('gsc_top').delete().eq('entite', ent);
        for (const dim of ['query', 'page']) {
          const top = await q({ startDate: debut, endDate: fin, dimensions: [dim], rowLimit: 10 });
          const rows = (top.rows || []).map((x: any) => ({ entite: ent, site: cleSite.split('|')[1], type: dim === 'query' ? 'recherche' : 'page', cle: x.keys[0], clics: x.clicks, affichages: x.impressions, position: Math.round(x.position * 10) / 10, maj: new Date().toISOString() }));
          if (rows.length) await sb.from('gsc_top').insert(rows);
        }
        journal.push('✓ ' + s.siteUrl + ' → ' + ent + ' : ' + r0.clicks + ' clics, ' + r0.impressions + ' affichages (28 j)');
      }
    } catch (e) { journal.push(email + ' : ' + (e as Error).message); }
  }
  await sb.from('meta_releves').insert({ journal: journal.map((l) => '[Google] ' + l) });
  return json({ journal });
});
