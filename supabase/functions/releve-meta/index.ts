// Relevé automatique Meta (Instagram + Facebook) pour le QG — chaque nuit via pg_cron.
// Lit les pages que la clé META_TOKEN peut voir, range les abonnés / portée dans « stats »,
// les posts dans « meta_posts », puis remplit le bilan des posts du QG (posts.bilan) et un verdict automatique.
// Secrets attendus (Edge Functions › Secrets) : META_TOKEN (clé Meta de Camille), CLE_RELEVE (clé du planificateur).
import { createClient } from 'npm:@supabase/supabase-js@2';

const G = 'https://graph.facebook.com/v21.0/';
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o, null, 1), { status: s, headers: { 'Content-Type': 'application/json' } });
const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const MOTS: [RegExp, string][] = [
  [/caquot/, 'brasserie'], [/ours en scene|ours event/, 'festival'], [/cosette/, 'Un brin de Cosette'], [/banche/, 'La Banche'],
  [/nivolet/, 'Charcutier du Nivolet'], [/gresi/, 'Grési Paysage'], [/grands moulins|rochette/, 'Pharmacie des Grands Moulins'],
  [/gi photo/, 'GI-Photo'], [/agence origin/, 'agence']];
const devine = (nom: string) => { const n = norm(nom); for (const [re, e] of MOTS) if (re.test(n)) return e; return null; };
const mots = (s: string) => norm(s).split(' ').filter((w) => w.length >= 4 && !['restaurant', 'pharmacie', 'brasserie'].includes(w));
const memeCompte = (a: string, b: string) => { const A = mots(a), B = mots(b); if (!A.length || !B.length) return norm(a) === norm(b); const c = A.filter((w) => B.includes(w)).length; return c >= Math.min(2, A.length, B.length); };

Deno.serve(async (req) => {
  if (req.headers.get('x-cle') !== Deno.env.get('CLE_RELEVE')) return json({ erreur: 'non autorisé' }, 401);
  let cleS = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  try { const o = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = Object.values(o)[0]; if (typeof v === 'string' && v) cleS = v; } catch (_) { /* format inattendu */ }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, cleS);
  const journal: string[] = [];
  let tok = Deno.env.get('META_TOKEN');
  if (!tok) { const { data } = await sb.from('cles_privees').select('valeur').eq('nom', 'META_TOKEN').maybeSingle(); tok = data?.valeur; } // collée par Camille dans QG › Analytique
  if (!tok) { journal.push('META_TOKEN manquant : la clé Meta n’est pas encore enregistrée'); const { error: er0 } = await sb.from('meta_releves').insert({ journal }); return json({ journal, ecriture: er0 ? er0.message : 'ok' }); }
  const get = async (path: string, params: Record<string, string | number> = {}, t = tok as string) => {
    const u = new URL(G + path); Object.entries({ ...params, access_token: t }).forEach(([k, v]) => u.searchParams.set(k, String(v)));
    const j = await (await fetch(u)).json(); if (j.error) throw new Error(j.error.message); return j; };
  const unix = (jours: number) => Math.floor(Date.now() / 1000) + jours * 86400;
  const auj = new Date().toISOString().slice(0, 10);
  try {
    const { data: comptes } = await sb.from('meta_comptes').select('*');
    const carte = Object.fromEntries((comptes || []).map((c) => [c.page_id, c]));
    // 1) avec la clé de Camille : liste des pages + clés de page (permanentes) gardées en privé ; 2) si sa clé a expiré : on repart des clés de page gardées
    const champs = 'id,name,access_token,followers_count,fan_count,instagram_business_account{id,username,followers_count}';
    let pages: any[] = [];
    try { pages = (await get('me/accounts', { fields: champs, limit: 100 })).data || [];
      for (const p of pages) if (p.access_token) await sb.from('cles_privees').upsert({ nom: 'PAGE:' + p.id, valeur: p.access_token, maj: new Date().toISOString() });
    } catch (e) { journal.push('Clé Meta personnelle expirée ou refusée (' + (e as Error).message + ') : relevé avec les clés de page gardées');
      const { data: cp } = await sb.from('cles_privees').select('nom, valeur').like('nom', 'PAGE:%');
      for (const k of cp || []) { try { const p = await get(k.nom.slice(5), { fields: champs.replace('access_token,', '') }, k.valeur); pages.push({ ...p, access_token: k.valeur }); } catch (e2) { journal.push('Page ' + k.nom.slice(5) + ' : ' + (e2 as Error).message); } } }
    for (const p of pages) {
      let c = carte[p.id];
      if (!c) { const e = devine(p.name); c = { page_id: p.id, nom: p.name, entite: e, actif: !!e }; await sb.from('meta_comptes').insert(c); }
      if (!c.actif || !c.entite) { journal.push('· ' + p.name + ' : non suivie'); continue; }
      const ent = c.entite, pt = p.access_token, rows: Record<string, unknown>[] = [];
      const stat = (m: string | undefined, v: unknown) => { if (m && v != null && !isNaN(Number(v))) rows.push({ le: auj, entite: ent, mesure: m, valeur: Number(v), note: 'auto Meta' }); };
      stat('Facebook · abonnés', p.followers_count ?? p.fan_count);
      const ig = p.instagram_business_account;
      if (ig) {
        stat('Instagram · abonnés', ig.followers_count);
        try { const ins = await get(ig.id + '/insights', { metric: 'reach,total_interactions,profile_views', period: 'day', metric_type: 'total_value', since: unix(-28), until: unix(0) }, pt);
          const nm: Record<string, string> = { reach: 'Instagram · portée 28 j', total_interactions: 'Instagram · interactions 28 j', profile_views: 'Instagram · visites profil 28 j' };
          for (const m of ins.data || []) stat(nm[m.name], m.total_value?.value); } catch (e) { journal.push('IG stats ' + p.name + ' : ' + (e as Error).message); }
        try { const media = (await get(ig.id + '/media', { fields: 'id,caption,timestamp,media_type,media_product_type,permalink,like_count,comments_count', limit: 30 }, pt)).data || [];
          for (const m of media) { if (Date.now() - +new Date(m.timestamp) > 60 * 86400000) continue;
            const ins: Record<string, number> = {};
            for (const liste of ['reach,saved,shares,views,total_interactions', 'reach,saved,shares,total_interactions', 'reach,saved']) {
              try { const r = await get(m.id + '/insights', { metric: liste }, pt); (r.data || []).forEach((x: any) => { ins[x.name] = x.values?.[0]?.value ?? x.total_value?.value; }); break; } catch (_) { /* métrique indisponible pour ce format */ } }
            await sb.from('meta_posts').upsert({ id: 'ig_' + m.id, entite: ent, reseau: 'Instagram', jour: m.timestamp.slice(0, 10), texte: (m.caption || '').slice(0, 300), lien: m.permalink,
              format: m.media_product_type === 'REELS' ? 'Reel' : m.media_product_type === 'STORY' ? 'Story' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carrousel' : m.media_type === 'VIDEO' ? 'Vidéo' : 'Photo',
              portee: ins.reach ?? null, vues: ins.views ?? null, interactions: (m.like_count || 0) + (m.comments_count || 0), enregistrements: ins.saved ?? null, partages: ins.shares ?? null, maj: new Date().toISOString() }); }
        } catch (e) { journal.push('IG posts ' + p.name + ' : ' + (e as Error).message); }
      }
      try { const posts = (await get(p.id + '/published_posts', { fields: 'id,message,created_time,permalink_url,shares', limit: 30 }, pt)).data || [];
        for (const m of posts) { if (Date.now() - +new Date(m.created_time) > 60 * 86400000) continue;
          let portee = null, reac = 0; try { const r = await get(m.id + '/insights', { metric: 'post_impressions_unique,post_reactions_by_type_total' }, pt); for (const x of r.data || []) { const v = x.values?.[0]?.value; if (x.name === 'post_impressions_unique') portee = v ?? null; else if (v && typeof v === 'object') reac = Object.values(v).reduce((a: number, b: any) => a + Number(b || 0), 0); } } catch (_) { /* indisponible */ }
          await sb.from('meta_posts').upsert({ id: 'fb_' + m.id, entite: ent, reseau: 'Facebook', jour: m.created_time.slice(0, 10), texte: (m.message || '').slice(0, 300), lien: m.permalink_url,
            portee, interactions: reac, partages: m.shares?.count ?? 0, maj: new Date().toISOString() }); }
      } catch (e) { journal.push('FB posts ' + p.name + ' : ' + (e as Error).message); }
      if (rows.length) await sb.from('stats').upsert(rows, { onConflict: 'le,entite,mesure' });
      journal.push('✓ ' + p.name + ' → ' + ent + (ig ? ' (+ Instagram @' + ig.username + ')' : ' (pas d’Instagram relié)'));
    }
    // Rapprochement avec les posts du QG : même compte, même jour (± 1), même réseau → bilan + verdict auto
    const depuis = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    const { data: MP } = await sb.from('meta_posts').select('*').gte('jour', depuis);
    const { data: QP } = await sb.from('posts').select('id, jour, espace, client, reseau, verdict, verdict_auto').gte('jour', depuis).lte('jour', auj);
    const engM = (m: any) => (m.portee ? ((m.interactions || 0) + (m.enregistrements || 0) + (m.partages || 0)) / m.portee * 100 : null);
    const median = (l: number[]) => { const s = l.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
    let n = 0;
    for (const q of QP || []) {
      if (q.verdict && !q.verdict_auto) continue; // verdict posé à la main : on n'y touche pas
      const compteQ = q.client || q.espace;
      const cands = (MP || []).filter((m) => (m.entite === compteQ || memeCompte(m.entite, compteQ)) && Math.abs(+new Date(m.jour) - +new Date(q.jour)) <= 2 * 86400000 && (!q.reseau || norm(q.reseau).includes(norm(m.reseau))));
      const proches = ['Instagram', 'Facebook'].map((r) => cands.filter((m) => m.reseau === r).sort((x, y) => Math.abs(+new Date(x.jour) - +new Date(q.jour)) - Math.abs(+new Date(y.jour) - +new Date(q.jour)))[0]).filter(Boolean);
      if (!proches.length) continue;
      const somme = (k: string) => { const v = proches.map((m: any) => m[k]).filter((x: any) => x != null); return v.length ? v.reduce((a: number, b: number) => a + Number(b), 0) : null; };
      const bilan: Record<string, unknown> = { portee: somme('portee'), vues: somme('vues'), interactions: somme('interactions'), enregistrements: somme('enregistrements'), partages: somme('partages'), liens: proches.map((m) => m.lien), auto: true, maj: auj };
      Object.keys(bilan).forEach((k) => bilan[k] == null && delete bilan[k]);
      const e = bilan.portee ? ((Number(bilan.interactions) || 0) + (Number(bilan.enregistrements) || 0) + (Number(bilan.partages) || 0)) / Number(bilan.portee) * 100 : null;
      const ref = median((MP || []).filter((m) => m.entite === proches[0].entite).map(engM).filter((x): x is number => x != null));
      const vieux = +new Date(auj) - +new Date(q.jour) >= 3 * 86400000;
      const maj: Record<string, unknown> = { bilan };
      if (vieux && e != null && ref) { maj.verdict = e >= ref * 1.2 ? 'ok' : e <= ref * 0.7 ? 'repenser' : 'moyen'; maj.verdict_auto = true;
        maj.lecon = 'Auto : engagement ' + e.toFixed(1) + ' % (moyenne du compte ' + ref.toFixed(1) + ' %)'; maj.bilan_le = new Date().toISOString(); }
      await sb.from('posts').update(maj).eq('id', q.id); n++;
    }
    journal.push(n + ' post(s) du QG mis à jour');
  } catch (e) { journal.push('Erreur : ' + (e as Error).message); }
  const { error: er1 } = await sb.from('meta_releves').insert({ journal });
  return json({ journal, ecriture: er1 ? er1.message : 'ok' });
});
