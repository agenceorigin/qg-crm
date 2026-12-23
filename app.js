// QG · CRM de Camille — appli web sans installation (modules du navigateur).
// Sécurité : toutes les règles d'accès sont dans la base (supabase/schema.sql). Cette page n'affiche que ce que la base autorise.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { URL_SUPABASE, CLE_PUBLIQUE, MINUTES_INACTIVITE } from './config.js';

const sb = createClient(URL_SUPABASE, CLE_PUBLIQUE, { auth: { persistSession: true, autoRefreshToken: true } });

const ESPACES = {
  agence: { nom: 'Agence Origin', couleur: '#6A1838', ajout: 'Nouveau client',
    etapes: ['Prospect', 'Contacté', 'Proposition', 'Négociation', 'Client actif', 'Ancien client'] },
  festival: { nom: 'Ours en Scène', couleur: '#CF3F66', ajout: 'Nouveau partenaire',
    etapes: ['À démarcher', 'Contacté', 'Proposition', 'Contrat envoyé', 'Signé & encaissé'] },
  brasserie: { nom: 'Brasserie Caquot', couleur: '#C48605', ajout: 'Nouvelle demande',
    etapes: ['Demande reçue', 'Devis envoyé', 'Relancé', 'Confirmé', 'Facturé'] }
};
const CHALEUR = { chaud: 'Chaud', tiede: 'Tiède', froid: 'Froid' };

const etat = { page: 'accueil', releves: {}, session: null, role: null, prenom: '', espace: 'agence', vue: 'tableau', recherche: '', fiches: [], ouverte: null, archives: false, etapeMobile: null };
const app = document.getElementById('app');

/* ---------- petits outils (le texte est toujours inséré comme texte, jamais comme HTML) ---------- */
function el(tag, attrs = {}, ...enfants) {
  if (tag === 'textarea' && attrs.riche) return champRiche(attrs, enfants);
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.style.cssText = v; // CSSOM : autorisé par la politique de sécurité
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const e of enfants.flat()) if (e != null && e !== false) n.append(e instanceof Node ? e : document.createTextNode(String(e)));
  return n;
}
/* ---------- texte mis en forme (gras, souligné, barré, surligné) ----------
   Stocké en texte simple avec des marques lisibles par les agents : **gras**, __souligné__, ~~barré~~, ==surligné== */
const echapHtml = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function marquesEnHtml(t, sautsEnBr) {
  let h = echapHtml(t).replace(/\*\*([^\n]+?)\*\*/g, '<b>$1</b>').replace(/__([^\n]+?)__/g, '<u>$1</u>').replace(/~~([^\n]+?)~~/g, '<s>$1</s>').replace(/==([^\n]+?)==/g, '<mark>$1</mark>');
  return sautsEnBr ? h.replace(/\n/g, '<br>') : h;
}
function enRiche(t) { // texte avec marques → nœud mis en forme (le texte est échappé avant : pas de HTML étranger)
  if (!/\*\*|__|~~|==/.test(t)) return t;
  const s = document.createElement('span'); s.innerHTML = marquesEnHtml(t, false); return s;
}
function htmlEnMarques(n) {
  let out = '';
  const env = (txt, m) => txt.split('\n').map((l) => { const a = l.match(/^\s*/)[0], z = l.slice(a.length).match(/\s*$/)[0], c = l.trim(); return c ? a + m + c + m + z : l; }).join('\n');
  for (const c of n.childNodes) {
    if (c.nodeType === 3) { out += c.nodeValue.replace(/ /g, ' '); continue; }
    if (c.nodeType !== 1) continue;
    const t = c.tagName, st = c.style || {};
    if (t === 'BR') { out += '\n'; continue; }
    let x = htmlEnMarques(c);
    if (t === 'B' || t === 'STRONG' || st.fontWeight === 'bold' || +st.fontWeight >= 600) x = env(x, '**');
    if (t === 'U' || (st.textDecorationLine || st.textDecoration || '').includes('underline')) x = env(x, '__');
    if (t === 'S' || t === 'STRIKE' || t === 'DEL' || (st.textDecorationLine || st.textDecoration || '').includes('line-through')) x = env(x, '~~');
    if (t === 'MARK') x = env(x, '==');
    if (t === 'DIV' || t === 'P' || t === 'LI') { if (out && !out.endsWith('\n')) out += '\n'; out += x; }
    else out += x;
  }
  return out;
}
function champRiche(attrs, enfants) {
  const { riche, value, placeholder, className, style, rows, maxLength, oninput, ...reste } = attrs;
  const zone = el('div', { className: 'riche-zone ' + (className || ''), contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'data-placeholder': placeholder || '', style });
  const ecrire = (v) => { zone.innerHTML = marquesEnHtml(v || '', true); };
  ecrire(value != null ? value : enfants.flat().filter((e) => typeof e === 'string').join(''));
  const surligner = () => {
    const sel = window.getSelection(); if (!sel.rangeCount || sel.isCollapsed) return;
    const r = sel.getRangeAt(0); if (!zone.contains(r.commonAncestorContainer)) return;
    const dedans = (n) => { for (; n && n !== zone; n = n.parentNode) if (n.tagName === 'MARK') return n; return null; };
    const deja = dedans(r.startContainer);
    if (deja && deja === dedans(r.endContainer)) { deja.replaceWith(...deja.childNodes); return; }
    const m = document.createElement('mark'); m.append(r.extractContents()); m.querySelectorAll('mark').forEach((x) => x.replaceWith(...x.childNodes)); r.insertNode(m);
    sel.removeAllRanges(); const r2 = document.createRange(); r2.selectNodeContents(m); sel.addRange(r2);
  };
  const cmd = (c) => () => { try { document.execCommand('styleWithCSS', false, false); } catch (e) { /* ancien navigateur */ } document.execCommand(c); };
  const effacer = () => { document.execCommand('removeFormat'); const sel = window.getSelection(); if (sel.rangeCount) zone.querySelectorAll('mark').forEach((m) => { if (sel.containsNode(m, true)) m.replaceWith(...m.childNodes); }); };
  const outil = (contenu, titre, action) => el('button', { type: 'button', className: 'riche-btn', title: titre, 'aria-label': titre,
    onmousedown: (e) => { e.preventDefault(); if (document.activeElement !== zone) zone.focus(); action(); zone.dispatchEvent(new Event('input', { bubbles: true })); } }, contenu);
  const barre = el('div', { className: 'riche-barre', role: 'toolbar', 'aria-label': 'Mise en forme' },
    outil(el('b', {}, 'G'), 'Gras (⌘B)', cmd('bold')), outil(el('u', {}, 'S'), 'Souligné (⌘U)', cmd('underline')),
    outil(el('s', {}, 'ab'), 'Barré', cmd('strikeThrough')), outil(el('mark', {}, 'Surligner'), 'Surligner', surligner),
    outil('⌫', 'Enlever la mise en forme', effacer));
  zone.addEventListener('paste', (e) => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
  zone.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'u') { e.preventDefault(); cmd('underline')(); zone.dispatchEvent(new Event('input', { bubbles: true })); } });
  const bloc = el('div', Object.assign({ className: 'riche' }, reste), barre, zone);
  Object.defineProperty(bloc, 'value', { get: () => htmlEnMarques(zone).replace(/\n+$/, ''), set: (v) => ecrire(v) });
  bloc.focus = () => zone.focus();
  if (oninput) bloc.addEventListener('input', oninput);
  return bloc;
}
const dateFr = (d) => d ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d)) : '';
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const proprio = () => etat.role === 'proprietaire';
const espacesVisibles = () => etat.role === 'equipe' || etat.apercu ? ['festival', 'brasserie'] : proprio() ? Object.keys(ESPACES) : ['agence'];
// Vue « équipe » (Méline) : Festival + Brasserie seulement. etat.apercu = Camille regarde le QG comme Méline (lien ?apercu=equipe).
// La vraie protection est dans la base (règles « … : equipe », 15/12/2026) ; cette vue ne fait que l'affichage.
const vueEquipe = () => etat.role === 'equipe' || !!etat.apercu;
try { if (new URLSearchParams(location.search).get('apercu') === 'equipe') etat.apercu = true; } catch (e) { /* rien */ }

/* ---------- thème clair / sombre, choisi à la main (clair par défaut) ---------- */
const themeChoisi = () => { try { return localStorage.getItem('qg_theme') === 'sombre' ? 'sombre' : 'clair'; } catch (e) { return 'clair'; } };
const appliquerTheme = () => { const t = themeChoisi(); document.documentElement.classList.toggle('sombre', t === 'sombre'); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'sombre' ? '#16131D' : '#F3F2F7'; };
appliquerTheme();
function boutonTheme() {
  const t = themeChoisi();
  return el('div', { className: 'theme-choix', role: 'group', 'aria-label': 'Apparence' },
    [['clair', '☀️ Clair'], ['sombre', '🌙 Sombre']].map(([k, txt]) => el('button', { className: t === k ? 'actif' : '', 'aria-pressed': String(t === k), onclick: () => { try { localStorage.setItem('qg_theme', k); } catch (e) {} appliquerTheme(); rendu(); } }, txt)));
}

/* ---------- dictée vocale : un micro sur chaque champ à remplir (reconnaissance du navigateur, gratuite) ---------- */
(() => {
  const Reco = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Reco) return;
  const micro = el('button', { type: 'button', className: 'micro-flottant', 'aria-label': 'Dicter', title: 'Dicter : parle, j’écris', hidden: true }, '🎙️');
  const bulle = el('div', { className: 'micro-bulle', hidden: true });
  document.body.append(micro, bulle);
  let champ = null, reco = null, ecoute = false;
  const riche = (n) => n && n.classList && n.classList.contains('riche-zone');
  const eligible = (n) => n && (riche(n) || (!n.readOnly && !n.disabled && (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && ['text', 'search', ''].includes(n.getAttribute('type') || '')))));
  const placer = () => {
    if (!champ || !document.body.contains(champ)) { if (!ecoute) micro.hidden = true; return; }
    const r = champ.getBoundingClientRect(), t = 34; if (!r.width) { micro.hidden = true; return; }
    micro.style.left = (r.right - t - 6) + 'px';
    micro.style.top = (champ.tagName === 'TEXTAREA' || riche(champ) ? r.bottom - t - 6 : r.top + (r.height - t) / 2) + 'px';
    bulle.style.left = Math.max(8, r.right - 300) + 'px'; bulle.style.top = (parseFloat(micro.style.top) - 48) + 'px';
    micro.hidden = false;
  };
  document.addEventListener('focusin', (e) => { if (eligible(e.target)) { if (ecoute && champ !== e.target) reco.stop(); champ = e.target; champ.classList.add('avec-micro'); placer(); } });
  document.addEventListener('focusout', () => setTimeout(() => { if (!ecoute && !eligible(document.activeElement)) micro.hidden = true; }, 200));
  window.addEventListener('scroll', placer, true); window.addEventListener('resize', placer);
  micro.addEventListener('mousedown', (e) => e.preventDefault());
  const inserer = (texte) => {
    if (!champ || !texte) return;
    if (riche(champ)) { champ.focus(); const avant = champ.innerText.replace(/\s+$/, ''); const debut = !avant || /[.!?]$/.test(avant);
      document.execCommand('insertText', false, (avant ? ' ' : '') + (debut ? texte.charAt(0).toUpperCase() + texte.slice(1) : texte)); return; }
    const v = champ.value, d = champ.selectionStart != null ? champ.selectionStart : v.length, f = champ.selectionEnd != null ? champ.selectionEnd : d;
    const avant = v.slice(0, d), sep = avant && !/\s$/.test(avant) ? ' ' : '';
    const debutPhrase = !avant.trim() || /[.!?]\s*$/.test(avant);
    const t = debutPhrase ? texte.charAt(0).toUpperCase() + texte.slice(1) : texte;
    champ.value = avant + sep + t + v.slice(f);
    const pos = (avant + sep + t).length; try { champ.setSelectionRange(pos, pos); } catch (e) { /* champ sans sélection */ }
    champ.dispatchEvent(new Event('input', { bubbles: true }));
  };
  micro.addEventListener('click', () => {
    if (ecoute) { reco.stop(); return; }
    if (!champ) return;
    reco = new Reco(); reco.lang = 'fr-FR'; reco.continuous = true; reco.interimResults = true;
    reco.onresult = (e) => { let inter = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) inserer(r[0].transcript.trim()); else inter += r[0].transcript; }
      bulle.textContent = inter ? '🎙️ ' + inter : ''; bulle.hidden = !inter; placer(); };
    reco.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') alert('Pour dicter, autorise le micro pour Mon QG (une fenêtre te le demande, ou dans les réglages du navigateur).'); };
    reco.onend = () => { ecoute = false; micro.classList.remove('ecoute'); micro.title = 'Dicter : parle, j’écris'; bulle.hidden = true; };
    try { reco.start(); ecoute = true; micro.classList.add('ecoute'); micro.title = 'J’écoute… clique pour arrêter'; placer(); } catch (e) { console.error(e); }
  });
})();

/* ---------- inactivité : déconnexion automatique ---------- */
let minuteur;
const confiance = () => { try { return localStorage.getItem('qg_appareil_confiance') !== '0'; } catch (e) { return true; } }; // connectée en permanence par défaut ; coupable dans le menu
function basculerConfiance() { try { localStorage.setItem('qg_appareil_confiance', confiance() ? '0' : '1'); } catch (e) { /* stockage indisponible */ } reArmer(); rendu(); }
function reArmer() { clearTimeout(minuteur); if (etat.session && !confiance()) minuteur = setTimeout(() => deconnexion('Déconnectée après ' + MINUTES_INACTIVITE + ' minutes sans activité.'), MINUTES_INACTIVITE * 60000); }
['click', 'keydown', 'touchstart'].forEach((e) => window.addEventListener(e, reArmer, { passive: true }));

/* ---------- connexion par code reçu par e-mail ---------- */
const enAppli = () => { try { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; } };
function ecranConnexion(message = '') {
  let email = '';
  const err = el('p', { className: 'erreur', role: 'alert' }, message);
  const champ = el('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'ton@adresse.fr' });
  // Appli posée sur l'écran d'accueil (iPhone) : elle a sa propre mémoire, séparée de Safari.
  // Le lien de l'e-mail s'ouvre dans Safari et la connexion y reste : ici on passe donc par le code.
  const appli = enAppli();
  const bouton = el('button', { className: 'btn', type: 'submit' }, appli ? 'Recevoir mon code' : 'Recevoir mon lien');
  const form = el('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; bouton.disabled = true;
    email = champ.value.trim().toLowerCase();
    // shouldCreateUser: false → impossible de créer un compte depuis cette page.
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
    bouton.disabled = false;
    if (error) { err.textContent = 'Envoi impossible. Vérifie l’adresse (seuls les comptes autorisés reçoivent un lien).'; return; }
    ecranCode(email);
  } },
    el('div', { className: 'logo' }, 'QG'),
    el('h1', {}, 'Ton CRM'),
    el('p', {}, appli ? 'Entre ton adresse e-mail : tu reçois un code à recopier ici. Une seule fois : ensuite l’appli reste connectée.' : 'Entre ton adresse e-mail : tu reçois un lien de connexion. Pas de mot de passe à retenir.'),
    el('label', {}, 'Adresse e-mail', champ), bouton, err);
  app.className = ''; app.replaceChildren(el('div', { className: 'connexion' }, form));
  champ.focus();
}

function ecranCode(email) {
  const err = el('p', { className: 'erreur', role: 'alert' });
  const champ = el('input', { inputMode: 'numeric', autocomplete: 'one-time-code', required: true, maxLength: 10, placeholder: '123456' });
  const bouton = el('button', { className: 'btn', type: 'submit' }, 'Entrer');
  const form = el('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; bouton.disabled = true;
    const { error } = await sb.auth.verifyOtp({ email, token: champ.value.replace(/\s/g, ''), type: 'email' });
    bouton.disabled = false;
    if (error) err.textContent = 'Code incorrect ou expiré. Réessaie ou demande un nouveau code.';
  } },
    el('div', { className: 'logo' }, 'QG'),
    el('h1', {}, 'Regarde tes e-mails'),
    el('p', {}, enAppli() ? 'E-mail envoyé à ' + email + '. Ne touche pas le lien (il ouvrirait Safari) : recopie le code ici, puis reviens dans l’appli.' : 'Un e-mail a été envoyé à ' + email + '. Ouvre-le sur cet appareil et touche « Log In » : tu arrives directement dans ton CRM. Si l’e-mail contient un code, tu peux aussi l’entrer ci-dessous.'),
    el('label', {}, 'Code', champ), bouton, err,
    el('button', { type: 'button', className: 'btn btn-l', onclick: () => ecranConnexion() }, 'Changer d’adresse'));
  app.className = ''; app.replaceChildren(el('div', { className: 'connexion' }, form));
  champ.focus();
}

/* ---------- connexion valable 30 jours sur chaque appareil ---------- */
const CLE_CONNEXION = 'qg_connexion_le';
const JOURS_CONNEXION = 30; // connexion redemandée au bout de 30 jours
// Renvoie true si la connexion de cet appareil a plus de JOURS_CONNEXION jours. Une session sans date commence son compte aujourd'hui.
function connexionExpiree() {
  try {
    const t = Number(localStorage.getItem(CLE_CONNEXION));
    if (!t) { localStorage.setItem(CLE_CONNEXION, String(Date.now())); return false; }
    return Date.now() - t > (JOURS_CONNEXION || 30) * 86400000;
  } catch (e) { return false; }
}
async function deconnexion(message) {
  try { localStorage.removeItem(CLE_CONNEXION); } catch (e) { /* stockage indisponible */ }
  // « local » : ne déconnecte que cet appareil (sans ça, Supabase coupe toutes les sessions, Mac et téléphone compris).
  await sb.auth.signOut({ scope: 'local' });
  Object.assign(etat, { session: null, role: null, fiches: [], ouverte: null });
  ecranConnexion(message || '');
}

/* ---------- données ---------- */
async function chargerRole() {
  // Une coupure réseau (Mac qui sort de veille, Wi-Fi qui revient) ne doit jamais déconnecter : on réessaie.
  let data = null, error = null;
  for (let essai = 0; essai < 6; essai++) {
    ({ data, error } = await sb.from('membres').select('role, prenom').maybeSingle());
    if (!error) break;
    await new Promise((r) => setTimeout(r, 1500 * (essai + 1)));
  }
  if (error) return 'reseau';
  if (!data) return false;
  etat.role = data.role; etat.prenom = data.prenom || '';
  if (!espacesVisibles().includes(etat.espace)) etat.espace = espacesVisibles()[0];
  return true;
}
async function chargerFiches() {
  let q = sb.from('fiches_vue').select('*').eq('espace', etat.espace).order('maj_le', { ascending: false });
  if (!etat.archives) q = q.eq('archivee', false);
  const { data, error } = await q;
  if (error) { alerteErreur(error); etat.fiches = []; } else etat.fiches = data;
  etat.fichesEspace = etat.espace;
  etat.photosFiches = {};
  if ((proprio() || etat.role === 'equipe') && (etat.fiches || []).length) {
    const { data: tout } = await sb.from('coordonnees').select('fiche_id, photo, societe, interlocuteurs, telephone, email, facebook, adresse').in('fiche_id', etat.fiches.map((f) => f.id));
    etat.coordFiches = {}; (tout || []).forEach((x) => { etat.coordFiches[x.fiche_id] = x; });
    const ph = (tout || []).filter((x) => x.photo);
    if (ph && ph.length) { const { data: u } = await sb.storage.from('pieces').createSignedUrls(ph.map((x) => x.photo), 3600); const parChemin = {}; (u || []).forEach((x) => { if (x.signedUrl) parChemin[x.path] = x.signedUrl; }); ph.forEach((x) => { if (parChemin[x.photo]) etat.photosFiches[x.fiche_id] = parChemin[x.photo]; }); }
  }
}
function alerteErreur(error) {
  console.error(error);
  const b = el('p', { className: 'erreur', role: 'alert', style: 'padding:0 18px' }, 'Une action a été refusée ou a échoué. Réessaie ; si ça continue, reconnecte-toi.');
  app.prepend(b); setTimeout(() => b.remove(), 6000);
}

/* ---------- écran principal ---------- */
function filtrees() { return appliquerFT(filtreesBase()); }
function appliquerFT(l) { const F = etat.ftFiches; if (!F || etat.vue === 'trombi') return l; const auj = aujourdhui();
  l = l.filter((f) => F.f === 'tout' || (F.f === 'retard' ? f.echeance && f.echeance < auj : f.chaleur === F.f));
  if (F.t === 'echeance') l = l.slice().sort((a, b) => (a.echeance || '9999').localeCompare(b.echeance || '9999'));
  else if (F.t === 'az') l = l.slice().sort((a, b) => parNom(a.nom, b.nom)); else if (F.t === 'za') l = l.slice().sort((a, b) => parNom(b.nom, a.nom));
  else if (F.t === 'maj') l = l.slice().sort((a, b) => String(b.maj_le || '').localeCompare(String(a.maj_le || '')));
  else if (F.t === 'etape') l = l.slice().sort((a, b) => (b.etape || 0) - (a.etape || 0));
  return l; }
function filtreesBase() {
  const r = etat.recherche.trim().toLowerCase();
  return r ? etat.fiches.filter((f) => [f.nom, f.description, f.source, f.prochaine_action].join(' ').toLowerCase().includes(r)) : etat.fiches;
}
function pastilles(f) {
  const enRetard = f.echeance && f.echeance < aujourdhui();
  return el('div', { className: 'ligne' },
    statutFiche(f),
    f.echeance && el('span', { className: 'pastille ' + (enRetard ? 'retard' : 'froid') }, (enRetard ? 'En retard · ' : '') + dateFr(f.echeance)),
    f.montant != null && el('span', { className: 'pastille froid' }, Number(f.montant).toLocaleString('fr-FR') + ' €'),
    f.archivee && el('span', { className: 'pastille froid' }, 'Archivée'));
}
// Un client en cours ne s'affiche pas comme une « prospection chaude »
function estClient(f) { return (f.espace === 'agence' && f.etape >= 4) || (f.espace === 'festival' && f.etape >= 4) || (f.espace === 'brasserie' && f.etape >= 3); }
function statutFiche(f) {
  if (f.espace === 'agence' && f.etape === 5) return el('span', { className: 'pastille froid' }, 'Ancien client');
  if (estClient(f)) return el('span', { className: 'pastille client' }, f.espace === 'festival' ? 'Partenaire' : 'Client');
  return el('span', { className: 'pastille ' + f.chaleur }, 'Prospect ' + (CHALEUR[f.chaleur] || f.chaleur).toLowerCase());
}
const estMobile = () => window.matchMedia('(max-width: 700px)').matches;
function carte(f) {
  return el('button', { className: 'carte', onclick: (e) => { if (e.currentTarget.dataset.glisse) return; ouvrirFiche(f); } },
    el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:nowrap;align-items:center' }, avatarPersonne({ nom: f.nom }, (etat.photosFiches || {})[f.id], 38), el('b', {}, f.nom)), f.description && el('span', { className: 'desc' }, f.description),
    pastilles(f), f.prochaine_action && el('span', { className: 'action' }, '→ ' + f.prochaine_action));
}
/* ---------- glisser-déposer des fiches entre étapes (souris et doigt) ---------- */
const G = { depart: null, actif: false, fantome: null, cible: null, minuteur: null, node: null, f: null };
function glisserCommencer(x, y) {
  G.actif = true;
  const r = G.node.getBoundingClientRect();
  G.fantome = G.node.cloneNode(true);
  G.fantome.className = 'carte fantome';
  G.fantome.style.cssText = 'position:fixed;left:0;top:0;width:' + r.width + 'px;pointer-events:none;z-index:50';
  G.fantome.style.transform = 'translate(' + (x - r.width / 2) + 'px,' + (y - 24) + 'px) rotate(2deg)';
  document.body.append(G.fantome);
  G.node.classList.add('en-deplacement');
  document.body.classList.add('glisse-en-cours');
  if (navigator.vibrate) navigator.vibrate(15);
}
async function glisserFinir() {
  clearTimeout(G.minuteur);
  const c = G.cible, node = G.node, f = G.f, etaitActif = G.actif;
  if (c) c.classList.remove('survol');
  if (G.fantome) G.fantome.remove();
  if (node) node.classList.remove('en-deplacement');
  document.body.classList.remove('glisse-en-cours');
  Object.assign(G, { depart: null, actif: false, fantome: null, cible: null, minuteur: null, node: null, f: null });
  if (!etaitActif || !node) return;
  node.dataset.glisse = '1'; setTimeout(() => { delete node.dataset.glisse; }, 300);
  if (!c) return;
  const { error } = await sb.from('fiches').update({ etape: Number(c.dataset.etape) }).eq('id', f.id);
  if (error) return alerteErreur(error);
  await chargerFiches();
  const m = document.querySelector('main'); if (m) m.replaceChildren(vueCourante());
}
window.addEventListener('pointermove', (e) => {
  if (!G.depart) return;
  const d = Math.hypot(e.clientX - G.depart.x, e.clientY - G.depart.y);
  if (!G.actif) {
    if (e.pointerType === 'mouse' && d > 6) glisserCommencer(e.clientX, e.clientY);
    else if (e.pointerType !== 'mouse' && d > 10) { clearTimeout(G.minuteur); G.depart = null; }
    return;
  }
  const w = G.fantome.offsetWidth;
  G.fantome.style.transform = 'translate(' + (e.clientX - w / 2) + 'px,' + (e.clientY - 24) + 'px) rotate(2deg)';
  const t = document.elementFromPoint(e.clientX, e.clientY);
  const c = t && t.closest('[data-etape]');
  if (G.cible && G.cible !== c) G.cible.classList.remove('survol');
  G.cible = c && Number(c.dataset.etape) !== G.f.etape ? c : null;
  if (G.cible) G.cible.classList.add('survol');
});
window.addEventListener('pointerup', () => { if (G.depart || G.actif) glisserFinir(); });
window.addEventListener('pointercancel', () => { if (G.depart || G.actif) glisserFinir(); });
window.addEventListener('touchmove', (e) => { if (G.actif) e.preventDefault(); }, { passive: false });
function rendreDeplacable(node, f) {
  node.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    Object.assign(G, { depart: { x: e.clientX, y: e.clientY }, node, f });
    if (e.pointerType !== 'mouse') G.minuteur = setTimeout(() => { if (G.depart && G.node === node) glisserCommencer(G.depart.x, G.depart.y); }, 350);
  });
  node.addEventListener('contextmenu', (e) => { if (G.node === node) e.preventDefault(); });
  return node;
}
function vuePipeline() {
  const E = ESPACES[etat.espace];
  const liste = filtrees();
  if (estMobile()) {
    // Téléphone : une étape à la fois, choisie dans une barre qui défile.
    const nb = E.etapes.map((_, i) => liste.filter((f) => f.etape === i).length);
    if (etat.etapeMobile == null || etat.etapeMobile >= E.etapes.length) etat.etapeMobile = Math.max(0, nb.findIndex((n) => n > 0));
    const cartes = liste.filter((f) => f.etape === etat.etapeMobile);
    return el('div', {},
      el('p', { className: 'info', style: 'margin:0 0 6px' }, 'Appui long sur une fiche, puis glisse-la sur une étape pour la déplacer.'),
      el('div', { className: 'etapes', role: 'tablist' }, E.etapes.map((t, i) => el('button', { className: 'etape', role: 'tab', 'data-etape': String(i), 'aria-selected': String(i === etat.etapeMobile),
        style: i === etat.etapeMobile ? 'background:' + E.couleur + ';color:#FFF;border-color:transparent' : '',
        onclick: () => { etat.etapeMobile = i; document.querySelector('main').replaceChildren(vuePipeline()); } }, t + ' · ' + nb[i]))),
      el('div', { className: 'pile' }, cartes.length ? cartes.map((f) => rendreDeplacable(carte(f), f)) : el('p', { className: 'vide' }, 'Aucune fiche à cette étape.')));
  }
  return el('div', { className: 'pipeline' }, E.etapes.map((nomEtape, i) => {
    const cartes = liste.filter((f) => f.etape === i);
    return el('section', { className: 'colonne', 'aria-label': nomEtape, 'data-etape': String(i) },
      el('h2', {}, el('span', {}, nomEtape), el('span', {}, String(cartes.length))),
      cartes.map((f) => rendreDeplacable(carte(f), f)));
  }));
}
function vueListe() {
  const E = ESPACES[etat.espace];
  const liste = filtrees();
  if (!liste.length) return el('p', { className: 'vide' }, 'Aucune fiche.');
  if (estMobile()) return el('div', { className: 'pile' }, liste.map((f) => { const c = carte(f); c.prepend(el('span', { className: 'info' }, E.etapes[f.etape] || '')); return c; }));
  return el('table', {},
    el('thead', {}, el('tr', {}, ['Nom', 'Étape', 'Prochaine action', 'Échéance'].map((t) => el('th', {}, t)))),
    el('tbody', {}, liste.map((f) => el('tr', { className: 'cliquable', tabIndex: 0, onclick: () => ouvrirFiche(f), onkeydown: (e) => e.key === 'Enter' && ouvrirFiche(f) },
      el('td', {}, el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:nowrap' }, avatarPersonne({ nom: f.nom }, (etat.photosFiches || {})[f.id], 34), el('div', {}, el('b', {}, f.nom), el('br'), el('span', { className: 'info' }, f.description || '')))),
      el('td', {}, E.etapes[f.etape] || ''), el('td', {}, f.prochaine_action || ''), el('td', {}, dateFr(f.echeance))))));
}
function vueTableau() {
  const E = ESPACES[etat.espace];
  const liste = filtrees();
  const auj = aujourdhui();
  const dans7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const retard = liste.filter((f) => f.echeance && f.echeance < auj);
  const bientot = liste.filter((f) => f.echeance && f.echeance >= auj && f.echeance <= dans7);
  const chaudes = liste.filter((f) => f.chaleur === 'chaud' && !estClient(f));
  const priorites = [...retard, ...bientot].sort((a, b) => a.echeance.localeCompare(b.echeance))
    .concat(chaudes.filter((f) => !f.echeance && f.prochaine_action)).slice(0, 8);
  const tuile = (nom, n, ton) => el('div', { className: 'tuile ' + (ton || '') }, el('span', {}, nom), el('b', {}, String(n)));
  const max = Math.max(1, ...E.etapes.map((_, i) => liste.filter((f) => f.etape === i).length));
  return el('div', { className: 'tableau' },
    el('div', { className: 'tuiles' }, tuile('Fiches', liste.length), tuile('Prospects chauds', chaudes.length, 'chaud'), tuile('En retard', retard.length, retard.length ? 'retard' : ''), tuile('Échéance sous 7 jours', bientot.length)),
    el('section', { className: 'bloc blanc' }, el('h3', {}, 'À faire en priorité'),
      priorites.length ? el('div', { className: 'pile' }, priorites.map(carte)) : el('p', { className: 'info' }, 'Rien d’urgent : aucune échéance dépassée ni dans les 7 jours.')),
    el('section', { className: 'bloc blanc' }, el('h3', {}, 'Où en sont tes fiches'),
      E.etapes.map((t, i) => { const n = liste.filter((f) => f.etape === i).length;
        return el('button', { className: 'barreEtape', onclick: () => { etat.vue = 'pipeline'; etat.etapeMobile = i; rendu(); } },
          el('span', { className: 'nomEtape' }, t), el('span', { className: 'jauge' }, el('span', { style: 'width:' + Math.round(n / max * 100) + '%;background:' + E.couleur })), el('b', {}, String(n))); })));
}
const vueCourante = () => etat.vue === 'pipeline' ? vuePipeline() : etat.vue === 'liste' ? vueListe() : vueTableau();
// Contacts : un seul trombinoscope par entité (clients suivis + toutes les personnes)
const SECTIONS_ENT = (sec, grp) => /clients agence/i.test(sec) || (/contacts notion/i.test(sec) && /agence origin/i.test(grp || '')) ? 'agence'
  : /festival|partenaires & financeurs|prestataires & institutions/i.test(sec) ? 'festival' : /brasserie|groupe caquot/i.test(sec) ? 'brasserie' : 'autres';
const normNom = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
async function pageCrm() {
  if (!espacesVisibles().includes(etat.espace)) { etat.espace = espacesVisibles()[0]; etat.fichesEspace = null; }
  const onglet = etat.ongletContacts === 'autres' && proprio() && !vueEquipe() ? 'autres' : etat.espace;
  const E = ESPACES[onglet] || { nom: 'Autres contacts', couleur: '#374151' };
  etat.vue = 'trombi'; // annuaire simple, plus de vues « par étape » ni « liste »
  if (onglet !== 'autres' && etat.fichesEspace !== etat.espace) await chargerFiches();
  const vue = onglet === 'autres' ? 'trombi' : etat.vue;
  // personnes de l'entité
  let pers = [];
  let toutesPers = [];
  if (proprio() || etat.role === 'equipe') { const { data } = await sb.from('personnes').select('*').order('ordre'); toutesPers = data || []; pers = toutesPers.filter((x) => SECTIONS_ENT(x.section, x.groupe) === onglet); }
  const sections = [...new Set(pers.map((x) => x.section).filter(Boolean))];
  const r = normNom(etat.recherche);
  const fiches = onglet === 'autres' ? [] : etat.fiches || [];
  // une personne déjà suivie comme client n'apparaît qu'une fois : sur la carte du client
  const clesFiches = fiches.map((f) => normNom(f.nom.split('·')[0])).filter((k) => k.length > 3);
  const texteP = (x) => normNom([x.prenom, x.nom, x.societe].join(' '));
  const lien = (x) => fiches.find((f) => { const k = normNom(f.nom.split('·')[0]); return k.length > 3 && (texteP(x).includes(k) || (normNom(x.societe) && k.includes(normNom(x.societe)))); });
  const contactsDe = {}; pers.forEach((x) => { const f = lien(x); if (f) (contactsDe[f.id] = contactsDe[f.id] || []).push(x); });
  const persVis = pers.filter((x) => !lien(x) && (!r || normNom([x.prenom, x.nom, x.role, x.societe, x.sujet, x.groupe, x.email].join(' ')).includes(r)));
  const fichesVis = fiches.filter((f) => !r || normNom([f.nom, f.description, f.prochaine_action, ...(contactsDe[f.id] || []).map(texteP)].join(' ')).includes(r));
  const photos = {}; const chemins = [...new Set([...persVis, ...(persVis.some(membresGroupe) ? toutesPers : [])].filter((x) => x.photo).map((x) => x.photo))];
  if (chemins.length) { const { data: u } = await sb.storage.from('pieces').createSignedUrls(chemins, 3600); (u || []).forEach((x) => { if (x.signedUrl) photos[x.path] = x.signedUrl; }); }
  noterPortraits(toutesPers, photos);

  const ongletsE = [...espacesVisibles(), ...(proprio() && !vueEquipe() ? ['autres'] : [])];
  const nav = el('nav', { className: 'onglets sous', 'aria-label': 'Entités' }, ongletsE.map((k) => { const on = k === onglet, c = (ESPACES[k] || { couleur: '#374151' }).couleur;
    return el('button', { className: 'onglet', 'aria-pressed': String(on), style: on ? 'background:' + c : '', onclick: async () => { if (k === 'autres') etat.ongletContacts = 'autres'; else { etat.ongletContacts = null; etat.espace = k; await chargerFiches(); } rendu(); } }, (ESPACES[k] || {}).nom || 'Autres contacts'); }));
  const rech = el('input', { type: 'search', placeholder: 'Chercher un nom, une entreprise…', value: etat.recherche, 'aria-label': 'Rechercher', oninput: (e) => { etat.recherche = e.target.value; clearTimeout(etat.tRech); etat.tRech = setTimeout(rendu, 300); } });
  const barre = el('div', { className: 'barre' },
    onglet !== 'autres' ? el('button', { className: 'btn ajout', style: 'background:' + E.couleur, onclick: () => ouvrirFiche(null) }, '+ ' + E.ajout) : null,
    proprio() ? el('button', { className: 'btn btn-l', onclick: () => { etat.section = sections[0] || (onglet === 'agence' ? 'Clients agence' : onglet === 'festival' ? 'Contacts festival' : onglet === 'brasserie' ? 'Contacts brasserie' : 'Contacts'); fichePersonne(null, sections.length ? sections : [etat.section]); } }, '+ Personne') : null,
    rech,
    onglet !== 'autres' ? el('div', { className: 'vues' }, [['trombi', 'Trombinoscope'], ['pipeline', 'Par étape'], ['liste', 'Liste']].map(([k, t]) => el('button', { className: 'onglet', 'aria-pressed': String(vue === k), style: vue === k ? 'background:#374151' : '', onclick: () => { etat.vue = k; rendu(); } }, t))) : null,
    onglet !== 'autres' ? el('label', { className: 'archives', style: 'flex-direction:row;align-items:center;gap:6px' }, el('input', { type: 'checkbox', checked: etat.archives, style: 'width:auto', onchange: async (e) => { etat.archives = e.target.checked; await chargerFiches(); rendu(); } }), 'Voir les archivées') : null);
  if (vue !== 'trombi') {
    const FL = filtreTri('fiches-' + onglet, [['tout', 'Toutes', fiches.length], ['chaud', 'Chaudes', fiches.filter((f) => f.chaleur === 'chaud').length], ['tiede', 'Tièdes', fiches.filter((f) => f.chaleur === 'tiede').length], ['froid', 'Froides', fiches.filter((f) => f.chaleur === 'froid').length], ['retard', 'En retard', fiches.filter((f) => f.echeance && f.echeance < aujourdhui()).length]],
      [['etape', 'Par étape'], ['echeance', 'Prochaine échéance'], ['az', 'Nom A → Z'], ['za', 'Nom Z → A'], ['maj', 'Modifiées récemment']], E.couleur);
    etat.ftFiches = FL;
    return [nav, barre, FL.barre, el('main', {}, vueCourante())];
  }

  // Trombinoscope = annuaire pratique : photo ou logo, nom, rôle, et boutons Appeler / SMS / Mail (pas d'état de prospection, demande de Camille 15/12/2026)
  const telNet = (t) => String(t || '').replace(/[^\d+]/g, '');
  const urlSite = (p) => { const s0 = String(p.site || '').trim(); if (s0) return /^https?:/.test(s0) ? s0 : 'https://' + s0; const d = !MAILS_PERSO.test(p.email || '') ? (String(p.email || '').split('@')[1] || '') : ''; return d ? 'https://' + d : p.facebook ? 'https://www.facebook.com/' + p.facebook : null; };
  // Pas de site connu : 🔎 ouvre une recherche Google pour le retrouver (à coller ensuite dans le champ « Site internet » de la fiche)
  const chercheSite = (nom) => el('a', { href: 'https://www.google.com/search?q=' + encodeURIComponent(nom + ' site officiel'), target: '_blank', rel: 'noopener', title: 'Chercher le site de ' + nom, onclick: (e) => e.stopPropagation() }, '🔎');
  const actions = (tel, mail, web, nom) => (tel || mail || web || nom) ? el('div', { className: 'trombi-actions' },
    tel ? el('a', { href: 'tel:' + telNet(tel), title: 'Appeler ' + tel, onclick: (e) => e.stopPropagation() }, '📞') : null,
    tel ? el('a', { href: 'sms:' + telNet(tel), title: 'SMS à ' + tel, onclick: (e) => e.stopPropagation() }, '💬') : null,
    mail ? el('a', { href: 'mailto:' + mail, title: 'Écrire à ' + mail, onclick: (e) => e.stopPropagation() }, '✉️') : null,
    web ? el('a', { href: web, target: '_blank', rel: 'noopener', title: 'Site internet : ' + web.replace(/^https?:\/\//, ''), onclick: (e) => e.stopPropagation() }, '🌐') : nom ? chercheSite(nom) : null) : el('span', { className: 'info', style: 'font-size:12px' }, 'Pas de numéro');
  // Coordonnées écrites en clair + prochain RDV en rouge, tiré de l'agenda Google synchronisé (demande de Camille 16/12/2026)
  if (proprio() && !etat.releves) { try { await chargerReleves(); } catch (e) { /* agenda indisponible */ } }
  const auj0 = new Date().toLocaleDateString('sv-SE'); // date locale (Paris), pas UTC : après minuit, hier n'est plus « à venir »
  const agendaF = (((etat.releves || {}).agenda || {}).items || []).filter((x) => x.d && x.d >= auj0 && x.t).map((x) => Object.assign({}, x, { n: ' ' + normNom(x.t) + ' ' })).sort((a, b) => (a.d + (a.h || '')).localeCompare(b.d + (b.h || '')));
  const MOTS_VIDES = new Set(['direction', 'toi', 'camille', 'a trouver', 'trouver', 'contact', 'contacts', 'rdv', 'ours', 'ours en scene', 'brasserie', 'festival', 'equipe', 'presidence', 'co presidence', 'secretaire', 'tresorier']);
  const clesRdv = (...txts) => [...new Set(txts.flatMap((t) => String(t || '').split(/\s*[·,\/]\s*|\s+et\s+|\s+-\s+/)).map(normNom).filter((k) => k.length >= 4 && !MOTS_VIDES.has(k)))];
  const prochainRdv = (cles) => cles.length ? agendaF.find((x) => cles.some((k) => x.n.includes(' ' + k + ' '))) : null;
  const dateRdv = (x) => { const t = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(x.d + 'T12:00:00')); return t + (x.h ? ' · ' + x.h.replace(':', 'h') : ''); };
  const telsGroupe = (x) => (Array.isArray(x.contacts) ? x.contacts : []).filter((c) => c && c.tel);
  const infos = (tel, mail, adr, rdv, autres) => (tel || mail || adr || rdv || (autres || []).length) ? el('div', { className: 'trombi-infos' },
    ...(autres || []).map((c) => el('a', { href: 'tel:' + telNet(c.tel), onclick: (e) => e.stopPropagation(), title: 'Appeler ' + (c.p || '') }, '📞 ' + (c.p ? String(c.p).split(' ')[0] + ' : ' : '') + c.tel)),
    tel ? el('a', { href: 'tel:' + telNet(tel), onclick: (e) => e.stopPropagation() }, '📞 ' + tel) : null,
    mail ? el('a', { href: 'mailto:' + mail, onclick: (e) => e.stopPropagation(), title: mail }, '✉️ ' + mail) : null,
    adr ? el('span', { title: adr }, '📍 ' + adr) : null,
    rdv ? el('span', { className: 'trombi-rdv', title: rdv.t }, '📅 Prochain RDV : ' + dateRdv(rdv)) : null) : null;
  const imgOu = (url, logo, p, t) => url ? avatarPersonne(p, url, t) : logo ? el('img', { className: 'avatar-photo', src: logo, alt: '', style: 'width:' + t + 'px;height:' + t + 'px;object-fit:contain;background:#fff;padding:10px', onerror: (e) => e.target.replaceWith(avatarPersonne(p, null, t)), onload: (e) => { if (e.target.naturalWidth < 32) e.target.replaceWith(avatarPersonne(p, null, t)); } }) : avatarPersonne(p, null, t);
  const carteFiche = (f) => { const cs = contactsDe[f.id] || [], cf = (etat.coordFiches || {})[f.id] || {}, c0 = cs.find((x) => x.telephone || x.email) || {};
    return el('div', { className: 'trombi', role: 'button', tabIndex: 0, onclick: () => ouvrirFiche(f) },
      imgOu((etat.photosFiches || {})[f.id], logoSociete({ email: cf.email || c0.email, site: c0.site, facebook: cf.facebook || (cs.find((x) => x.facebook) || {}).facebook }), { nom: f.nom }, 84),
      el('b', { className: 'trombi-nom' }, f.nom.split('·')[0].trim()),
      (() => { const cf = (etat.coordFiches || {})[f.id] || {}; const k = normNom(f.nom.split('·')[0]); const stock = (cf.interlocuteurs || []).map((x) => [x.prenom, x.nom].filter(Boolean).join(' ')).filter(Boolean);
        if (stock.length || cf.societe) return el('span', { className: 'trombi-role' }, [cf.societe && normNom(cf.societe) !== k ? cf.societe : null, stock.slice(0, 3).join(', ')].filter(Boolean).join(' · ') || null);
        const noms = [...new Set(cs.flatMap((x) => (x.prenom ? [x.prenom + ' ' + x.nom] : String(x.nom || '').split(/\s*[\/,]\s*|\s+-\s+/)).map((t) => t.trim())).filter((t) => t && normNom(t) !== k && !k.includes(normNom(t)) && !normNom(t).includes(k)))];
        return noms.length ? el('span', { className: 'trombi-role' }, noms.slice(0, 2).join(', ')) : f.nom.includes('·') ? el('span', { className: 'trombi-role' }, f.nom.split('·').slice(1).join('·').trim()) : null; })(),
      infos(cf.telephone || c0.telephone, cf.email || c0.email, cf.adresse || c0.adresse, prochainRdv(clesRdv(f.nom.split('·')[0], cf.societe, ...(cf.interlocuteurs || []).map((x) => [x.prenom, x.nom].filter(Boolean).join(' ')), ...cs.map((x) => [x.prenom, x.nom].filter(Boolean).join(' '))))),
      actions(cf.telephone || c0.telephone, cf.email || c0.email, urlSite({ site: c0.site, email: cf.email || c0.email, facebook: cf.facebook || (cs.find((x) => x.facebook) || {}).facebook }), f.nom.split('·')[0].trim())); };
  const cartePers = (x) => el('div', { className: 'trombi', role: 'button', tabIndex: 0, onclick: () => fichePersonne(x, sections) },
    membresGroupe(x) ? avatarsPersonne(x, photos[x.photo], 72) : imgOu(photos[x.photo], logoSociete(x), x, 72),
    el('b', { className: 'trombi-nom' }, nomCarte(x)),
    x.role ? el('span', { className: 'trombi-role' }, x.role) : null,
    x.societe ? el('span', { className: 'info' }, x.societe) : null,
    infos(x.telephone, x.email, x.adresse, prochainRdv(clesRdv([x.prenom, x.nom].filter(Boolean).join(' '), x.nom, x.societe)), telsGroupe(x)),
    actions(x.telephone, x.email, urlSite(x), ['Équipe festival', 'Groupe Caquot'].includes(x.section) ? null : (x.societe || x.nom)));
  // clients suivis, rangés par statut
  const etapes = (ESPACES[onglet] || {}).etapes || [];
  const ordre = [...etapes.keys()].reverse().filter((i) => !(onglet === 'agence' && i === 5)).concat(onglet === 'agence' ? [5] : []);
  const titreEtape = (i) => onglet === 'agence' ? (i === 4 ? 'Clients' : i === 5 ? 'Anciens clients' : etapes[i]) : etapes[i];
  const grp = (x) => x.groupe || x.section || 'Autres';
  const groupes = [...new Set(persVis.map(grp))];
  const libFiches = onglet === 'festival' ? 'Partenaires suivis' : onglet === 'brasserie' ? 'Demandes suivies' : onglet === 'agence' ? 'Clients suivis' : 'Fiches suivies';
  const FT = filtreTri('contacts-' + onglet,
    [['tout', 'Tout', fichesVis.length + persVis.length], ...(fichesVis.length ? [['fiches', libFiches, fichesVis.length]] : []), ...groupes.map((g) => ['g:' + g, courtGroupe(g), persVis.filter((x) => grp(x) === g).length])],
    [['categorie', 'Par catégorie'], ['az', 'Nom A → Z'], ['za', 'Nom Z → A'], ['societe', 'Par entreprise'], ['echeance', 'Prochaine échéance']], E.couleur);
  const voirF = FT.f === 'tout' || FT.f === 'fiches', voirG = (g) => FT.f === 'tout' || FT.f === 'g:' + g;
  const nomP = (x) => [x.prenom, x.nom].filter(Boolean).join(' ');
  const trierF = (l) => FT.t === 'az' ? l.slice().sort((a, b) => parNom(a.nom, b.nom)) : FT.t === 'za' ? l.slice().sort((a, b) => parNom(b.nom, a.nom)) : FT.t === 'echeance' ? l.slice().sort((a, b) => (a.echeance || '9999').localeCompare(b.echeance || '9999')) : l;
  const trierP = (l) => FT.t === 'az' ? l.slice().sort((a, b) => parNom(nomP(a), nomP(b))) : FT.t === 'za' ? l.slice().sort((a, b) => parNom(nomP(b), nomP(a))) : FT.t === 'societe' ? l.slice().sort((a, b) => parNom(a.societe || '~', b.societe || '~') || parNom(nomP(a), nomP(b))) : l;
  let blocsF = [], blocsP = [];
  if (FT.t === 'categorie' || FT.t === 'echeance') {
    blocsF = voirF && fichesVis.length ? [bloc(libFiches, String(fichesVis.length), el('div', { className: 'grille-trombi' }, (FT.t === 'echeance' ? trierF(fichesVis) : fichesVis.slice().sort((a, b) => parNom(a.nom, b.nom))).map(carteFiche)))] : [];
    blocsP = groupes.filter(voirG).map((g) => { const l = trierP(persVis.filter((x) => grp(x) === g)); return bloc(courtGroupe(g), String(l.length), el('div', { className: 'grille-trombi petite' }, l.map(cartePers))); });
  } else { // un seul trombinoscope trié, toutes catégories filtrées confondues
    const tous = [...(voirF ? fichesVis.map((f) => ({ n: f.nom, s: '', c: () => carteFiche(f) })) : []), ...persVis.filter((x) => voirG(grp(x))).map((x) => ({ n: nomP(x), s: x.societe || '', c: () => cartePers(x) }))];
    tous.sort((a, b) => FT.t === 'za' ? parNom(b.n, a.n) : FT.t === 'societe' ? (parNom(a.s || '~', b.s || '~') || parNom(a.n, b.n)) : parNom(a.n, b.n));
    if (tous.length) blocsP = [bloc(FT.t === 'societe' ? 'Par entreprise' : 'Par nom', String(tous.length), el('div', { className: 'grille-trombi petite' }, tous.map((x) => x.c())))];
  }
  // Annuaire simple (demande de Camille 15/12/2026) : une recherche, un bouton Ajouter, tous les contacts de A à Z, sans filtres ni étapes.
  if (onglet !== 'autres') {
    const vus = new Set(), cartes = [];
    const tousC = [...fichesVis.map((f) => ({ n: f.nom.split('·')[0].trim(), tel: ((etat.coordFiches || {})[f.id] || {}).telephone, c: () => carteFiche(f) })),
      ...persVis.map((x) => ({ id: x.id, n: nomP(x), tel: x.telephone, c: () => cartePers(x) }))].sort((a, b) => (b.tel ? 1 : 0) - (a.tel ? 1 : 0));
    tousC.forEach((x) => { const k = normNom(x.n); if (k && vus.has(k)) return; vus.add(k); cartes.push(x); });
    cartes.sort((a, b) => parNom(a.n, b.n));
    const simple = el('div', { className: 'barre' },
      el('button', { className: 'btn ajout', style: 'background:' + E.couleur, onclick: () => fichePersonne(null, sections.length ? sections : [onglet === 'festival' ? 'Contacts festival' : onglet === 'brasserie' ? 'Contacts brasserie' : 'Contacts']) }, '+ Ajouter un contact'), rech);
    // Chefs de pôle en tête (demande de Camille 16/12/2026 : « je ne trouve pas facilement les chefs de pôle »), masqués pendant une recherche
    const chefs = !r ? persVis.filter((x) => /référents de commission|chefs? de pôle/i.test(x.groupe || '')) : [];
    const carteChef = (x) => el('div', { className: 'trombi chef-pole', role: 'button', tabIndex: 0, onclick: () => fichePersonne(x, sections) },
      el('span', { className: 'chef-pole-titre', style: 'color:' + E.couleur }, x.role || 'Pôle à préciser'),
      membresGroupe(x) ? avatarsPersonne(x, photos[x.photo], 52) : imgOu(photos[x.photo], null, x, 52),
      el('b', { className: 'trombi-nom' }, nomCarte(x)),
      infos(x.telephone, x.email, x.adresse, prochainRdv(clesRdv([x.prenom, x.nom].filter(Boolean).join(' '), x.nom)), telsGroupe(x)),
      actions(x.telephone || (telsGroupe(x)[0] || {}).tel, x.email, null, null));
    const idsChefs = new Set(chefs.map((x) => x.id));
    const reste = chefs.length ? cartes.filter((x) => !(x.id && idsChefs.has(x.id))) : cartes;
    const grilleTous = reste.length ? el('div', { className: 'grille-trombi petite' }, reste.map((x) => x.c())) : el('p', { className: 'info' }, r ? 'Personne ne correspond.' : 'Aucun contact.');
    return [nav, simple, el('main', {}, el('div', { className: 'tableau large' },
      ...(chefs.length ? [bloc('Chefs de pôle · commissions', String(chefs.length), el('div', { className: 'grille-trombi petite chefs-pole' }, chefs.map(carteChef))), bloc('Tous les contacts', String(reste.length), grilleTous)] : [grilleTous])))];
  }
  const vide = !blocsF.length && !blocsP.length;
  return [nav, barre, FT.barre, el('main', {}, el('div', { className: 'tableau large' }, ...blocsF, ...blocsP, vide ? el('p', { className: 'info' }, r ? 'Personne ne correspond.' : 'Rien dans ce filtre.') : null))];
}


/* ---------- barre commune « Filtrer · Trier » (une par liste, mémorisée sur l'appareil) ---------- */
const lireFT = (cle) => { try { return JSON.parse(localStorage.getItem('qg_ft_' + cle) || '{}'); } catch (e) { return {}; } };
const ecrireFT = (cle, v) => { try { localStorage.setItem('qg_ft_' + cle, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } };
// filtres : [[id, libellé, nombre?]] (le premier = tout) ; tris : [[id, libellé]]. Renvoie { f, t, barre }.
function filtreTri(cle, filtres, tris, couleur) {
  const m = lireFT(cle);
  const f = filtres.some(([k]) => k === m.f) ? m.f : filtres[0][0];
  const tr = tris.some(([k]) => k === m.t) ? m.t : tris[0][0];
  const maj = (champ, v) => { ecrireFT(cle, Object.assign({}, m, { f, t: tr }, { [champ]: v })); rendu(); };
  const barre = el('div', { className: 'ft' },
    filtres.length > 1 ? el('div', { className: 'ft-filtres', role: 'group', 'aria-label': 'Filtrer' }, el('span', { className: 'ft-lib' }, 'Filtrer'),
      filtres.map(([k, lib, n]) => el('button', { type: 'button', className: 'ft-puce', 'aria-pressed': String(f === k), style: f === k ? 'background:' + (couleur || '#374151') + ';border-color:' + (couleur || '#374151') + ';color:#FFFFFF' : '', onclick: () => maj('f', k) }, lib, n != null ? el('span', { className: 'ft-n' }, String(n)) : null))) : null,
    tris.length > 1 ? el('label', { className: 'ft-tri' }, el('span', { className: 'ft-lib' }, 'Trier'),
      el('select', { 'aria-label': 'Trier', onchange: (e) => maj('t', e.target.value) }, tris.map(([k, lib]) => el('option', { value: k, selected: tr === k }, lib)))) : null);
  return { f, t: tr, barre };
}
const parNom = (a, b) => String(a || '').localeCompare(String(b || ''), 'fr', { sensitivity: 'base' });
const courtGroupe = (g) => String(g || 'Autres').replace(/\s*\(.*\)\s*/g, '').replace(/^Les référents de commission$/i, 'Référents de commission').trim();

/* ---------- autres pages : accueil, qui est qui, posts, réseaux ---------- */
const ENT = { oes: ['Festival', '#FCE7ED', '#A3264A'], bc: ['Brasserie', '#FFF3CC', '#7A5600'], ao: ['Agence', '#F5E1E7', '#7A1A37'], cn: ['Charcutier', '#FDE8D7', '#A04A0B'], ve: ['Veilleuse', '#ECE7FB', '#4C3A86'], perso: ['Perso', '#E3F3E8', '#226B3C'],
  agence: ['Agence', '#F5E1E7', '#7A1A37'], clients: ['Client agence', '#F5E1E7', '#7A1A37'], brasserie: ['Brasserie', '#FFF3CC', '#7A5600'], festival: ['Festival', '#FCE7ED', '#A3264A'] };
const chip = (k, texte) => { const e = ENT[k] || ENT.perso; return el('span', { className: 'pastille', style: 'background:' + e[1] + ';color:' + e[2] }, texte || e[0]); };
const jourFr = (d) => { const t = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(d + 'T12:00:00')); return t.charAt(0).toUpperCase() + t.slice(1); };
const ajouterJours = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const luLe = (r) => r && r.lu ? 'relevé ' + new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(r.lu)) : '';
async function chargerReleves() {
  if (!proprio()) return;
  const { data } = await sb.from('releves').select('cle, donnees, lu');
  etat.releves = {}; (data || []).forEach((r) => { etat.releves[r.cle] = r.donnees || {}; etat.releves[r.cle].__lu = r.lu; });
}
function bloc(titre, info, ...contenu) { return el('section', { className: 'bloc blanc' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('h3', {}, titre), info && el('span', { className: 'info' }, info)), ...contenu); }

/* ---------- mise en page commune : récap, priorités, tableaux façon Notion, calendriers ---------- */
const dateCourte = (d) => d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '';
function niveauPrio(date, force) { // urgent : en retard ou sous 2 jours ; semaine : sous 7 jours
  if (force) return force;
  if (!date) return 'plus_tard';
  const auj = aujourdhui();
  if (date < auj || date <= ajouterJours(2)) return 'urgent';
  return date <= ajouterJours(7) ? 'semaine' : 'plus_tard';
}
const PRIOS = { urgent: ['Urgent', 'p-urgent'], semaine: ['Cette semaine', 'p-semaine'], plus_tard: ['Plus tard', 'p-tard'] };
const badgePrio = (n) => el('span', { className: 'prio ' + (PRIOS[n] || PRIOS.plus_tard)[1] }, (PRIOS[n] || PRIOS.plus_tard)[0]);
function encadrePriorites(items) { // items : [{ texte, ent, quand, action }]
  if (!items.length) return el('div', { className: 'priorites ok' }, el('b', {}, '✓ Rien d’urgent'), el('span', { className: 'info' }, 'Tu peux avancer sur le reste.'));
  return el('div', { className: 'priorites' }, el('b', {}, '🔥 Priorités'),
    el('ol', {}, items.slice(0, 3).map((x) => el('li', {}, el('button', { className: 'lien-prio', onclick: x.action || (() => { const n = document.getElementById('a-faire') || document.querySelector('.tab-notion-boite'); if (n) n.scrollIntoView({ behavior: 'smooth' }); }) }, x.texte), x.ent ? chip(x.ent) : null, x.quand ? el('span', { className: 'info' }, x.quand) : null))));
}
function tableauNotion(colonnes, lignes, vide) { // colonnes : [titre, largeur?] ; lignes : { cellules: [...], detail?: Node, classe? }
  if (!lignes.length) return el('p', { className: 'info' }, vide || 'Rien pour l’instant.');
  const corps = [];
  lignes.forEach((l) => {
    const tr = el('tr', { className: (l.classe || '') + (l.detail ? ' a-detail' : '') }, l.cellules.map((c, i) => el('td', { 'data-col': colonnes[i][0] }, c == null ? '' : c)));
    corps.push(tr);
    if (l.detail) {
      const td = el('td', { colSpan: colonnes.length }, l.detail); const det = el('tr', { className: 'detail', hidden: true }, td);
      tr.addEventListener('click', (e) => { if (e.target.closest('button, input, a, select')) return; det.hidden = !det.hidden; tr.classList.toggle('ouvert', !det.hidden); });
      corps.push(det);
    }
  });
  return el('div', { className: 'tab-notion-boite' }, el('table', { className: 'tab-notion' },
    el('thead', {}, el('tr', {}, colonnes.map(([t, w]) => el('th', { style: w ? 'width:' + w : '' }, t)))), el('tbody', {}, corps)));
}
function semaineCalendrier(items, debut) { // items : [{ d, h?, t, ent, type }]
  const jours = [...Array(7)].map((_, i) => { const x = new Date((debut || aujourdhui()) + 'T12:00:00'); x.setDate(x.getDate() + i); return x.toISOString().slice(0, 10); });
  const auj = aujourdhui();
  return el('div', { className: 'semaine' }, jours.map((d) => { const l = items.filter((x) => x.d === d).sort((a, b) => (a.h || '00') < (b.h || '00') ? -1 : 1);
    const dt = new Date(d + 'T12:00:00');
    return el('div', { className: 'sem-jour' + (d === auj ? ' auj' : '') + (dt.getDay() % 6 === 0 ? ' we' : '') },
      el('div', { className: 'sem-tete' }, el('span', {}, dt.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')), el('b', {}, String(dt.getDate()))),
      ...l.slice(0, 5).map((x) => el('div', { className: 'sem-evt', title: (x.h ? x.h + ' · ' : '') + x.t, style: 'border-left-color:' + (ENT[x.ent] || ENT.perso)[2] }, x.h ? el('i', {}, x.h) : null, x.type ? x.type + ' ' : '', x.t)),
      l.length > 5 ? el('span', { className: 'info' }, '+' + (l.length - 5)) : null); }));
}
// Post dans le calendrier : miniature du visuel + couleur selon l'état (à faire / programmé / publié)
const cacheMini = {};
function evtPost(x) {
  const p = x.post, etatP = p.publie ? 'publie' : p.programme ? 'programme' : 'afaire';
  const vignette = p.nb_visuels ? el('span', { className: 'evt-vignette' }) : null;
  if (p.nb_visuels) { const k = p.id + ':' + p.nb_visuels; (cacheMini[k] = cacheMini[k] || listerVisuels(p)).then((l) => { const v = l.find((y) => y.url && !estVideo(y.nom)); if (v) vignette.replaceChildren(el('img', { src: v.url, alt: '', loading: 'lazy' })); else if (l.length) vignette.textContent = '🎬'; }); }
  return el('button', { className: 'evt-post ' + etatP, title: x.t + (etatP === 'programme' ? ' · programmé sur le réseau' : etatP === 'publie' ? ' · publié' : ' · à programmer'), onclick: x.clic || null, style: '--c:' + (ENT[x.ent] || ENT.perso)[2] },
    vignette, el('span', { className: 'evt-txt' }, el('b', {}, etatP === 'programme' ? '📅 ' : etatP === 'publie' ? '✓ ' : ''), x.t));
}
function calendrierMois(mois, items, onJour, bandes) { // mois : 'AAAA-MM' ; items : [{ d, t, ent, ok?, clic? }] ; bandes : pubs [{ debut, fin, t, clic }]
  const [a, m] = mois.split('-').map(Number), prem = new Date(a, m - 1, 1, 12), nbJ = new Date(a, m, 0).getDate(), dec = (prem.getDay() + 6) % 7, auj = aujourdhui();
  const cases = [...Array(dec)].map(() => el('div', { className: 'mois-case vide' }));
  for (let j = 1; j <= nbJ; j++) { const d = mois + '-' + String(j).padStart(2, '0'); const l = items.filter((x) => x.d === d);
    const lundi = new Date(d + 'T12:00:00').getDay() === 1;
    const rubans = (bandes || []).filter((b) => d >= b.debut && d <= b.fin).map((b) => { const debut = d === b.debut, fin = d === b.fin, label = debut || lundi || j === 1;
      return el('button', { type: 'button', className: 'ruban-pub' + (debut ? ' debut' : '') + (fin ? ' fin' : '') + (d < auj ? ' passe' : ''), title: b.t, onclick: b.clic || null }, label ? '📣 ' + b.t : '\u00a0'); });
    cases.push(el('div', { className: 'mois-case' + (d === auj ? ' auj' : '') + (rubans.length ? ' avec-pub' : ''), onclick: onJour ? (e) => { if (e.target === e.currentTarget || e.target.classList.contains('mois-num')) onJour(d); } : null },
      el('span', { className: 'mois-num' }, String(j)), ...rubans,
      ...l.slice(0, 3).map((x) => x.post ? evtPost(x) : el('button', { className: 'mois-evt' + (x.ok ? ' ok' : ''), title: x.t, style: 'background:' + (ENT[x.ent] || ENT.perso)[1] + ';color:' + (ENT[x.ent] || ENT.perso)[2], onclick: x.clic || null }, (x.ok ? '✓ ' : '') + x.t)),
      l.length > 3 ? el('span', { className: 'info', style: 'font-size:11px' }, '+' + (l.length - 3)) : null)); }
  return el('div', { className: 'mois' }, ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((x) => el('div', { className: 'mois-tete' }, x)), cases);
}

// Calendrier du mois : un point de couleur par événement, clic sur un jour = la liste du jour
function blocCalendrierMois(items, auj) {
  const dec = etat.moisDecal || 0, base = new Date(auj + 'T12:00:00'); base.setDate(1); base.setMonth(base.getMonth() + dec);
  const an = base.getFullYear(), mo = base.getMonth(), nbJ = new Date(an, mo + 1, 0).getDate(), premier = (new Date(an, mo, 1).getDay() + 6) % 7;
  const cle = (j) => an + '-' + String(mo + 1).padStart(2, '0') + '-' + String(j).padStart(2, '0');
  const par = {}; items.forEach((x) => { (par[x.d] = par[x.d] || []).push(x); });
  const sel = etat.jourCal && etat.jourCal.slice(0, 7) === cle(1).slice(0, 7) ? etat.jourCal : null;
  const cases = [...Array(premier)].map(() => el('span', { className: 'cal-vide' }));
  for (let j = 1; j <= nbJ; j++) { const d = cle(j), ev = par[d] || [];
    cases.push(el('button', { className: 'cal-jour' + (d === auj ? ' auj' : '') + (d < auj ? ' passe' : '') + (sel === d ? ' sel' : '') + (ev.length ? ' plein' : ''), onclick: () => { etat.jourCal = d; fenetreJour(d, items); } },
      el('span', { className: 'cal-n' }, String(j)), el('span', { className: 'cal-points' }, ev.slice(0, 3).map((x) => el('i', { style: 'background:' + vif(x.e) }))))); }
  const liste = sel ? (par[sel] || []) : items.filter((x) => x.d >= auj).slice(0, 4);
  return el('section', { className: 'bloc blanc carte-maquette', id: 'calendrier' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:center' },
      el('button', { className: 'btn btn-l mini', 'aria-label': 'Mois précédent', onclick: () => { etat.moisDecal = dec - 1; etat.jourCal = null; rendu(); } }, '‹'),
      el('h3', { className: 'titre-maquette', style: 'margin:0' }, base.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase())),
      el('button', { className: 'btn btn-l mini', 'aria-label': 'Mois suivant', onclick: () => { etat.moisDecal = dec + 1; etat.jourCal = null; rendu(); } }, '›')),
    el('div', { className: 'cal-grille' }, ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => el('span', { className: 'cal-tete' }, x)), cases),
    el('p', { className: 'info', style: 'margin:4px 0 0;font-weight:600' }, sel ? new Date(sel + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Prochains événements'),
    liste.length ? el('div', { className: 'liste-jour' }, liste.map((x) => el('a', { className: 'cal-evt', href: 'https://calendar.google.com/calendar/r/day/' + x.d.replace(/-/g, '/'), target: '_blank', rel: 'noopener' },
      badgeEnt(ENT[x.e] ? x.e : 'perso'), el('span', { className: 'cal-h' }, sel ? (x.h ? x.h.replace(':', ' h ') : 'journée') : dateCourte(x.d)), el('span', { className: 'jour-titre' }, x.t)))) : el('p', { className: 'info', style: 'margin:0' }, 'Rien de prévu.'));
}
// Fenêtre du jour façon Google Agenda (16/12/2026) : clic sur un jour du calendrier = journée heure par heure,
// détail de chaque rendez-vous, + tâches, posts et rappels du jour. ‹ › ou flèches du clavier pour changer de jour.
function fenetreJour(d0, items) {
  let d = d0, ouvert = null;
  const auj = aujourdhui(), H = 52;
  const decale = (x, n) => { const t = new Date(x + 'T12:00:00'); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  const minDe = (h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const hh = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ' h ' + String(m % 60).padStart(2, '0');
  const nomAgenda = (x) => x.cal || (/^Indispo : /.test(x.t) ? 'Indisponibilités' : /^Prod : /.test(x.t) ? 'Production' : null);
  const titreEl = el('h2', { className: 'fj-titre' }), sous = el('div', { className: 'fj-sous' }), corps = el('div', { className: 'fj-corps' });
  const echap = (e) => { if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'Escape') fermer(); else if (e.key === 'ArrowLeft') aller(-1); else if (e.key === 'ArrowRight') aller(1); };
  const fermer = () => { v.remove(); document.removeEventListener('keydown', echap); };
  const aller = (n) => { d = n === 0 ? auj : decale(d, n); ouvert = null; dessiner(); };
  const lienJour = el('a', { className: 'btn btn-l mini', target: '_blank', rel: 'noopener' }, 'Ouvrir dans Google Agenda ↗');
  const v = el('div', { className: 'voile voile-haut fj-voile', onclick: (e) => { if (e.target === v) fermer(); } },
    el('div', { className: 'fj', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Journée' },
      el('div', { className: 'fj-tete' },
        el('div', { className: 'ligne', style: 'gap:6px;flex-wrap:nowrap' },
          el('button', { className: 'btn btn-l mini', onclick: () => aller(0) }, 'Aujourd’hui'),
          el('button', { className: 'fj-fl', 'aria-label': 'Jour précédent', onclick: () => aller(-1) }, '‹'),
          el('button', { className: 'fj-fl', 'aria-label': 'Jour suivant', onclick: () => aller(1) }, '›')),
        el('div', { style: 'flex:1;min-width:0' }, titreEl, sous),
        el('button', { className: 'pn-x', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      corps,
      el('div', { className: 'fj-pied' }, el('span', { className: 'info' }, '← → pour changer de jour · Échap pour fermer'), lienJour)));
  document.addEventListener('keydown', echap); document.body.append(v);

  const detail = (x) => el('div', { className: 'fj-detail', style: '--c:' + vif(ENT[x.e] ? x.e : 'perso') },
    el('div', { className: 'fj-detail-t' }, x.t),
    el('div', { className: 'fj-detail-l' }, '🕒 ', jourFr(x.d) + ' · ' + (x.h ? x.h.replace(':', ' h ') + (x.hf ? ' – ' + x.hf.replace(':', ' h ') : '') : 'toute la journée')),
    el('div', { className: 'fj-detail-l' }, badgeEnt(ENT[x.e] ? x.e : 'perso'), ' ', (NOM_ENT[x.e] || ENT[x.e] && ENT[x.e][0] || 'Perso') + (nomAgenda(x) ? ' · agenda ' + nomAgenda(x) : '')),
    x.lieu ? el('div', { className: 'fj-detail-l' }, '📍 ', x.lieu) : null,
    el('a', { className: 'btn btn-l mini', style: 'align-self:flex-start', href: x.lien || 'https://calendar.google.com/calendar/r/day/' + x.d.replace(/-/g, '/'), target: '_blank', rel: 'noopener' }, 'Voir dans Google Agenda ↗'));

  async function dessiner() {
    const t = jourFr(d); titreEl.textContent = t;
    lienJour.href = 'https://calendar.google.com/calendar/r/day/' + d.replace(/-/g, '/');
    const ev = items.filter((x) => x.d === d), journee = ev.filter((x) => minDe(x.h) === null), heures = ev.filter((x) => minDe(x.h) !== null).sort((a, b) => minDe(a.h) - minDe(b.h));
    // ----- grille horaire -----
    const debs = heures.map((x) => minDe(x.h)), fins = heures.map((x) => minDe(x.hf) || minDe(x.h) + 60);
    const h0 = Math.min(8, ...debs.map((m) => Math.floor(m / 60))), h1 = Math.max(20, ...fins.map((m) => Math.ceil(m / 60)));
    // colonnes : deux rendez-vous qui se chevauchent sont côte à côte
    const col = [], finsCol = [];
    heures.forEach((x, i) => { let c = finsCol.findIndex((f) => f <= debs[i]); if (c < 0) { c = finsCol.length; finsCol.push(0); } finsCol[c] = fins[i]; col[i] = c; });
    const nCol = Math.max(1, finsCol.length);
    const grille = el('div', { className: 'fj-grille', style: 'height:' + (h1 - h0) * H + 'px' },
      [...Array(h1 - h0)].map((_, i) => el('div', { className: 'fj-heure', style: 'top:' + i * H + 'px' }, el('span', {}, String(h0 + i).padStart(2, '0') + ' h'))),
      heures.map((x, i) => { const top = (debs[i] - h0 * 60) / 60 * H, haut = Math.max(26, (fins[i] - debs[i]) / 60 * H - 3), k = ENT[x.e] ? x.e : 'perso';
        return el('button', { className: 'fj-evt' + (ouvert === x ? ' ouvert' : ''), style: 'top:' + top + 'px;height:' + haut + 'px;left:calc(58px + (100% - 62px) * ' + col[i] / nCol + ');width:calc((100% - 62px) / ' + nCol + ' - 4px);--c:' + vif(k) + ';--f:' + (ENT[k] || ENT.perso)[1],
          title: x.t, onclick: () => { ouvert = ouvert === x ? null : x; dessiner(); } },
          el('b', {}, x.t), el('small', {}, x.h.replace(':', ' h ') + (x.hf ? ' – ' + x.hf.replace(':', ' h ') : ''))); }),
      d === auj ? (() => { const n = new Date(), m = n.getHours() * 60 + n.getMinutes(); return m >= h0 * 60 && m <= h1 * 60 ? el('div', { className: 'fj-maintenant', style: 'top:' + (m - h0 * 60) / 60 * H + 'px' }) : null; })() : null);
    sous.textContent = ev.length ? ev.length + ' rendez-vous' : 'Aucun rendez-vous dans l’agenda';
    corps.replaceChildren(...[
      journee.length ? el('div', { className: 'fj-journee' }, el('span', { className: 'fj-lbl' }, 'Journée'), journee.map((x) => el('button', { className: 'fj-jour-evt' + (ouvert === x ? ' ouvert' : ''), style: '--c:' + vif(ENT[x.e] ? x.e : 'perso') + ';--f:' + (ENT[ENT[x.e] ? x.e : 'perso'])[1], onclick: () => { ouvert = ouvert === x ? null : x; dessiner(); } }, x.t))) : null,
      ouvert ? detail(ouvert) : null,
      el('div', { className: 'fj-deux' }, el('div', { className: 'fj-gauche' }, grille), el('div', { className: 'fj-droite' }, el('p', { className: 'info' }, 'Chargement…')))].filter(Boolean));
    if (d < auj || d > decale(auj, 21)) corps.prepend(el('p', { className: 'info', style: 'margin:0' }, 'L’agenda du QG couvre aujourd’hui et les 21 jours suivants : pour ce jour-là, ouvre Google Agenda.'));
    if (ouvert) setTimeout(() => { const o = corps.querySelector('.fj-evt.ouvert'); if (o) o.scrollIntoView({ block: 'nearest' }); }, 0);
    else setTimeout(() => { const g = corps.querySelector('.fj-gauche'), p = heures[0]; if (g && p) g.scrollTop = Math.max(0, (minDe(p.h) - h0 * 60) / 60 * H - 20); }, 0);
    // ----- colonne de droite : tâches, posts, rappels du jour -----
    const dVu = d;
    const [ta, po, ra] = await Promise.all([
      sb.from('taches').select('id, texte, espace, faite, qui').eq('echeance', d).order('faite'),
      sb.from('posts').select('*').eq('jour', d),
      sb.from('rappels').select('id, texte, fait, fiches(nom, espace)').eq('echeance', d)].map((q) => q.then((r) => r.data || [], () => [])));
    if (dVu !== d || !v.isConnected) return;
    const taV = ta.filter((x) => !/^🗑 Supprimée/.test(x.texte || ''));
    const section = (titre, n, liste) => el('section', { className: 'fj-sec' }, el('h4', {}, titre, n ? el('span', { className: 'fj-n' }, String(n)) : null), liste);
    const droite = corps.querySelector('.fj-droite');
    droite.replaceChildren(...[
      section('✏️ Tâches', taV.length, taV.length ? taV.map((x) => { const k = kEnt(x.espace);
        return el('div', { className: 'fj-ligne' + (x.faite ? ' fait' : ''), style: '--c:' + vif(k) },
          el('span', { className: 'fj-ligne-t' }, (x.faite ? '✅ ' : '') + titreCourt(x.texte, 90)),
          x.qui === 'meline' ? el('span', { className: 'qui-av m', title: 'Méline' }, 'M') : null,
          x.faite ? null : el('button', { className: 'btn btn-l mini', title: 'Marquer comme faite', onclick: () => { fermer(); terminerTache({ id: x.id, texte: x.texte, espace: x.espace }); } }, '✓')); }) : el('p', { className: 'info' }, 'Aucune tâche ce jour-là.')),
      section('📣 Posts prévus', po.length, po.length ? po.map((p) => el('button', { className: 'fj-ligne cliquable', style: '--c:' + vif(kEnt(p.espace)), onclick: () => { fermer(); modifierPost(p); } },
        el('span', { className: 'fj-ligne-t' }, (p.publie ? '✓ ' : p.programme ? '📅 ' : '') + [p.client, p.reseau, p.format].filter(Boolean).join(' · ') + ' — ' + (p.sujet || '')))) : el('p', { className: 'info' }, 'Aucun post.')),
      ra.length ? section('🔔 Rappels', ra.length, ra.map((r) => el('div', { className: 'fj-ligne' + (r.fait ? ' fait' : ''), style: '--c:' + vif(kEnt(r.fiches && r.fiches.espace)) },
        el('span', { className: 'fj-ligne-t' }, (r.fait ? '✅ ' : '') + (r.fiches ? r.fiches.nom + ' · ' : '') + titreCourt(r.texte, 90))))) : null].filter(Boolean));
  }
  dessiner();
  return fermer;
}
/* ---------- ma journée : accueil refait le 23/12/2026 (planning 2027 : une seule page pour Camille et l'équipe) ----------
   taches.detail (jsonb) = { cle, com, dos, p, m, h, o, who, moi, et[], fin, rel[], docs[], c[], type, src, nrel, clos, etf[] } */
const ESP_EQUIPE = ['festival', 'oes', 'brasserie', 'bc'];
async function toutLire(faire) { // la base rend 1 000 lignes au plus : on lit page par page
  const out = [];
  for (let i = 0; ; i += 1000) { const { data, error } = await faire().range(i, i + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) return out; }
}
const canonE = (k) => ({ festival: 'oes', oes: 'oes', ours: 'oes', brasserie: 'bc', bc: 'bc', agence: 'ao', clients: 'ao', ao: 'ao', veilleuse: 've', ve: 've' })[k] || (ENT[k] ? k : 'perso');
const espLong = (k) => ({ oes: 'festival', bc: 'brasserie', ao: 'agence', ve: 'veilleuse' })[canonE(k)] || null;
const minDe = (t) => { const m = String(t || '').match(/^(?:(\d+) h(?: (\d+))?|(\d+) min) · /); return m ? (m[3] ? +m[3] : +m[1] * 60 + (+m[2] || 0)) : 0; };
const duree = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '') : m + ' min');
const sansDuree = (t) => String(t || '').split('\n')[0].replace(/^(?:\d+ h(?: \d+)?|\d+ min) · /, '').replace(/^Passation Livie · /, '').trim();
const decaler = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };
const lundiDe = (d) => decaler(d, -((new Date(d + 'T12:00:00').getDay() + 6) % 7));
const ouvreSuivant = (d) => { let x = decaler(d, 1); while ([0, 6].includes(new Date(x + 'T12:00:00').getDay())) x = decaler(x, 1); return x; };
const aujLocal = () => new Date().toLocaleDateString('sv-SE');
const responsable = (t) => (t.detail && t.detail.who) || (t.qui === 'meline' ? 'Méline Theveny' : t.qui === 'johanna' ? 'Johanna' : 'Camille');
const aMoi = (t) => { const w = responsable(t); return vueEquipe() ? t.qui === 'meline' || /Méline/.test(w) : t.detail && t.detail.who ? /Camille/.test(w) && t.qui !== 'meline' : !t.qui; };

function message(texte, action, nomAction) { // petit message en bas, avec « Annuler »
  document.querySelectorAll('.msg-bas').forEach((x) => x.remove());
  const n = el('div', { className: 'msg-bas', role: 'status' }, el('span', {}, texte), action ? el('button', { onclick: () => { n.remove(); action(); } }, nomAction || 'Annuler') : null);
  document.body.append(n); setTimeout(() => n.remove(), 7000);
}
const majDetail = async (t, champs) => { const detail = Object.assign({}, t.detail || {}, champs); const { error } = await sb.from('taches').update({ detail }).eq('id', t.id); if (error) { alerteErreur(error); return false; } t.detail = detail; return true; };
async function cocherTache(t) { // un clic = fait ; « Annuler » pendant 7 secondes
  const { error } = await sb.from('taches').update({ faite: true, faite_le: new Date().toISOString(), faite_par: etat.prenom || null }).eq('id', t.id);
  if (error) return alerteErreur(error);
  await rendu(); message('✓ ' + titreCourt(sansDuree(t.texte), 60), async () => { await sb.from('taches').update({ faite: false, faite_le: null, faite_par: null }).eq('id', t.id); rendu(); });
}
async function reporterTache(t, d) {
  const avant = t.echeance, champs = { echeance: d }; if (t.detail) champs.detail = Object.assign({}, t.detail, { deplace: true, h: '' });
  const { error } = await sb.from('taches').update(champs).eq('id', t.id); if (error) return alerteErreur(error);
  await rendu(); message('Reportée au ' + jourFr(d).toLowerCase(), async () => { await sb.from('taches').update({ echeance: avant, detail: t.detail || null }).eq('id', t.id); rendu(); });
}

// Titre court : on enlève l'origine (« Mails · », « Notes 10/12 · »…) et on garde l'idée. Le texte entier est au clic.
const ORIGINE = /^(?:⚠️\s*PRIORITÉ|📸|Mails|Notes(?: Méline)?(?: \d+\/\d+)?(?: \([^)]*\))?|Passation Livie|Communication|Subventions|Catalogues|Association Ours Event|Info|Règlements)\s*·\s*/;
function titreNet(t, n = 84) {
  let x = sansDuree(t); while (ORIGINE.test(x)) x = x.replace(ORIGINE, '');
  if (x.length > n) { x = x.replace(/\s*\([^)]*\)/g, ''); const p = x.split(/(?<=[^.]{12})\. (?=[A-ZÉÀ])/)[0]; if (p.length < x.length) x = p.replace(/\.$/, ''); }
  if (x.length > n) { const m = x.match(/^(.{22,84}?)(?: : |, | – | — |; )/); if (m) x = m[1]; }
  if (x.length > n) x = x.slice(0, n).replace(/\s+\S*$/, '') + '…';
  return (x.charAt(0).toUpperCase() + x.slice(1)).replace(/« /g, '«\u00a0').replace(/ ([»:?!;])/g, '\u00a0$1');
}
const voirAutres = (n) => (n > 1 ? 'Voir les ' + n + ' autres' : 'Voir la dernière');
const minT = (t) => (t.detail && t.detail.m) || minDe(t.texte);
const debutT = (t) => { const m = String((t.detail && t.detail.h) || '').match(/^(\d+) h(?: (\d+))?/); return m ? +m[1] * 60 + (+m[2] || 0) : 1e4; };
const ordreT = (a, b) => debutT(a) - debutT(b) || ((a.detail && a.detail.p) || 2) - ((b.detail && b.detail.p) || 2) || ((a.detail && a.detail.o) || 900) - ((b.detail && b.detail.o) || 900);
const nomEnt = (k) => ({ oes: 'Festival', bc: 'Brasserie', ao: 'Agence', ve: 'Veilleuse', perso: 'Perso' })[canonE(k)] || 'Perso';
const telNet = (x) => String(x || '').replace(/[^\d+]/g, '');
const vraieT = (t) => !/^(🗑|↪)/u.test(t.texte || ''); // supprimées ou confiées à quelqu'un hors du QG : jamais comptées
const passees = () => { try { const p = JSON.parse(localStorage.getItem('qg_passees') || '{}'); return p.j === aujLocal() ? p.l : []; } catch (e) { return []; } };
const passer = (id) => { try { localStorage.setItem('qg_passees', JSON.stringify({ j: aujLocal(), l: passees().filter((x) => x !== id).concat(id) })); } catch (e) { /* rien */ } };
const recuT = async (t) => { const { error } = await sb.from('taches').update({ attente: null, echeance: aujLocal() }).eq('id', t.id); if (error) return alerteErreur(error); rendu(); };

function etapesT(t, max) {
  const D = t.detail || {}, L = D.et || [], faits = D.etf || [];
  return L.slice(0, max || 99).map((x, i) => { const ok = faits.includes(i), m = String(x).match(/^(.*?) \((\d+ (?:min|h)[^)]*)\)$/);
    const n = el('label', { className: 'etp' + (ok ? ' ok' : '') }, el('input', { type: 'checkbox', checked: ok, onchange: async (e) => { const l = (t.detail.etf || []).filter((y) => y !== i); if (e.target.checked) l.push(i); n.classList.toggle('ok', e.target.checked); await majDetail(t, { etf: l }); } }), el('span', {}, m ? m[1] : x), m ? el('small', {}, m[2]) : null); return n; });
}
// Mails liés à la tâche : taches.liens = { mails: [{ de, m, su, le, b, i, e, x }], docs: [[nom, lien]] }. « mid: » ouvre le message exact dans Thunderbird.
const lienMid = (i) => 'mid:' + encodeURIComponent(String(i).replace(/^<|>$/g, '')).replace(/%40/g, '@');
const surMac = () => !/iPhone|iPad|Android/i.test(navigator.userAgent);
function mailsT(t, sec) {
  const M = (t.liens && t.liens.mails) || []; if (!M.length) return null;
  return sec(M.length > 1 ? 'Les mails' : 'Le mail', M.slice().sort((a, b) => (a.le < b.le ? 1 : -1)).map((m) => el('article', { className: 'ml' + (m.e ? ' env' : '') },
    el('p', { className: 'ml-t' }, el('b', {}, m.su), el('small', {}, (m.e ? 'Envoyé par ' : 'De ') + m.de + ', le ' + new Date(m.le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + ' à ' + m.le.slice(11, 16).replace(':', ' h '), el('br'), 'Boîte ' + m.b)),
    m.x ? el('p', { className: 'ml-x' }, m.x) : null,
    el('div', { className: 'ml-b' }, surMac() ? el('a', { className: 'puce on', href: lienMid(m.i), title: 'Ouvre ce message dans Thunderbird' }, 'Ouvrir le mail') : null,
      m.m && !m.e ? el('a', { className: 'puce', href: 'mailto:' + m.m + '?subject=' + encodeURIComponent('Re: ' + m.su) }, 'Répondre') : null,
      el('button', { className: 'puce', title: 'Pour le retrouver dans Outlook ou sur le téléphone', onclick: async () => { try { await navigator.clipboard.writeText(m.su); message('Objet copié : colle-le dans la recherche de ta boîte mail'); } catch (e) { alerteErreur(e); } } }, 'Copier l’objet')))));
}
// « Faire avec Claude » : ouvre une conversation avec tout ce que la fiche sait déjà. Il reste à appuyer sur Entrée.
function texteClaude(t, notes) {
  const D = t.detail || {}, L = t.liens || {}, bc = canonE(t.espace) === 'bc', com = /festival|oes|brasserie|bc/.test(t.espace || ''), pr = promptDe(t.texte), liste = (x) => x.filter(Boolean).map((y) => '- ' + y).join('\n');
  const docs = D.docs || L.docs || [], faits = D.etf || [], parag = String(t.texte || '').split(/\n\n/).slice(1).filter((p) => !/^(Prompt|§)/.test(p)).join('\n');
  const bloc = (titre, x) => (x ? '\n\n' + titre + '\n' + x : '');
  return ('Fais cette tâche avec moi, maintenant : « ' + sansDuree(t.texte) + ' »'
    + bloc('Pour qui', nomEnt(t.espace) + (D.com ? ', ' + D.com : '') + (t.echeance ? ', prévu le ' + jourFr(t.echeance).toLowerCase() : '') + (minT(t) ? ', environ ' + duree(minT(t)) : ''))
    + bloc('Consigne', pr) + bloc('Précisions', parag) + bloc('Pourquoi', [].concat(D.ctx || []).join('\n'))
    + bloc('Étapes', liste((D.et || []).map((x, i) => (faits.includes(i) ? '(déjà fait) ' : '') + x))) + bloc('C’est fini quand', D.fin)
    + bloc('Du nouveau dans les mails', liste((D.maj || []).map((x) => dateCourte(x.le) + ' : ' + x.quoi)))
    + bloc('Mails liés', liste((L.mails || []).map((x) => '« ' + x.su + ' », ' + (x.e ? 'envoyé par ' : 'de ') + x.de + ' le ' + String(x.le).slice(0, 10) + ', boîte ' + x.b + (x.x ? ' : ' + x.x : ''))))
    + bloc('Contacts', liste((D.c || []).map((x) => x.filter(Boolean).join(', ')))) + bloc('Documents', liste(docs.map(([n, u]) => n + ' : ' + u))) + bloc('Mes notes', (notes || '').trim())
    + bloc('Comment travailler', liste(['Commence tout de suite et avance le plus loin possible avec tes outils (navigateur, Drive, agenda, fichiers de mon Mac s’il est allumé).',
      'N’envoie, ne publie et ne supprime rien sans mon accord : prépare des brouillons prêts à copier.', com ? 'Les boîtes mail, les agendas et le Drive partagés avec l’équipe : lecture seule.' : null,
      com ? 'Pour les visuels : uniquement de vraies photos.' : null, bc ? 'Sport ou jeunes : parle des softs, jamais de la bière (loi Évin).' : null, 'Uniquement des solutions gratuites. N’invente ni chiffre, ni date, ni contact.',
      'S’il te manque une information, pose-moi 3 questions au maximum. Réponds en français, simple et court.', 'Termine par ce qu’il me reste à faire moi-même.']))).slice(0, 9000);
}
function faireAvecClaude(t, notes) {
  const texte = texteClaude(t, notes), q = encodeURIComponent(texte);
  try { navigator.clipboard.writeText(texte).catch(() => {}); } catch (e) { /* la copie n'est qu'un secours */ }
  const web = () => window.open('https://claude.ai/new?q=' + q, '_blank', 'noopener');
  if (surMac()) { location.href = 'claude://claude.ai/new?q=' + q; message('Claude s’ouvre avec la tâche : appuie sur Entrée', web, 'Ouvrir sur le web'); } else web();
}
// Fiche d'une tâche : s'ouvre à droite, la journée reste derrière.
function ouvrirTache(t) {
  const D = t.detail || {}, esp = espLong(t.espace), auj = aujLocal(), k = canonE(t.espace);
  document.querySelectorAll('.fiche-v').forEach((x) => x.remove());
  const fermer = () => { sauverNotes(); v.remove(); document.removeEventListener('keydown', touche); };
  const touche = (e) => { if (e.key === 'Escape') fermer(); };
  const puis = (f) => async () => { fermer(); await f(); };
  const zone = el('textarea', { className: 'fi-notes', rows: 3, placeholder: 'Ce qu’on t’a dit, ce que tu as décidé…' }); let avantN = '';
  sb.from('carnet').select('notes').eq('cle', 'tache:' + t.id).maybeSingle().then(({ data }) => { avantN = (data && data.notes) || ''; if (!zone.value) zone.value = avantN; });
  const sauverNotes = () => { if (zone.value === avantN) return; avantN = zone.value; sb.from('carnet').upsert({ cle: 'tache:' + t.id, titre: sansDuree(t.texte).slice(0, 300), espace: esp, notes: zone.value, maj_le: new Date().toISOString(), par: etat.prenom || 'Camille' }).then(({ error }) => { if (error) alerteErreur(error); else message('Note gardée'); }); };
  zone.addEventListener('blur', sauverNotes);
  const parag = String(t.texte || '').split(/\n\n/).slice(1).filter((p) => !/^(Prompt|§)/.test(p)), complet = sansDuree(t.texte), net = titreNet(t.texte);
  const sec = (titre, ...c) => el('section', { className: 'fi-sec' }, el('h3', {}, titre), ...c);
  const majT = (champs) => puis(async () => { const { error } = await sb.from('taches').update(champs).eq('id', t.id); if (error) return alerteErreur(error); rendu(); });
  const v = el('div', { className: 'fiche-v', onclick: (e) => { if (e.target === v) fermer(); } }, el('aside', { className: 'fiche', 'data-e': k, role: 'dialog', 'aria-modal': 'true', 'aria-label': net },
    el('header', {}, el('div', { className: 'fi-haut' }, el('span', {}, nomEnt(t.espace) + (D.com ? ' · ' + D.com : '')), el('button', { className: 'rond', 'aria-label': 'Fermer', onclick: fermer }, icone('croix', null, 20))),
      el('h2', {}, net),
      el('p', {}, [t.echeance ? (t.echeance < auj && !t.faite ? 'Prévu le ' : '') + (t.echeance === auj ? 'Aujourd’hui' : jourFr(t.echeance)) : 'Sans date', D.h, minT(t) ? duree(minT(t)) : null].filter(Boolean).join(' · ')),
      t.faite ? el('button', { className: 'gros', onclick: majT({ faite: false, faite_le: null }) }, 'Remettre à faire') : el('div', { className: 'fi-act' }, el('button', { className: 'gros', onclick: puis(() => cocherTache(t)) }, 'C’est fait'), proprio() ? el('button', { className: 'gros cl', title: 'Ouvre Claude avec tout le contexte de la tâche', onclick: () => faireAvecClaude(t, zone.value) }, 'Faire avec Claude') : null, el('button', { className: 'leger', onclick: puis(() => reporterTache(t, ouvreSuivant(auj))) }, 'Demain'),
        el('label', { className: 'leger date' }, 'Autre date', el('input', { type: 'date', value: t.echeance || auj, onchange: (e) => { const d = e.target.value; if (d) { fermer(); reporterTache(t, d); } } })))),
    el('div', { className: 'fi-corps' },
      complet !== net ? el('p', { className: 'fi-txt' }, avecLiens(avecOrg(complet, t.espace))) : null, parag.length ? el('div', { className: 'fi-txt' }, parag.map((p) => el('p', {}, avecLiens(p)))) : null,
      D.ctx ? sec('Pourquoi', ...[].concat(D.ctx).map((p) => el('p', { className: 'fi-ctx' }, avecLiens(p)))) : null,
      (D.maj || []).length ? sec('Du nouveau dans les mails', D.maj.map((m) => el('p', { className: 'fi-maj' }, el('b', {}, dateCourte(m.le)), ' ' + m.quoi))) : null,
      (D.et || []).length ? sec('Comment faire', el('div', { className: 'etps' }, etapesT(t)), D.fin ? el('p', { className: 'fi-fin' }, 'C’est fini quand : ' + D.fin.charAt(0).toLowerCase() + D.fin.slice(1) + '.') : null) : null,
      (D.c || []).length ? sec('Qui contacter', D.c.map(([nom, role, tl, mail, note]) => el('div', { className: 'fi-qui' }, el('div', {}, el('b', {}, nom), el('small', {}, [role, tl, mail, note].filter(Boolean).join(' · ') || 'Contact à trouver')),
        el('div', { className: 'fi-b' }, tl ? el('a', { className: 'rond', href: 'tel:' + telNet(tl), title: 'Appeler', 'aria-label': 'Appeler ' + nom }, icone('tel', null, 19)) : null, mail ? el('a', { className: 'rond', href: 'mailto:' + mail, title: 'Écrire', 'aria-label': 'Écrire à ' + nom }, icone('mail', null, 19)) : null)))) : null,
      mailsT(t, sec),
      (D.docs || (t.liens && t.liens.docs) || []).length ? sec('Documents', el('div', { className: 'fi-docs' }, (D.docs || t.liens.docs).map(([n, u]) => el('a', { href: u, target: '_blank', rel: 'noopener' }, icone('folder', null, 18), n)))) : null,
      sec('Mes notes', zone),
      (D.rel || []).length ? sec('Relances si pas de réponse', el('p', { className: 'fi-txt' }, D.rel.map((x, i) => el('span', { className: 'rel' + (i < (D.nrel || 0) || D.clos ? ' ok' : '') }, dateCourte(x))))) : null,
      t.faite ? null : el('div', { className: 'fi-plus' },
        el('span', {}, 'Qui s’en occupe'), [['', 'Camille'], ['meline', 'Méline']].map(([q, l]) => el('button', { className: 'puce' + ((t.qui || '') === q ? ' on' : ''), onclick: majT({ qui: q || null }) }, l)),
        el('button', { className: 'puce', onclick: () => { if (t.attente) return recuT(t).then(fermer); const q = window.prompt('Tu attends qui, ou quoi ?'); if (q) majT({ attente: q.slice(0, 120) })(); } }, t.attente ? 'Reçu, je reprends' : 'En attente de…'),
        el('button', { className: 'puce', onclick: puis(() => terminerTache({ id: t.id, texte: t.texte, espace: esp, documents: t.documents })) }, 'Fait, avec un document'),
        el('button', { className: 'puce', onclick: puis(() => pageCarnetDe({ cle: 'tache:' + t.id, espace: esp, equipe: vueEquipe(), sourceConnue: !!t.detail }, sansDuree(t.texte), 'Tâche', detailTache(t.texte), [])) }, 'Photos et historique'),
        el('button', { className: 'puce danger', onclick: () => { if (window.confirm('Supprimer « ' + net + ' » ?')) majT({ faite: true, texte: ('🗑 Supprimée le ' + new Date().toLocaleDateString('fr-FR') + ' · ' + t.texte).slice(0, 500) })(); } }, 'Supprimer')))));
  document.addEventListener('keydown', touche); document.body.append(v);
}

function ligneT(t, o = {}) { // case · titre · une précision. Le reste au clic.
  const k = canonE(t.espace), D = t.detail || {}, m = minT(t);
  const pr = [o.qui ? responsable(t) : null, o.date && t.echeance ? dateCourte(t.echeance) : null, t.attente ? 'attend ' + t.attente : null, (D.maj || []).length ? 'du nouveau par mail' : null, !o.date && !o.qui && D.h ? D.h.split(' – ')[0].replace(' h 00', ' h') : null, m ? duree(m) : null].filter(Boolean).join(' · ');
  return el('div', { className: 'lt' + (t.faite ? ' faite' : ''), 'data-e': k },
    el('input', { type: 'checkbox', className: 'coche', checked: t.faite, 'aria-label': 'Fait : ' + titreNet(t.texte), onchange: t.cocher || (async (e) => { if (e.target.checked) return cocherTache(t); await sb.from('taches').update({ faite: false, faite_le: null }).eq('id', t.id); rendu(); }) }),
    el('button', { className: 'lt-c', onclick: t.ouvrir || (() => ouvrirTache(t)) }, el('b', {}, avecOrg(titreNet(t.texte), t.espace)), el('small', {}, el('i', {}, nomEnt(t.espace)), pr ? ' · ' + pr : '')), o.actions || null);
}
const pli = (cle, titre, n, contenu, ouvert) => el('details', { className: 'pl', open: (etat.plis || {})[cle] != null ? etat.plis[cle] : !!ouvert, ontoggle: (e) => { (etat.plis = etat.plis || {})[cle] = e.target.open; } }, el('summary', {}, titre, n != null ? el('span', {}, String(n)) : null), contenu);
const choixEnt = () => { const eq = vueEquipe(), f = etat.filtreEnt || 'tout'; return el('select', { className: 'choix', 'aria-label': 'Afficher', onchange: (e) => { etat.filtreEnt = e.target.value; rendu(); } }, [['tout', 'Tout'], ['oes', 'Festival'], ['bc', 'Brasserie'], ...(eq ? [] : [['ao', 'Agence'], ['perso', 'Perso']])].map(([k, l]) => el('option', { value: k, selected: f === k }, l))); };
const baseT = () => { const q = sb.from('taches').select('*'); return vueEquipe() ? q.in('espace', ESP_EQUIPE) : q; };
const dansFiltre = (t) => !etat.filtreEnt || etat.filtreEnt === 'tout' || canonE(t.espace) === etat.filtreEnt;
const aRelancerL = (L) => { const auj = aujLocal(); return L.filter((t) => { const D = t.detail, i = D && (D.nrel || 0); return D && !D.clos && (D.rel || [])[i] && D.rel[i] <= auj && (t.faite || !aMoi(t)) && vraieT(t) && dansFiltre(t); }).sort((a, b) => a.detail.rel[a.detail.nrel || 0].localeCompare(b.detail.rel[b.detail.nrel || 0])); };
const lireRel = () => toutLire(() => baseT().not('detail', 'is', null).gte('echeance', decaler(aujLocal(), -90)).lte('echeance', aujLocal()).order('id')).catch(() => []);
function bandeSemaine(jour, S, choisir) {
  const lundi = lundiDe(jour), auj = aujLocal(), J = [...Array(7)].map((_, i) => decaler(lundi, i)), ch = (d) => S.filter((t) => t.echeance === d && !t.faite && aMoi(t) && dansFiltre(t)).reduce((a, t) => a + minT(t), 0);
  return el('div', { className: 'bs' }, el('button', { className: 'rond', 'aria-label': 'Semaine précédente', onclick: () => choisir(decaler(lundi, -7)) }, '‹'),
    J.filter((d, i) => i < 5 || ch(d) || d === jour || d === auj).map((d) => { const m = ch(d); return el('button', { className: 'bs-j' + (d === jour ? ' on' : '') + (d === auj ? ' auj' : ''), title: m ? duree(m) + ' prévues' : 'Rien de prévu', 'aria-pressed': String(d === jour), onclick: () => choisir(d) },
      new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''), el('b', {}, String(+d.slice(8))), el('span', {}, el('i', { style: 'width:' + Math.min(100, Math.round(m / 420 * 100)) + '%' }))); }),
    el('button', { className: 'rond', 'aria-label': 'Semaine suivante', onclick: () => choisir(decaler(lundi, 7)) }, '›'));
}

/* ---------- aujourd'hui : une tâche en grand, la suite en dessous ---------- */
async function pageAccueil() {
  await chargerOrgs();
  const auj = aujLocal(), eq = vueEquipe(), jour = /^\d{4}/.test(etat.jourVu || '') ? etat.jourVu : auj, lundi = lundiDe(jour), dim = decaler(lundi, 6);
  if (!eq) await chargerReleves();
  const [sem, ret, att, faitesA, rel, rap, val, que] = await Promise.all([
    toutLire(() => baseT().gte('echeance', lundi).lte('echeance', dim).order('id')), toutLire(() => baseT().eq('faite', false).lt('echeance', auj).order('id')), toutLire(() => baseT().eq('faite', false).not('attente', 'is', null).order('id')),
    toutLire(() => baseT().eq('faite', true).gte('faite_le', new Date(jour + 'T00:00:00').toISOString()).lt('faite_le', new Date(decaler(jour, 1) + 'T00:00:00').toISOString()).order('id')), lireRel(),
    eq ? [] : sb.from('rappels').select('id, texte, echeance, fiche_id, fiches(nom, espace)').eq('fait', false).lte('echeance', auj).then((r) => r.data || []),
    eq ? [] : sb.from('demandes').select('id').eq('statut', 'a_valider').then((r) => r.data || []),
    eq ? [] : sb.from('questions').select('id, echeance').in('statut', ['a_poser', 'posee']).then((r) => (r.data || []).filter((q) => !q.echeance || q.echeance <= decaler(auj, 7)))]);
  chargerAnnuaire().catch(() => null);
  const R = etat.releves || {}, S = sem.filter(vraieT), extra = [];
  if (!eq && jour === auj) {
    rap.forEach((r) => extra.push({ id: 'r' + r.id, texte: ((r.fiches && r.fiches.nom) || 'Fiche') + ' : ' + r.texte, espace: r.fiches && r.fiches.espace, echeance: r.echeance, cocher: async () => { await sb.from('rappels').update({ fait: true }).eq('id', r.id); rendu(); },
      ouvrir: async () => { const { data: fi } = await sb.from('fiches_vue').select('*').eq('id', r.fiche_id).maybeSingle(); if (fi) { etat.espace = fi.espace; ouvrirFiche(fi); } } }));
    const L = [...((R.abby && R.abby.devis) || []).filter((d) => d.statut === 'Envoyé' && d.fin && d.fin <= auj).map((d) => ['Relancer ' + d.num + ' · ' + d.client, 'ao', d.fin]), ...((R.taches_auto && R.taches_auto.items) || []).filter((t) => t.d && t.d <= auj).map((t) => [t.t, t.e, t.d])];
    if (L.length) { const { data: deja } = await sb.from('taches').select('texte').eq('faite', true).in('texte', L.map((x) => x[0]).slice(0, 60)); const vus = new Set((deja || []).map((x) => (x.texte || '').trim()));
      L.filter((x) => !vus.has((x[0] || '').trim())).forEach(([texte, espace, d], i) => { const coche = async () => { const { error } = await sb.from('taches').insert({ texte, echeance: d || null, espace: espace || null, faite: true, faite_le: new Date().toISOString() }); if (error) alerteErreur(error); rendu(); }; extra.push({ id: 'a' + i, texte, espace, echeance: d, cocher: coche, ouvrir: () => message(texte) }); }); }
  }
  const pas = passees(), rang = (t) => pas.indexOf(t.id), duJ = S.filter((t) => t.echeance === jour && !t.faite && !t.attente && dansFiltre(t));
  const moi = duJ.filter(aMoi).concat(extra.filter(dansFiltre)).sort((a, b) => rang(a) - rang(b) || ordreT(a, b)), autres = duJ.filter((t) => !aMoi(t));
  const retMoi = ret.filter((t) => vraieT(t) && !t.attente && dansFiltre(t) && aMoi(t) && !(t.detail && t.detail.type === 'routine')).sort((a, b) => (a.echeance < b.echeance ? 1 : -1)), attV = att.filter((t) => vraieT(t) && dansFiltre(t)), faites = faitesA.filter((t) => vraieT(t) && dansFiltre(t));
  const relL = aRelancerL(rel), choisi = etat.focus && moi.find((t) => t.id === etat.focus), un = jour === auj ? choisi || moi[0] : null, suite = moi.filter((t) => t !== un), reste = moi.reduce((a, t) => a + minT(t), 0);
  const allerJ = (d) => { etat.jourVu = d === auj ? null : d; etat.focus = null; rendu(); };
  const D = (un && un.detail) || {}, qui = D.type === 'routine' ? null : (D.c || []).find((c) => (c[2] || c[3]) && !(aMoi(un) && c[0].startsWith(eq ? 'Méline' : 'Camille'))), nbv = etat.toutVoir ? 99 : 6;
  const maintenant = un ? el('section', { className: 'une', 'data-e': canonE(un.espace) },
    el('p', {}, [nomEnt(un.espace), minT(un) ? duree(minT(un)) : null, D.h ? D.h.split(' – ')[0].replace(' h 00', ' h') : null].filter(Boolean).join(' · ')),
    el('h2', {}, el('button', { onclick: un.ouvrir || (() => ouvrirTache(un)) }, titreNet(un.texte, 110))),
    (D.et || []).length ? el('div', { className: 'etps' }, etapesT(un, 5), D.et.length > 5 ? el('button', { className: 'plus5', onclick: () => ouvrirTache(un) }, 'et ' + (D.et.length - 5) + ' autres étapes') : null) : null,
    el('div', { className: 'une-a' }, el('button', { className: 'gros', onclick: () => (un.cocher ? un.cocher() : cocherTache(un)) }, 'C’est fait'),
      qui ? el('a', { className: 'leger', href: qui[2] ? 'tel:' + telNet(qui[2]) : 'mailto:' + qui[3] }, icone(qui[2] ? 'tel' : 'mail', null, 18), (qui[2] ? 'Appeler ' : 'Écrire à ') + qui[0].split(',')[0].split(' ')[0]) : null,
      un.ouvrir || !proprio() ? null : el('button', { className: 'gros cl', title: 'Ouvre Claude avec tout le contexte de la tâche', onclick: () => faireAvecClaude(un) }, 'Faire avec Claude'), suite.length ? el('button', { className: 'leger', onclick: () => { passer(un.id); etat.focus = null; rendu(); } }, 'Plus tard') : null, un.ouvrir ? null : el('button', { className: 'leger', onclick: () => ouvrirTache(un) }, 'Tout voir'))) : null;
  const ag = eq ? [] : ((R.agenda && R.agenda.items) || []).filter((x) => x.d === jour).sort((a, b) => ((a.h || '99') < (b.h || '99') ? -1 : 1)), rdv = ag.filter((x) => !/^(Indispo|Prod) : /.test(x.t)), abs = ag.filter((x) => /^Indispo : /.test(x.t)), prod = ag.filter((x) => /^Prod : /.test(x.t));
  const nomAbs = (x) => { const n = x.t.replace(/^Indispo : /, '').replace(/\s*(est )?(indisponibles?|indispo|absente?)\b.*$/i, '').trim().toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()); return (n || x.t.replace(/^Indispo : /, '')) + (x.h ? ' à partir de ' + x.h.replace(':', ' h ').replace(' h 00', ' h') : ''); };
  const traiter = [[relL.length, relL.length > 1 ? 'relances à faire' : 'relance à faire', () => { etat.vuePl = 'relances'; aller('planning'); }], [val.length, val.length > 1 ? 'réponses à valider' : 'réponse à valider', () => aller('valider')], [que.length, que.length > 1 ? 'questions à poser' : 'question à poser', () => aller('questions')]].filter((x) => x[0]);
  return [el('main', { className: 'jour' },
    el('header', { className: 'jt' }, el('div', {}, el('h1', {}, jourFr(jour)), el('p', {}, jour !== auj ? el('button', { className: 'lien', onclick: () => allerJ(auj) }, 'Revenir à aujourd’hui') : moi.length ? moi.length + ' chose' + (moi.length > 1 ? 's' : '') + ' à faire' + (reste ? ', environ ' + duree(reste) : '') : faites.length ? 'Tout est fait. Bravo.' : 'Rien de prévu.')), bandeSemaine(jour, S, allerJ)),
    el('div', { className: 'jg' }, el('div', { className: 'jg-a' }, maintenant,
        el('section', { className: 'bloc-l' }, el('div', { className: 'bl-t' }, el('h2', {}, un ? 'Ensuite' : 'À faire'), choixEnt()),
          suite.length ? el('div', { className: 'pan' }, suite.slice(0, nbv).map((t) => ligneT(t, { actions: jour === auj ? el('button', { className: 'go', title: 'Faire maintenant', 'aria-label': 'Faire maintenant : ' + titreNet(t.texte), onclick: () => { etat.focus = t.id; rendu(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, icone('play', null, 17)) : null })), suite.length > nbv ? el('button', { className: 'suite', onclick: () => { etat.toutVoir = true; rendu(); } }, voirAutres(suite.length - nbv)) : null) : el('p', { className: 'rien' }, un ? 'Rien d’autre ensuite.' : faites.length ? 'Tout est fait pour ce jour.' : 'Rien de prévu ce jour-là.')),
        jour === auj && retMoi.length ? pli('retard', 'En retard', retMoi.length, el('div', { className: 'pan' }, retMoi.slice(0, etat.toutRetard ? 200 : 8).map((t) => ligneT(t, { date: true, actions: el('button', { className: 'mini-a', onclick: () => reporterTache(t, auj) }, 'Aujourd’hui') })), retMoi.length > 8 && !etat.toutRetard ? el('button', { className: 'suite', onclick: () => { etat.toutRetard = true; rendu(); } }, voirAutres(retMoi.length - 8)) : null,
          el('button', { className: 'suite', onclick: async () => { if (!window.confirm('Remettre ces ' + retMoi.length + ' tâches à ' + jourFr(ouvreSuivant(auj)).toLowerCase() + ' ?')) return; for (const t of retMoi) await sb.from('taches').update({ echeance: ouvreSuivant(auj) }).eq('id', t.id); rendu(); } }, 'Tout remettre à ' + jourFr(ouvreSuivant(auj)).split(' ')[0].toLowerCase()))) : null,
        attV.length ? pli('attente', 'En attente de quelqu’un', attV.length, el('div', { className: 'pan' }, attV.map((t) => ligneT(t, { actions: el('button', { className: 'mini-a', onclick: () => recuT(t) }, 'Reçu') })))) : null,
        faites.length ? pli('faites', 'Déjà fait', faites.length, el('div', { className: 'pan' }, faites.map((t) => ligneT(t)))) : null),
      el('aside', { className: 'jg-b' },
        traiter.length ? el('section', {}, el('h2', {}, 'À traiter'), traiter.map(([n, l, f]) => el('button', { className: 'tr', onclick: f }, el('b', {}, String(n)), l))) : null,
        eq ? null : el('section', {}, el('h2', {}, 'Rendez-vous'), rdv.length ? rdv.map((x) => el('a', { className: 'rv', 'data-e': canonE(x.e), href: x.lien || 'https://calendar.google.com/calendar/r/day/' + jour.replace(/-/g, '/'), target: '_blank', rel: 'noopener' }, el('b', {}, x.h ? x.h.replace(':', ' h ').replace(' h 00', ' h') : 'Journée'), el('span', {}, x.t))) : el('p', { className: 'rien' }, 'Aucun.'), abs.length ? el('p', { className: 'abs' }, el('b', {}, 'Absents : '), abs.map(nomAbs).join(', ')) : null, prod.length ? el('p', { className: 'abs' }, el('b', {}, 'Production : '), prod.map((x) => x.t.replace(/^Prod : /, '')).join(', ')) : null),
        autres.length ? el('section', {}, el('h2', {}, 'Les autres aujourd’hui'), autres.slice(0, 5).map((t) => el('button', { className: 'rv', 'data-e': canonE(t.espace), onclick: () => ouvrirTache(t) }, el('b', {}, responsable(t).split(' ')[0]), el('span', {}, titreNet(t.texte, 60)))), autres.length > 5 ? el('button', { className: 'lien', onclick: () => { etat.vuePl = 'equipe'; aller('planning'); } }, voirAutres(autres.length - 5)) : null) : null)))];
}

/* ---------- planning : semaine, année, équipe, relances ---------- */
async function pagePlanning() {
  await chargerOrgs();
  const vue = etat.vuePl || 'semaine', auj = aujLocal(), jour = etat.semVue || auj, lundi = lundiDe(jour), vues = [['semaine', 'Semaine'], ['equipe', 'Équipe'], ['relances', 'Relances']];
  const tete = (droite) => el('header', { className: 'jt' }, el('div', {}, el('h1', {}, 'Planning')), el('div', { className: 'seg', role: 'tablist' }, vues.map(([k, l]) => el('button', { role: 'tab', 'aria-selected': String(vue === k), className: vue === k ? 'on' : '', onclick: () => { etat.vuePl = k; rendu(); } }, l))), droite || null);
  if (vue === 'relances') { const L = aRelancerL(await lireRel());
    return [el('main', { className: 'jour' }, tete(choixEnt()), L.length ? el('div', { className: 'pan' }, L.map((t) => { const D = t.detail, i = D.nrel || 0, c = (D.c || []).find((x) => x[2] || x[3]);
      return ligneT(t, { qui: true, actions: el('span', { className: 'acts' }, c && c[2] ? el('a', { className: 'rond', href: 'tel:' + telNet(c[2]), 'aria-label': 'Appeler ' + c[0], title: c[0] }, icone('tel', null, 18)) : null, c && c[3] ? el('a', { className: 'rond', href: 'mailto:' + c[3], 'aria-label': 'Écrire à ' + c[0], title: c[0] }, icone('mail', null, 18)) : null,
        el('button', { className: 'mini-a', title: 'Relance ' + (i + 1) + ' sur ' + D.rel.length, onclick: async () => { if (await majDetail(t, { nrel: i + 1 })) rendu(); } }, 'Relancé (' + (i + 1) + '/' + D.rel.length + ')'), el('button', { className: 'mini-a ok', onclick: async () => { if (await majDetail(t, { clos: true })) rendu(); } }, 'Réponse reçue')) }); })) : el('p', { className: 'rien' }, 'Aucune relance à faire aujourd’hui.'))]; }
  const S = (await toutLire(() => baseT().gte('echeance', lundi).lte('echeance', decaler(lundi, 6)).order('id'))).filter((t) => vraieT(t) && dansFiltre(t)), nav = (n) => () => { etat.semVue = decaler(lundi, n); rendu(); };
  const barre = el('div', { className: 'navs' }, el('button', { className: 'rond', 'aria-label': 'Semaine précédente', onclick: nav(-7) }, '‹'), el('b', {}, 'Du ' + dateCourte(lundi) + ' au ' + dateCourte(decaler(lundi, 4))), el('button', { className: 'rond', 'aria-label': 'Semaine suivante', onclick: nav(7) }, '›'), lundi !== lundiDe(auj) ? el('button', { className: 'lien', onclick: () => { etat.semVue = null; rendu(); } }, 'Cette semaine') : null, choixEnt());
  if (vue === 'equipe') { const par = {}; S.filter((t) => !t.faite).forEach((t) => { const p = responsable(t); (par[p] = par[p] || []).push(t); });
    return [el('main', { className: 'jour' }, tete(), barre, Object.keys(par).length ? el('div', { className: 'equipe' }, Object.entries(par).sort((a, b) => b[1].length - a[1].length).map(([p, L]) => el('section', {}, el('h2', {}, p, el('span', {}, String(L.length))), el('div', { className: 'pan' }, L.sort((a, b) => (a.echeance < b.echeance ? -1 : 1)).map((t) => ligneT(t, { date: true })))))) : el('p', { className: 'rien' }, 'Rien de prévu cette semaine.'))]; }
  const M = S.filter(aMoi), J = [...Array(7)].map((_, i) => decaler(lundi, i)).filter((d, i) => i < 5 || M.some((t) => t.echeance === d)), so = (k) => M.filter((t) => canonE(t.espace) === k).reduce((a, t) => a + minT(t), 0), f = so('oes'), b = so('bc');
  const nF = M.filter((t) => t.faite).length;
  if (nF) barre.insertBefore(el('button', { className: 'puce vf', 'aria-pressed': String(!!etat.voirFaites), onclick: () => { etat.voirFaites = !etat.voirFaites; rendu(); } }, etat.voirFaites ? 'Masquer les tâches faites' : 'Afficher les tâches faites (' + nF + ')'), barre.lastChild);
  return [el('main', { className: 'jour' }, tete(), barre,
    f + b ? el('div', { className: 'part' }, el('div', {}, el('i', { 'data-e': 'oes', style: 'flex:' + (f || .01) }), el('i', { 'data-e': 'bc', style: 'flex:' + (b || .01) })), el('span', {}, 'Festival ' + duree(f) + ' (' + Math.round(f / (f + b) * 100) + ' %)'), el('span', {}, 'Brasserie ' + duree(b) + ' (' + Math.round(b / (f + b) * 100) + ' %)'), eqSans(el('small', {}, 'Contrat : 70 % et 30 %'))) : null,
    el('div', { className: 'sem7' }, J.map((d) => { const L = M.filter((t) => t.echeance === d && (etat.voirFaites || !t.faite)).sort((a, b) => (a.faite ? 1 : 0) - (b.faite ? 1 : 0) || ordreT(a, b)), m = L.filter((t) => !t.faite).reduce((a, t) => a + minT(t), 0);
      return el('section', { className: d === auj ? 'auj' : '', ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('vise'); }, ondragleave: (e) => e.currentTarget.classList.remove('vise'), ondrop: (e) => { e.preventDefault(); const t = M.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (t && t.echeance !== d) reporterTache(t, d); else e.currentTarget.classList.remove('vise'); } },
        el('button', { className: 'sem7-t', onclick: () => { etat.jourVu = d === auj ? null : d; aller('accueil'); } }, el('b', {}, jourFr(d).replace(/ \S+$/, '')), el('span', {}, m ? duree(m) : '')),
        L.map((t) => el('button', { className: 'ev' + (t.faite ? ' faite' : ''), 'data-e': canonE(t.espace), draggable: true, ondragstart: (e) => e.dataTransfer.setData('text/plain', t.id), onclick: () => ouvrirTache(t) }, titreNet(t.texte, 64), minT(t) ? el('small', {}, duree(minT(t))) : null))); })),
    el('p', { className: 'aide' }, 'Glisse une tâche sur un autre jour pour la déplacer.'))];
}
const eqSans = (n) => (vueEquipe() ? null : n);
/* ---------- rétroplanning vivant : ce qui reste, commission par commission, et tout ce qui a été fait ---------- */
const hN = (m) => { const h = Math.round(m / 60); return h.toLocaleString('fr-FR') + ' h'; };
const EMO_COM = { 'Coordination': '🧭', 'Partenaires': '🤝', 'Programmation': '🎤', 'Communication': '📣', 'Bénévoles et vie associative': '🙌', 'Bénévoles': '🙌', 'Logistique': '🚚', 'Sécurité': '🦺', 'Accès PMR': '♿', 'Mobilité': '🚲', 'Déchets et environnement': '♻️', 'Catering': '🍽️', 'Bars et VIP': '🍻', 'Budget et banque': '💶', 'Subventions et administratif': '🗂️', 'Événements': '🎉', 'Supports et matériel': '🧰', 'Identité': '🎨', 'Contenus et réseaux': '📱', 'Boutique, site et prospection': '🛍️', 'Suivi et analyse': '📊' };
const emoCom = (c) => EMO_COM[c] || (/admin|subv/i.test(c) ? '🗂️' : /resta|catering/i.test(c) ? '🍽️' : /compte|banque/i.test(c) ? '💶' : /partenaire/i.test(c) ? '🤝' : /comm|contenu/i.test(c) ? '📣' : '📌');
const jourDe = (t) => (t.faite_le ? new Date(t.faite_le).toLocaleDateString('sv-SE') : t.echeance);
function bulleG() { // petite étiquette au survol des graphiques
  let b = document.querySelector('.bul'); if (!b) { b = el('div', { className: 'bul', hidden: true }); document.body.append(b); }
  return (n, txt) => { n.addEventListener('pointerenter', (e) => { b.textContent = txt; b.hidden = false; b.style.left = Math.min(window.innerWidth - 230, Math.max(8, e.clientX - 100)) + 'px'; b.style.top = (e.clientY - 54) + 'px'; }); n.addEventListener('pointerleave', () => { b.hidden = true; }); return n; };
}
function anneauR(p, taille = 168) {
  const r = 42, C = 2 * Math.PI * r;
  return svgEl('svg', { viewBox: '0 0 100 100', width: taille, height: taille, role: 'img', 'aria-label': Math.round(p * 100) + ' % fait' }, svgEl('circle', { cx: 50, cy: 50, r, fill: 'none', class: 'an-f', 'stroke-width': 11 }), p > 0 ? svgEl('circle', { cx: 50, cy: 50, r, fill: 'none', class: 'an-p', 'stroke-width': 11, 'stroke-linecap': 'round', 'stroke-dasharray': (C * p).toFixed(1) + ' ' + C.toFixed(1), transform: 'rotate(-90 50 50)' }) : null,
    svgEl('text', { x: 50, y: 55, 'text-anchor': 'middle', class: 'an-t' }, (p > 0 && p < .01 ? '< 1' : Math.round(p * 100)) + ' %'));
}
async function pageRetro() {
  await chargerOrgs();
  const auj = aujLocal(), ent = etat.retroEnt || 'tout', bul = bulleG(), dans = { tout: ESP_EQUIPE, oes: ['festival', 'oes'], bc: ['brasserie', 'bc'] }[ent], vue = etat.retroVue || 'avance';
  const tout = (await toutLire(() => sb.from('taches').select('*').in('espace', dans).order('id'))).filter(vraieT);
  const hist = tout.filter((t) => t.detail && t.detail.type === 'historique'), T = tout.filter((t) => t.echeance && t.echeance >= '2026-12-23' && t.echeance <= '2027-12-31' && !hist.includes(t));
  const A = T.filter((t) => !(t.detail && t.detail.type === 'routine')), Rt = T.filter((t) => t.detail && t.detail.type === 'routine'), F = A.filter((t) => t.faite), O = A.filter((t) => !t.faite), som = (L) => L.reduce((a, t) => a + minT(t), 0), ret = O.filter((t) => t.echeance < auj);
  const segE = el('div', { className: 'seg' }, [['tout', 'Les deux'], ['oes', 'Festival'], ['bc', 'Brasserie']].map(([k, l]) => el('button', { className: ent === k ? 'on' : '', onclick: () => { etat.retroEnt = k; rendu(); } }, l)));
  const segV = el('div', { className: 'ong', role: 'tablist' }, [['avance', 'Avancement'], ['commissions', 'Par commission'], ['historique', 'Ce qui a été fait']].map(([k, l]) => el('button', { role: 'tab', 'aria-selected': String(vue === k), className: vue === k ? 'on' : '', onclick: () => { etat.retroVue = k; rendu(); } }, l)));
  const tete = el('header', { className: 'jt' }, el('div', {}, el('h1', {}, 'Rétroplanning'), el('p', {}, 'Mis à jour à chaque tâche cochée.')), segE), corps = [];
  if (!tout.some((t) => t.detail && t.detail.src)) corps.push(el('div', { className: 'invite' }, el('p', {}, 'Charge le planning 2027 pour voir les graphiques complets.'), proprio() ? el('button', { className: 'gros', onclick: () => aller('importer') }, 'Charger le planning') : null));
  const coms = {}; A.forEach((t) => { const c = (t.detail && t.detail.com) || 'Autres tâches', k = canonE(t.espace) + '|' + c; (coms[k] = coms[k] || { c, e: canonE(t.espace), L: [] }).L.push(t); });
  const LC = Object.values(coms).map((x) => Object.assign(x, { f: x.L.filter((t) => t.faite), o: x.L.filter((t) => !t.faite).sort((a, b) => (a.echeance < b.echeance ? -1 : 1)) }));
  LC.forEach((x) => { x.nom = x.c + (ent === 'tout' && LC.some((y) => y !== x && y.c === x.c) ? ' ' + (x.e === 'bc' ? 'brasserie' : x.e === 'oes' ? 'festival' : '') : ''); });
  const moisL = [...Array(12)].map((_, i) => '2027-' + String(i + 1).padStart(2, '0')), mC = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''), nomJ = { oes: 'Festival', bc: 'Brasserie' };

  if (vue === 'avance') {
    corps.push(el('section', { className: 'av', 'data-e': ent === 'tout' ? null : ent }, anneauR(A.length ? F.length / A.length : 0), el('div', { className: 'av-n' }, el('p', {}, el('b', {}, O.length.toLocaleString('fr-FR')), ' actions restent à faire'), el('p', {}, el('b', {}, hN(som(O))), ' de travail, toutes personnes'), el('p', {}, el('b', {}, hN(som(O.filter(aMoi)))), vueEquipe() ? ' pour toi' : ' pour toi, hors tâches répétées')),
      el('div', { className: 'av-p' }, el('button', { onclick: () => { etat.retroVue = 'historique'; rendu(); } }, el('b', {}, String(F.length + hist.length)), 'faites depuis le 10 décembre'), el('button', { className: ret.length ? 'rg' : '', onclick: () => aller('accueil') }, el('b', {}, String(ret.length)), 'en retard'), el('button', { onclick: () => { etat.vuePl = 'equipe'; aller('planning'); } }, el('b', {}, String(O.filter((t) => t.echeance >= auj && t.echeance <= decaler(lundiDe(auj), 6)).length)), 'd’ici dimanche'))));
    // charge par semaine : foncé = fait, couleur = à faire, clair = tâches répétées
    const sem = {}; T.filter(aMoi).forEach((t) => { const l = lundiDe(t.echeance), x = sem[l] = sem[l] || { f: 0, o: 0, r: 0 }, rout = t.detail && t.detail.type === 'routine'; x[t.faite ? 'f' : rout ? 'r' : 'o'] += minT(t); });
    const S = Object.keys(sem).sort(), mx = Math.max(35 * 60, ...S.map((k) => sem[k].f + sem[k].o + sem[k].r)), W = 1040, H = 270, bw = (W - 44) / Math.max(1, S.length), Y = (v) => H - 28 - v / mx * (H - 52), cible = { tout: 35, oes: 24.5, bc: 10.5 }[ent];
    if (S.length > 1) corps.push(el('section', { className: 'gr', 'data-e': ent === 'tout' ? null : ent }, el('h2', {}, vueEquipe() ? 'Charge semaine par semaine' : 'Ma charge, semaine par semaine'), el('p', { className: 'leg' }, el('i', { className: 'c-f' }), 'fait', el('i', { className: 'c-o' }), 'à faire', el('i', { className: 'c-r' }), 'tâches répétées', el('i', { className: 'c-l' }), nb1(cible) + ' h au contrat'),
      el('div', { className: 'defile' }, svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'charge', role: 'img', 'aria-label': 'Heures par semaine' }, [10, 20, 30, 40, 50].filter((v) => v * 60 < mx).map((v) => [svgEl('line', { x1: 34, x2: W, y1: Y(v * 60), y2: Y(v * 60), class: 'gl' }), svgEl('text', { x: 26, y: Y(v * 60) + 4, 'text-anchor': 'end', class: 'gt' }, String(v))]).flat(),
        S.map((k, i) => { const x = sem[k], X = 38 + i * bw, g = []; let y = 0; [['r', 'c-r'], ['f', 'c-f'], ['o', 'c-o']].forEach(([c, cl]) => { if (!x[c]) return; g.push(svgEl('rect', { x: X, y: Y(y + x[c]), width: bw - 3, height: Math.max(1, Y(y) - Y(y + x[c]) - 1), rx: 3, class: cl })); y += x[c]; });
          g.push(svgEl('rect', { x: X, y: 0, width: bw, height: H, fill: 'transparent' })); if (k === lundiDe(auj)) g.push(svgEl('text', { x: X + bw / 2, y: Math.max(12, Y(y) - 7), 'text-anchor': 'middle', class: 'gt gras' }, 'ici'));
          return bul(svgEl('g', { class: 'cl', onclick: () => { etat.semVue = k; etat.vuePl = 'semaine'; aller('planning'); } }, g), 'Semaine du ' + dateCourte(k) + ' : ' + duree(y) + (x.f ? ', ' + duree(x.f) + ' faites' : '')); }),
        svgEl('line', { x1: 34, x2: W, y1: Y(cible * 60), y2: Y(cible * 60), class: 'c-l' }), moisL.map((m) => { const i = S.findIndex((k) => k >= m + '-01'); return i < 0 ? null : svgEl('text', { x: 38 + i * bw, y: H - 6, class: 'gt gras' }, mC(m)); })))));
    // carte de chaleur : heures restantes par commission et par mois
    const CH = LC.filter((x) => x.o.length).sort((a, b) => som(b.o) - som(a.o)), val = (x, m) => som(x.o.filter((t) => t.echeance.slice(0, 7) === m)), mxC = Math.max(1, ...CH.flatMap((x) => moisL.map((m) => val(x, m))));
    if (CH.length) corps.push(el('section', { className: 'gr' }, el('h2', {}, 'Ce qui reste, commission par mois'), el('p', { className: 'leg' }, 'En heures. Plus la case est foncée, plus le mois est chargé. Une case vide est finie ou n’a rien de prévu.'), el('div', { className: 'defile' }, el('table', { className: 'chal' }, el('thead', {}, el('tr', {}, el('th', {}), moisL.map((m) => el('th', { className: m === auj.slice(0, 7) ? 'ici' : '' }, mC(m))), el('th', {}, 'Reste'))),
      el('tbody', {}, CH.map((x) => el('tr', { 'data-e': x.e }, el('th', {}, el('button', { onclick: () => { etat.retroVue = 'commissions'; etat.comOuv = x.e + '|' + x.c; rendu(); } }, emoCom(x.c) + ' ' + x.nom)), moisL.map((m) => { const v = val(x, m), p = Math.sqrt(v / mxC); return el('td', {}, v ? el('span', { style: '--p:' + Math.round(12 + p * 88) + '%', className: p > .62 ? 'fort' : '' }, v < 45 ? '<1' : String(Math.round(v / 60))) : null); }), el('td', { className: 'tot' }, hN(som(x.o))))))))));
    // par personne
    const P = {}; A.forEach((t) => responsable(t).split(/ \+ |, /).forEach((p) => { p = p.trim().replace(/ Aubert$/, ''); p = p.charAt(0).toUpperCase() + p.slice(1); (P[p] = P[p] || { f: 0, o: 0 })[t.faite ? 'f' : 'o']++; })); const LP = Object.entries(P).sort((a, b) => b[1].o + b[1].f - a[1].o - a[1].f).slice(0, etat.tousP ? 60 : 9), mP = Math.max(1, ...LP.map(([, x]) => x.f + x.o));
    if (LP.length) corps.push(el('section', { className: 'gr' }, el('h2', {}, 'Qui a encore quoi à faire'), el('div', { className: 'pers' }, LP.map(([p, x]) => el('div', {}, el('b', {}, p), el('span', { className: 'pb' }, el('i', { className: 'c-f', style: 'width:' + x.f / mP * 100 + '%' }), el('i', { className: 'c-o', style: 'width:' + x.o / mP * 100 + '%' })), el('small', {}, x.o + ' à faire' + (x.f ? ', ' + x.f + ' faites' : ''))))), Object.keys(P).length > 9 && !etat.tousP ? el('button', { className: 'lien', onclick: () => { etat.tousP = true; rendu(); } }, 'Voir tout le monde') : null));
    if (Rt.length) corps.push(el('p', { className: 'aide' }, 'Les tâches répétées (mails, réseaux, points) sont comptées à part : ' + Rt.filter((t) => t.faite).length + ' faites sur ' + Rt.length + '.'));
  }

  if (vue === 'commissions') {
    const d0 = new Date('2027-01-01T12:00:00'), X = (d) => Math.min(100, Math.max(0, (new Date(d + 'T12:00:00') - d0) / 86400000 / 3.65));
    const frise = (L) => { const D = {}; L.forEach((t) => { const k = (t.detail && t.detail.dos) || 'Autres'; (D[k] = D[k] || []).push(t); });
      return el('div', { className: 'defile' }, el('div', { className: 'fr' }, el('div', { className: 'fr-m' }, el('span', {}), el('div', {}, moisL.map((m) => el('small', { style: 'left:' + X(m + '-01') + '%' }, mC(m))))), Object.entries(D).sort((a, b) => (a[1][0].echeance < b[1][0].echeance ? -1 : 1)).map(([k, l]) => { const ds = l.map((t) => t.echeance).sort(), f = l.filter((t) => t.faite).length;
        return el('div', { className: 'fr-l' }, el('span', { title: k }, el('b', {}, k), el('small', {}, f + '/' + l.length)), el('div', {}, el('i', { style: 'left:' + X(ds[0]) + '%;width:' + Math.max(.6, X(ds[ds.length - 1]) - X(ds[0])) + '%' }), auj >= '2027-01-01' ? el('em', { style: 'left:' + X(auj) + '%' }) : null, l.map((t) => bul(el('button', { className: (t.faite ? 'f' : t.echeance < auj ? 'r' : ''), style: 'left:' + X(t.echeance) + '%;--t:' + Math.round(10 + Math.min(9, minT(t) / 26)) + 'px', 'aria-label': titreNet(t.texte), onclick: () => ouvrirTache(t) }), dateCourte(t.echeance) + ' · ' + titreNet(t.texte, 60) + (t.faite ? ' · fait' : ''))))); }))); };
    corps.push(el('p', { className: 'aide', style: 'margin-top:0' }, 'Touche une commission pour voir sa frise et ses tâches. Rond plein : fait. Rond vide : à faire. Rouge : en retard.'),
      el('div', { className: 'coms' }, LC.sort((a, b) => a.e.localeCompare(b.e) * -1 || b.L.length - a.L.length).map((x) => { const p = x.L.length ? x.f.length / x.L.length : 0, r = x.o.filter((t) => t.echeance < auj).length, cle = x.e + '|' + x.c, ouv = etat.comOuv === cle, pil = {}; x.L.forEach((t) => { const q = responsable(t).split(' + ')[0]; pil[q] = (pil[q] || 0) + 1; });
        return el('article', { className: 'com' + (ouv ? ' ouv' : ''), 'data-e': x.e }, el('button', { className: 'com-t', 'aria-expanded': String(ouv), onclick: () => { etat.comOuv = ouv ? null : cle; rendu(); } }, el('span', { className: 'com-e' }, emoCom(x.c)), el('span', { className: 'com-n2' }, el('b', {}, x.nom), el('small', {}, x.o.length ? 'Prochaine : ' + titreNet(x.o.find((t) => t.echeance >= auj) ? x.o.find((t) => t.echeance >= auj).texte : x.o[0].texte, 56) + ', ' + dateCourte((x.o.find((t) => t.echeance >= auj) || x.o[0]).echeance) : 'Tout est fait')),
            el('span', { className: 'com-r' }, el('b', {}, x.o.length + ''), el('small', {}, 'à faire'), r ? el('em', {}, r + ' en retard') : null), el('span', { className: 'com-b', title: x.f.length + ' faites sur ' + x.L.length }, el('i', { style: 'width:' + p * 100 + '%' })), el('small', { className: 'com-p' }, x.f.length + ' faites sur ' + x.L.length + ', reste ' + (som(x.o) < 60 ? duree(som(x.o)) : hN(som(x.o))))),
          ouv ? el('div', { className: 'com-d' }, frise(x.L.slice().sort((a, b) => (a.echeance < b.echeance ? -1 : 1))), x.o.length ? el('h3', {}, 'À faire') : null, x.o.slice(0, etat.comTout ? 300 : 8).map((t) => ligneT(t, { date: true, qui: true })), x.o.length > 8 && !etat.comTout ? el('button', { className: 'suite', onclick: () => { etat.comTout = true; rendu(); } }, voirAutres(x.o.length - 8)) : null, x.f.length ? el('h3', {}, 'Fait') : null, x.f.slice(-12).reverse().map((t) => ligneT(t, { date: true, qui: true }))) : null); })));
  }

  if (vue === 'historique') {
    const Q = normNom(etat.histQ || ''), H = hist.concat(tout.filter((t) => t.faite && !hist.includes(t) && (jourDe(t) || '') > (hist.length ? '2026-12-22' : '2026-12-01'))).filter((t) => jourDe(t) && jourDe(t) <= auj && (!Q || normNom(t.texte + ' ' + responsable(t) + ' ' + ((t.detail && (t.detail.com + ' ' + (t.detail.res || ''))) || '')).includes(Q)));
    const parJ = {}; H.forEach((t) => { const d = jourDe(t); (parJ[d] = parJ[d] || []).push(t); }); const J = Object.keys(parJ).sort().reverse(), parC = {}; H.forEach((t) => { const c = (t.detail && t.detail.com) || 'Autres'; parC[c] = (parC[c] || 0) + 1; }); const top = Object.entries(parC).sort((a, b) => b[1] - a[1]).slice(0, 6), nbV = etat.histTout ? 999 : 12;
    corps.push(el('section', { className: 'hi-h' }, el('p', {}, el('b', {}, String(H.length)), H.length > 1 ? 'actions terminées' : 'action terminée'), el('div', {}, top.map(([c, n]) => el('span', {}, emoCom(c) + ' ' + c, el('b', {}, String(n)))))),
      el('div', { className: 'mem-a' }, el('input', { type: 'search', className: 'hi-q', placeholder: 'Retrouver une action, une personne, un résultat…', value: etat.histQ || '', 'aria-label': 'Chercher dans l’historique', onchange: (e) => { etat.histQ = e.target.value; rendu(); } }), el('button', { className: 'mini-a', style: 'background:#FFF', onclick: () => copierBilan(H) }, 'Copier le bilan')),
      J.length ? el('div', { className: 'hi' }, J.slice(0, nbV).map((d, i) => el('section', {}, el('header', {}, el('b', {}, String(+d.slice(8))), el('span', {}, new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')), el('small', {}, new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long' }))), el('ul', {}, parJ[d].sort((a, b) => canonE(a.espace).localeCompare(canonE(b.espace)) * -1).map((t) => el('li', { 'data-e': canonE(t.espace) }, el('button', { onclick: () => ouvrirTache(t) }, el('b', {}, avecOrg(titreNet(t.texte, 110), t.espace)), el('small', {}, [((t.detail && t.detail.res) || ''), responsable(t)].filter(Boolean).join(' · ')))))))), J.length > nbV ? el('button', { className: 'lien', onclick: () => { etat.histTout = true; rendu(); } }, 'Voir les jours d’avant') : null) : el('p', { className: 'rien' }, 'Rien trouvé.'));
  }
  return [el('main', { className: 'jour retro' }, tete, segV, corps)];
}
const nb1 = (x) => String(x).replace('.', ',');
async function copierBilan(H) {
  const L = H.slice().sort((a, b) => (jourDe(a) < jourDe(b) ? -1 : 1)).map((t) => '- ' + dateFr(jourDe(t)) + ' : ' + sansDuree(t.texte) + ' (' + nomEnt(t.espace) + ', ' + responsable(t) + ')' + (t.detail && t.detail.res ? ' : ' + t.detail.res : ''));
  try { await navigator.clipboard.writeText(H.length + ' actions terminées\n' + L.join('\n')); message('Bilan copié : colle-le dans un mail ou un document'); } catch (e) { alerteErreur(e); }
}

/* ---------- deuxième cerveau : noter en 3 secondes, tout retrouver ---------- */
const JS_ = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function comprendre(txt) { // « Appeler Céline lundi pour la brasserie » → date, casquette, texte propre
  const auj = aujLocal(), t = ' ' + normNom(txt) + ' '; let d = null, m, s = txt;
  if (/ apres demain /.test(t)) { d = decaler(auj, 2); s = s.replace(/\s*après[- ]demain/i, ''); } else if (/ demain /.test(t)) { d = decaler(auj, 1); s = s.replace(/\s*demain/i, ''); } else if (/ aujourd hui | ce soir /.test(t)) { d = auj; s = s.replace(/\s*(aujourd[’']hui|ce soir)/i, ''); }
  else if ((m = txt.match(/\b(?:le )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) { const a = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : null, md = '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); d = (a || auj.slice(0, 4)) + md; if (!a && d < auj) d = +auj.slice(0, 4) + 1 + md; if (isNaN(new Date(d + 'T12:00:00'))) d = null; else s = s.replace(m[0], ''); }
  else { const i = JS_.findIndex((j) => t.includes(' ' + j + ' ')); if (i >= 0) { let x = decaler(auj, 1); while (new Date(x + 'T12:00:00').getDay() !== i) x = decaler(x, 1); d = x; s = s.replace(new RegExp('\\s*(?:pour )?' + JS_[i] + '(?: prochain)?', 'i'), ''); } }
  const e = / (brasserie|caquot|boutique) /.test(t) ? 'brasserie' : / (festival|ours|partenaires?|benevoles?|programmation) /.test(t) ? 'festival' : / (agence|client|pejo|cosette|banche) /.test(t) ? 'agence' : null;
  return { d, e, s: s.replace(/\s{2,}/g, ' ').trim() || txt.trim() };
}
function noter(type0) {
  document.querySelectorAll('.noter-v').forEach((x) => x.remove());
  const eq = vueEquipe(), auj = aujLocal(); let type = type0 || 'tache', dF = null, eF = null;
  const zone = el('textarea', { rows: 3, placeholder: 'Écris comme ça te vient. Ex. : appeler Céline lundi pour les contrats', maxLength: 480, 'aria-label': 'À noter' }), bas = el('div', { className: 'nt-c' });
  const fermer = () => { v.remove(); document.removeEventListener('keydown', touche); }, touche = (e) => { if (e.key === 'Escape') fermer(); };
  const lu = () => { const c = comprendre(zone.value); return { d: dF || c.d, e: eF != null ? eF : c.e, s: c.s }; };
  const garder = async () => { const c = lu(), brut = zone.value.trim(); if (!brut) return zone.focus(); let error;
    if (type === 'tache') ({ error } = await sb.from('taches').insert(Object.assign({ texte: c.s, echeance: c.d || auj, espace: c.e || (eq ? 'festival' : null) }, eq && !etat.apercu ? { qui: 'meline' } : {})));
    else if (type === 'note') ({ error } = await sb.from('carnet').upsert({ cle: 'note:' + crypto.randomUUID(), titre: brut.split('\n')[0].slice(0, 90), espace: c.e || null, notes: brut, maj_le: new Date().toISOString(), par: etat.prenom || 'Camille' }));
    else ({ error } = await sb.from('questions').insert({ texte: brut, espace: c.e || null, echeance: c.d || null, historique: [{ quand: new Date().toISOString(), quoi: 'Question ajoutée' }] }));
    if (error) return alerteErreur(error); fermer(); await rendu(); message(type === 'tache' ? 'Noté pour ' + (c.d && c.d !== auj ? jourFr(c.d).toLowerCase() : 'aujourd’hui') : type === 'note' ? 'Gardé dans la mémoire' : 'Question notée'); };
  const puce = (on, l, f, k) => el('button', { type: 'button', className: 'puce' + (on ? ' on' : ''), 'data-e': k || null, onclick: () => { f(); dessiner(); zone.focus(); } }, l);
  const dessiner = () => { const c = lu(), dl = decaler(lundiDe(auj), 7);
    bas.replaceChildren(...[el('div', { className: 'seg' }, [['tache', 'Tâche'], ['note', 'Note'], ...(eq ? [] : [['question', 'Question']])].map(([k, l]) => el('button', { type: 'button', className: type === k ? 'on' : '', onclick: () => { type = k; dessiner(); zone.focus(); } }, l))),
      type !== 'note' ? el('div', { className: 'nt-l' }, [[auj, 'Aujourd’hui'], [ouvreSuivant(auj), 'Demain'], [dl, 'Lundi']].map(([d, l]) => puce((c.d || (type === 'tache' ? auj : null)) === d, l, () => { dF = d; })), el('input', { type: 'date', value: c.d || '', 'aria-label': 'Date', onchange: (e) => { dF = e.target.value || null; dessiner(); } })) : null,
      el('div', { className: 'nt-l' }, [['festival', 'Festival'], ['brasserie', 'Brasserie'], ...(eq ? [] : [['agence', 'Agence'], ['', 'Perso']])].map(([k, l]) => puce((c.e || '') === k, l, () => { eF = k; }, canonE(k || 'perso')))),
      el('button', { type: 'button', className: 'gros', onclick: garder }, 'Garder')].filter(Boolean)); };
  zone.addEventListener('input', dessiner); zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && (type !== 'note' || e.metaKey || e.ctrlKey)) { e.preventDefault(); garder(); } });
  const v = el('div', { className: 'noter-v', onclick: (e) => { if (e.target === v) fermer(); } }, el('div', { className: 'noter', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Noter' }, zone, bas));
  document.addEventListener('keydown', touche); document.body.append(v); dessiner(); zone.focus();
}
const extrait = (t, q) => { const s = String(t || '').replace(/\*\*|__|~~|==/g, '').replace(/\s+/g, ' '), i = q ? normNom(s).indexOf(normNom(q)) : -1, a = Math.max(0, i - 40); return (a ? '…' : '') + s.slice(a, a + 130) + (s.length > a + 130 ? '…' : ''); };
const ouvrirNote = (x) => pageCarnetDe({ cle: x.cle, espace: x.espace, sourceConnue: true }, x.titre || 'Note', 'Note · ' + dateCourte(x.maj_le), [], []);
async function chercherPartout(q) {
  const m = '%' + q.replace(/[%_\\,()]/g, ' ').trim() + '%', eq = vueEquipe(), ou = (c) => c.map((x) => x + '.ilike.' + m).join(','), sur = (p) => Promise.resolve(p).then((r) => (r && r.data) || [], () => []);
  const [T, P, C, Q, F] = await Promise.all([sur(baseT().ilike('texte', m).order('faite').order('echeance', { nullsFirst: false }).limit(200)), sur(sb.from('personnes').select('*').or(ou(['nom', 'prenom', 'societe', 'role', 'email'])).limit(8)),
    sur(sb.from('carnet').select('cle, titre, espace, notes, maj_le').or(ou(['titre', 'notes'])).order('maj_le', { ascending: false }).limit(12)), eq ? [] : sur(sb.from('questions').select('*').or(ou(['texte', 'titre', 'reponse'])).limit(8)), eq ? [] : sur(sb.from('fiches_vue').select('*').or(ou(['nom', 'description'])).limit(6))]);
  const SE = ['Contacts brasserie', 'Contacts festival', 'Équipe festival', 'Groupe Caquot', 'Partenaires & financeurs', 'Prestataires & institutions'];
  const li = (k, titre, sous, f) => ({ k, titre, sous, f }), auj = aujLocal(), vu = new Set(), unique = (L) => L.filter((t) => { const c = titreNet(t.texte); if (vu.has(c)) return false; vu.add(c); return true; });
  const ouvertes = T.filter((t) => !t.faite && vraieT(t)).sort((a, b) => (a.echeance || '9').localeCompare(b.echeance || '9'));
  return [['Personnes', P.filter((p) => !eq || SE.includes(p.section)).map((p) => li(null, [p.prenom, p.nom].filter(Boolean).join(' '), [p.role, p.societe, p.telephone].filter(Boolean).join(' · '), () => fichePersonne(p, [p.section].filter(Boolean))))],
    ['À faire', unique(ouvertes.filter((t) => t.echeance >= auj).concat(ouvertes.filter((t) => !(t.echeance >= auj)))).slice(0, 10).map((t) => li(canonE(t.espace), titreNet(t.texte), nomEnt(t.espace) + (t.echeance ? ' · ' + dateCourte(t.echeance) : ''), () => ouvrirTache(t)))],
    ['Notes', C.filter((c) => (c.notes || '').trim()).map((c) => li(c.espace && canonE(c.espace), c.titre || 'Note', extrait(c.notes, q), () => ouvrirNote(c)))],
    ['Questions et réponses', Q.map((x) => li(x.espace && canonE(x.espace), x.titre || extrait(x.texte), x.reponse ? 'Réponse : ' + extrait(x.reponse, q) : extrait(x.texte, q), () => ouvrirQuestion(x)))],
    ['Fiches', F.map((x) => li(canonE(x.espace), x.nom, x.description || '', () => { etat.espace = x.espace; ouvrirFiche(x); }))],
    ['Déjà fait', unique(T.filter((t) => t.faite && vraieT(t))).slice(0, 6).map((t) => li(canonE(t.espace), titreNet(t.texte), 'Fait' + (t.faite_le ? ' le ' + dateCourte(t.faite_le) : ''), () => ouvrirTache(t)))]].filter((x) => x[1].length);
}
const listeTrouve = (G, avant) => G.map(([t, L]) => el('section', { className: 'tv' }, el('h2', {}, t), el('div', { className: 'pan' }, L.map((x) => el('button', { className: 'tv-l', 'data-e': x.k || null, onclick: () => { if (avant) avant(); x.f(); } }, el('b', {}, x.titre), x.sous ? el('small', {}, x.sous) : null)))));
function ouvrirRecherche() {
  document.querySelectorAll('.cher-v').forEach((x) => x.remove()); let seq = 0, mn;
  const fermer = () => { seq++; v.remove(); document.removeEventListener('keydown', touche); }, touche = (e) => { if (e.key === 'Escape') fermer(); };
  const res = el('div', { className: 'cher-r' }, el('p', { className: 'rien' }, 'Une personne, une tâche, une note, une réponse… Tape 2 lettres.'));
  const champ = el('input', { type: 'search', placeholder: 'Que cherches-tu ?', 'aria-label': 'Chercher partout', oninput: () => { clearTimeout(mn); const q = champ.value.trim(), n = ++seq; if (q.length < 2) return; mn = setTimeout(async () => { const G = await chercherPartout(q); if (n === seq) res.replaceChildren(...(G.length ? listeTrouve(G, fermer) : [el('p', { className: 'rien' }, 'Rien trouvé pour « ' + q + ' ».')])); }, 220); }, onkeydown: (e) => { if (e.key === 'Enter') { const b = res.querySelector('.tv-l'); if (b) b.click(); } } });
  const v = el('div', { className: 'cher-v', onclick: (e) => { if (e.target === v) fermer(); } }, el('div', { className: 'cher', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Chercher' }, champ, res));
  document.addEventListener('keydown', touche); document.body.append(v); champ.focus();
}
document.addEventListener('keydown', (e) => { if (!etat.session) return; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ouvrirRecherche(); } else if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable && !document.querySelector('.voile, .fiche-v, .noter-v, .cher-v')) { e.preventDefault(); noter(); } });
async function pageCerveau() {
  const { data } = await sb.from('carnet').select('cle, titre, espace, notes, maj_le').neq('notes', '').order('maj_le', { ascending: false }).limit(60), L = (data || []).filter((x) => (x.notes || '').trim() && dansFiltre({ espace: x.espace })), eq = vueEquipe();
  const { data: Q } = eq ? { data: [] } : await sb.from('questions').select('*').eq('statut', 'repondue').order('maj_le', { ascending: false }).limit(12);
  return [el('main', { className: 'jour' }, el('header', { className: 'jt' }, el('div', {}, el('h1', {}, 'Mémoire'), el('p', {}, 'Tout ce que tu notes se retrouve ici.')), choixEnt()),
    el('div', { className: 'mem-a' }, el('button', { className: 'mem-c', onclick: ouvrirRecherche }, icone('search', null, 22), 'Que cherches-tu ?'), el('button', { className: 'gros', onclick: () => noter('note') }, 'Nouvelle note')),
    L.length ? el('section', {}, el('h2', { className: 'gm' }, 'Notes récentes'), el('div', { className: 'notes-g' }, L.slice(0, etat.toutesNotes ? 60 : 12).map((x) => el('button', { className: 'nt', 'data-e': x.espace ? canonE(x.espace) : 'perso', onclick: () => ouvrirNote(x) }, el('b', {}, titreNet(x.titre || 'Note', 70)), el('p', {}, extrait(x.notes)), el('small', {}, dateCourte(x.maj_le)))), L.length > 12 && !etat.toutesNotes ? el('button', { className: 'lien', onclick: () => { etat.toutesNotes = true; rendu(); } }, voirAutres(L.length - 12)) : null)) : el('p', { className: 'rien' }, 'Aucune note pour l’instant.'),
    (Q || []).length ? el('section', { className: 'tv' }, el('h2', { className: 'gm' }, 'Réponses obtenues'), el('div', { className: 'pan' }, Q.map((q) => el('button', { className: 'tv-l', 'data-e': q.espace ? canonE(q.espace) : null, onclick: () => ouvrirQuestion(q) }, el('b', {}, q.texte), el('small', {}, extrait(q.reponse))))) ) : null)];
}
const EMO_P = { analytique: '📈', valider: '✅', questions: '❓', cr: '📝', nouveautes: '🔔', claude: '✨', reseaux: '🌐', veilleuse: '🕯️', equipes: '👥', openspace: '🏢', agents: '🤖', importer: '📥', alertes: '🚨', reglages: '⏰', sauvegarde: '💾', crm: '📇', posts: '🗓️', festival: '🎤', brasserie: '🍺', agence: '💼', retro: '📊' };
const tuileP = ([id, n, d]) => el('button', { className: 'tp', onclick: () => aller(id) }, el('span', { 'aria-hidden': 'true' }, EMO_P[id] || '•'), el('b', {}, n), el('small', {}, d));
function pagePlus() {
  const eq = vueEquipe(), G = eq ? [['👀 Suivi', [['analytique', 'Statistiques', 'Le travail fait, les chiffres']]]] : [
    ['👀 Suivi', [['valider', 'À valider', 'Les réponses préparées pour toi'], ['questions', 'Questions', 'À poser, en attente, répondues'], ['analytique', 'Statistiques', 'Réseaux, site, travail fait'], ['cr', 'Compte rendu du lundi', 'Le point de la semaine'], ['nouveautes', 'Nouveautés et bilan', 'Ce qui s’est ajouté, tri des mails']]],
    ['🧰 Outils', [['claude', 'Demander à Claude', 'Confier une tâche'], ['reseaux', 'Réseaux', 'Les comptes et leurs chiffres'], ['veilleuse', 'Veilleuse', 'Ton appli de lecture'], ['equipes', 'Équipes', 'Qui fait partie de quoi'], ['openspace', 'Open space', 'Les agents au travail'], ['agents', 'Ce que font les agents', 'Le détail de leurs tâches']]],
    ['⚙️ Réglages', [['importer', 'Charger le planning', 'Le fichier 2027'], ['alertes', 'Alertes', 'Ce qui a été signalé'], ['reglages', 'Réglages des alertes', 'Quand être prévenue'], ['sauvegarde', 'Sauvegarde', 'Télécharger toutes tes données']]]];
  const mob = [['retro', 'Rétroplanning', 'Ce qui reste, ce qui est fait'], ['crm', 'Contacts', 'Toutes les personnes'], ['posts', 'Publications', 'Le calendrier des posts'], ...(eq ? [] : [['festival', 'Festival', 'Commissions, partenaires, budget'], ['brasserie', 'Brasserie', 'Événements, communication'], ['agence', 'Agence', 'Clients et suivi']])];
  return [el('main', { className: 'jour' }, el('header', { className: 'jt' }, el('div', {}, el('h1', {}, 'Plus'))),
    el('section', { className: 'tv mob' }, el('h2', {}, '🎯 Mes activités'), el('div', { className: 'pan deux' }, mob.map(tuileP))), G.map(([t, L]) => el('section', { className: 'tv' }, el('h2', {}, t), el('div', { className: 'pan deux' }, L.map(tuileP)))),
    el('section', { className: 'tv' }, el('h2', {}, '📱 Cet appareil'), el('div', { className: 'pan regl' }, el('div', {}, el('span', {}, el('b', {}, 'Rester connectée'), el('small', {}, confiance() ? 'Activé sur cet appareil' : 'Déconnexion après ' + MINUTES_INACTIVITE + ' min sans activité')), el('button', { type: 'button', className: 'interrupteur' + (confiance() ? ' on' : ''), role: 'switch', 'aria-checked': String(confiance()), 'aria-label': 'Rester connectée', onclick: basculerConfiance }, el('span', {}))),
      el('div', {}, el('span', {}, el('b', {}, 'Apparence')), boutonTheme()), el('div', {}, el('span', {}, el('b', {}, etat.prenom || 'Camille'), el('small', {}, 'Compte privé')), el('button', { className: 'mini-a', onclick: () => deconnexion('Tu es déconnectée.') }, 'Se déconnecter')))))];
}

/* ---------- charger le planning (fichier « Planning 2027 pour le QG.json ») : aperçu d'abord, rien n'est supprimé ---------- */
function preparerImport(F, T, notes) { // renvoie ce qui sera ajouté, mis à jour, masqué
  const parCle = new Map(T.filter((t) => t.detail && t.detail.cle).map((t) => [t.detail.cle, t])), pris = new Set(), ajout = [], maj = [], cache = [];
  F.taches.forEach((n) => { const { garde, cle, ...ligne } = n; if (ligne.faite == null) ligne.faite = false; /* mêmes colonnes pour toutes les lignes d'un lot */ ligne.detail = Object.assign({}, n.detail, { cle });
    let t = parCle.get(cle) || (garde && T.find((x) => x.id.startsWith(garde) && !(x.detail && x.detail.cle)));
    if (!t) return ajout.push(ligne);
    pris.add(t.id); if (t.faite || (t.detail && t.detail.deplace)) return;
    if (!t.detail) ligne.detail.avant = t.texte; else ['avant', 'nrel', 'clos', 'etf', 'maj'].forEach((k) => { if (t.detail[k] != null) ligne.detail[k] = t.detail[k]; });
    if (t.qui && !ligne.qui) ligne.qui = t.qui;
    maj.push({ id: t.id, champs: ligne }); });
  T.forEach((t) => { if (pris.has(t.id) || t.faite || t.detail || t.attente || (t.documents || []).length || notes.has('tache:' + t.id)) return;
    if (ESP_EQUIPE.includes(t.espace) && t.echeance && t.echeance >= F.depuis && /^(\d+ h|\d+ min)/.test(t.texte) && !/Salon du mariage|Revue du mois Ours/.test(t.texte)) cache.push(t); });
  return { ajout, maj, cache };
}
async function pageImporter() {
  const suivi = el('p', { className: 'info', role: 'status' }), zone = el('div', {});
  const lire = async (fichier) => { zone.replaceChildren(); suivi.textContent = 'Lecture…';
    let F; try { F = JSON.parse(await fichier.text()); } catch (e) { F = null; }
    if (!F || F.qg !== 'pilotage' || !Array.isArray(F.taches)) { suivi.textContent = 'Ce n’est pas le bon fichier. Choisis « Planning 2027 pour le QG.json ».'; return; }
    const T = await toutLire(() => sb.from('taches').select('*').order('id')), C = await toutLire(() => sb.from('carnet').select('cle, notes, medias').order('cle'));
    const P = preparerImport(F, T, new Set(C.filter((c) => (c.notes || '').trim() || (c.medias || []).length).map((c) => c.cle)));
    suivi.textContent = '';
    const go = el('button', { className: 'btn', onclick: async () => { go.disabled = true; let n = 0; const tot = P.ajout.length + P.maj.length + P.cache.length, dire = () => { suivi.textContent = 'Chargement… ' + n + ' sur ' + tot; };
      try {
        for (let i = 0; i < P.ajout.length; i += 200) { const l = P.ajout.slice(i, i + 200); const { error } = await sb.from('taches').insert(l); if (error) throw error; n += l.length; dire(); }
        const lot = async (L, f) => { for (let i = 0; i < L.length; i += 8) { const r = await Promise.all(L.slice(i, i + 8).map(f)); const x = r.find((y) => y.error); if (x) throw x.error; n += r.length; dire(); } };
        await lot(P.maj, (m) => sb.from('taches').update(m.champs).eq('id', m.id));
        await lot(P.cache, (t) => sb.from('taches').update({ faite: true, texte: ('🗑 Remplacée par le planning du 22/12 · ' + t.texte).slice(0, 500), detail: { remplacee: true, avant: t.texte } }).eq('id', t.id));
        zone.replaceChildren(el('p', { className: 'vide-j' }, 'Planning chargé.'), el('button', { className: 'btn', onclick: () => aller('accueil') }, 'Voir ma journée')); suivi.textContent = '';
      } catch (e) { alerteErreur(e); suivi.textContent = 'Arrêté à ' + n + ' sur ' + tot + '. Choisis le fichier à nouveau : ce qui est déjà chargé ne sera pas mis en double.'; go.remove(); } } }, 'Charger le planning');
    zone.replaceChildren(el('div', { className: 'imp' }, [[P.ajout.length, 'tâches ajoutées'], [P.maj.length, 'tâches mises à jour'], [P.cache.length, 'anciennes tâches remplacées (masquées, récupérables)'], [T.filter((t) => t.faite).length, 'tâches déjà faites, conservées']].map(([a, b]) => el('p', {}, el('b', {}, String(a)), ' ' + b))), P.ajout.length + P.maj.length + P.cache.length ? go : el('p', { className: 'info' }, 'Tout est déjà à jour.')); };
  return [el('main', {}, el('div', { className: 'tableau journee' }, el('h1', {}, 'Charger le planning 2027'), el('p', {}, 'Choisis « Planning 2027 pour le QG.json » dans Bureau › OURS EN SCENE 2027 › Camille › Reunion Antoine 22-12-2026. Tu vois d’abord ce qui va changer.'),
    el('input', { type: 'file', accept: '.json,application/json', onchange: (e) => e.target.files[0] && lire(e.target.files[0]) }), suivi, zone))];
}
async function pageNouveautes() {
  const auj = aujourdhui(); await chargerReleves(); const R = etat.releves, fil = await chargerFil(7);
  return [el('main', {}, el('div', { className: 'tableau large' }, el('h1', { className: 'bonjour' }, 'Nouveautés et bilan'), await blocQuestionsJour(), blocNouveautes(fil), blocTri(R.tri, auj), blocBilan(R.bilan, auj), blocCalendrierMois((R.agenda && R.agenda.items) || [], auj)))];
}

// Transforme les adresses https d'un texte d'agent en liens cliquables (« Ouvrir le document »).
function avecLiens(texte) {
  const t = String(texte || ''), out = []; let i = 0; const re = /https:\/\/[^\s<>"')\]]+/g; let m;
  while ((m = re.exec(t))) { if (m.index > i) out.push(enRiche(t.slice(i, m.index))); let u = m[0].replace(/[.,;:!?»]+$/, '');
    let nom = 'lien'; try { const h = new URL(u).hostname; nom = /docs\.google|drive\.google/.test(h) ? 'Drive' : /mail\.google/.test(h) ? 'Gmail' : /notion/.test(h) ? 'Notion' : /canva/.test(h) ? 'Canva' : /calendar\.google/.test(h) ? 'Agenda' : /abby/.test(h) ? 'Abby' : /claude\.ai/.test(h) ? 'Claude' : h.replace(/^www\./, ''); } catch (e) {}
    out.push(el('a', { href: u, target: '_blank', rel: 'noopener', className: 'lien-doc', title: u }, '↗ Ouvrir · ' + nom)); i = m.index + u.length; }
  if (i < t.length) out.push(enRiche(t.slice(i)));
  return out;
}

/* ---------- panneau latéral (détail au clic) et texte mis en forme ---------- */
function panneau(titre, surTitre, contenu, pied) {
  const echap = (e) => { if (e.key === 'Escape') fermer(); };
  const fermer = () => { v.remove(); document.removeEventListener('keydown', echap); };
  const v = el('div', { className: 'pn-voile', onclick: (e) => { if (e.target === v) fermer(); } },
    el('aside', { className: 'pn', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre },
      el('div', { className: 'pn-tete' }, el('div', { style: 'flex:1;min-width:0' }, surTitre ? el('div', { className: 'pn-sur' }, surTitre) : null, el('h2', {}, titre)),
        el('button', { className: 'pn-x', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      el('div', { className: 'pn-corps' }, contenu),
      pied ? el('div', { className: 'pn-pied' }, pied) : null));
  document.addEventListener('keydown', echap); document.body.append(v);
  return fermer;
}
const MAJ_TITRE = /^[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'’ ]{4,}$/u;
function texteRiche(t) {
  const src = String(t || '').trim().replace(/\n(?=\s*(✅|🔎|👉))/g, '\n\n');
  if (!src) return null;
  return el('div', { className: 'riche' }, src.split(/\n\s*\n/).map((b) => {
    const lignes = b.split('\n'); let titre = null;
    if (MAJ_TITRE.test(lignes[0].trim())) { const s = lignes.shift().trim().toLowerCase(); titre = s.charAt(0).toUpperCase() + s.slice(1); }
    else { const m = lignes[0].match(/^\s*(✅|🔎|👉)\s*([^:«]{2,30}):\s*(.*)$/); if (m) { titre = m[1] + ' ' + m[2].trim(); lignes[0] = m[3]; } }
    const items = []; let liste = null;
    lignes.forEach((l) => { const s = l.trim(); if (!s) return;
      if (/^[-•·]\s+/.test(s)) { if (!liste) { liste = el('ul', {}); items.push(liste); } liste.append(el('li', {}, avecLiens(s.replace(/^[-•·]\s+/, '')))); }
      else { liste = null; items.push(el('p', {}, avecLiens(s))); } });
    return el('section', { className: 'riche-bloc' }, titre ? el('h4', {}, titre) : null, items);
  }));
}
const apercu = (t, n = 150) => { const s = String(t || '').replace(/(^|\n)\s*[-•]\s+/g, ' ').replace(/(✅|🔎|👉)\s*[^:]{2,30}:\s*/g, '').replace(/https:\/\/\S+/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function prochainPassage() { const d = new Date(); return d.getHours() < 8 || (d.getHours() === 8 && d.getMinutes() < 37) ? 'ce matin à 8 h 37' : 'demain matin à 8 h 37'; }
const initiales = (n) => String(n || '?').replace(/\(.*?\)/g, '').trim().split(/\s+/).map((m) => m[0]).join('').slice(0, 2).toUpperCase();
async function demandeAgent(texte, espace) {
  const { data, error } = await sb.from('demandes').insert({ texte: texte.slice(0, 3900), espace: ['agence', 'festival', 'brasserie', 'veilleuse', 'perso'].includes(espace) ? espace : null }).select('id').single();
  if (error) { alerteErreur(error); return null; } return data.id;
}

/* ---------- carnet : chaque élément s'ouvre comme une page de carnet (notes, photos, vidéos) ---------- */
const cleSure = (c) => String(c).replace(/[^a-zA-Z0-9_-]/g, '_');
const titreLong = (t) => String(t || '').split('\n')[0].replace(/^Passation Livie · /, '').replace(/^Agent [^·]+·\s*/, '').trim();
async function transmettreNotes(D) {
  if (/^note:/.test(D.cle)) return; // note libre : elle reste dans la mémoire
  if (!proprio()) return; // l'équipe n'envoie rien aux agents ; Camille et ses agents lisent ses notes dans le carnet partagé
  const { data: c } = await sb.from('carnet').select('notes, medias, notes_transmises').eq('cle', D.cle).maybeSingle();
  if (!c) return;
  const n = (c.notes || '').trim(), medias = c.medias || [], empreinte = n + '|' + medias.map((x) => x.chemin).join(',');
  if ((!n && !medias.length) || empreinte === (c.notes_transmises || '')) return;
  let liens = '';
  if (medias.length) { const { data: u } = await sb.storage.from('visuels').createSignedUrls(medias.map((x) => x.chemin), 604800);
    liens = '\nPhotos et vidéos jointes (liens privés valables 7 jours, ouvre-les dans le navigateur intégré pour les regarder) :\n' + (u || []).map((x, i) => '- ' + (medias[i] ? medias[i].nom : 'fichier') + ' : ' + x.signedUrl).join('\n'); }
  const id = await demandeAgent('Camille a complété la page de carnet de « ' + D.titre + ' » (élément ' + D.cle + ' de son QG).' + (n ? '\nSes notes : « ' + n.slice(0, 2500) + ' »' : '') + liens +
    '\nGarde-les en historique pour cet élément : regarde les photos s’il y en a, retiens ce qui est utile pour plus tard (mémoire des agents, espace ' + (D.espace || 'tous') + '), et dis si cela change quelque chose dans le QG (tâches, relances, décisions). Rien n’est envoyé ni publié, tu ne contactes personne, et tu ne recopies aucun lien privé dans ta réponse.', D.espace);
  if (id) await sb.from('carnet').update({ notes_transmises: empreinte }).eq('cle', D.cle);
}
// « D'où ça vient » : contexte, pourquoi et traçabilité (documents, liens cliquables) d'un élément du carnet.
// Pas de colonne en plus : la demande d'agent porte la marque « [clé …] » de l'élément, on la retrouve par là.
const CTX_AUTO = /^tache:/, CTX_OK = /^(tache|jour|journal):/;
const marqueCtx = (cle) => '[clé ' + cle + ']';
async function demanderContexteElement(D) {
  let infos = '';
  if (/^tache:/.test(D.cle)) { const { data: t } = await sb.from('taches').select('*').eq('id', D.cle.slice(6)).maybeSingle();
    if (t) infos = (t.cree_le ? ' Tâche créée le ' + heureCourte(t.cree_le) + '.' : '') + (t.echeance ? ' Échéance : ' + dateFr(t.echeance) + '.' : '') + (t.texte && t.texte !== D.titre ? ' Texte complet : « ' + String(t.texte).slice(0, 1200) + ' ».' : ''); }
  return demandeAgent('Contexte d’un élément de mon QG ' + marqueCtx(D.cle) + ' : « ' + String(D.titre || '').slice(0, 600) + ' »' + (D.sur ? ' (' + D.sur + ')' : '') + '.' + infos + '\n' +
    'Retrouve d’où il vient en cherchant dans le QG (demandes et réponses d’agents passées, journal, carnet, mémoire), Notion, le Drive et Gmail, pour que dans 6 mois je comprenne encore pourquoi il existe. ' +
    'Réponds avec ces titres en MAJUSCULES, chacun seul sur sa ligne précédé d’une ligne vide, puis 1 à 3 phrases concrètes en dessous (dates, noms, boîte mail ou réunion d’origine) : ' +
    'EN BREF (une phrase qui résume les faits clés et ce qui est décidé, ex. « Virements vus le 13/07 et le 13/08 ; Livie parle de 300 € restants. Mis de côté : pas de relance en attendant. »), D’OÙ ÇA VIENT (date, qui, quel document, mail ou réunion, et ce qui s’y est dit), CE QU’ON SAIT (une puce « - » par fait précis : chiffres, dates, ce que disent les documents, mes décisions déjà prises), CE QUE ÇA DÉBLOQUE (pourquoi c’est à faire, ce que ça permet ensuite), À NOTER (prérequis, blocages, lien avec une autre tâche ou question du QG ; omets ce titre s’il n’y a rien), SOURCES (une ligne par document : son nom puis son lien https exact, pour que je puisse cliquer). ' +
    'Si tu ne trouves pas la source, dis-le simplement, n’invente rien. Ne lis que le nécessaire, ne modifie et ne déplace aucun document, ne contacte personne.', D.espace);
}
// Sort le bloc « EN BREF » de la réponse de l'agent pour l'afficher en encadré, comme le « pourquoi » des questions.
const espacerTitres = (t) => String(t || '').replace(/\n(?=[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'’ ]{4,}\s*:?\s*(\n|$))/gu, '\n\n').replace(/^([A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'’ ]{4,})\s*:\s*$/gmu, '$1');
function enBref(t) {
  const m = String(t || '').match(/(^|\n)\s*EN BREF\s*:?\s*\n?([^\n]+(?:\n(?!\s*\n)(?![A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'’ ]{4,}\s*:?\s*\n)[^\n]+)*)/u);
  if (!m) return { bref: '', reste: espacerTitres(t) };
  return { bref: m[2].trim(), reste: espacerTitres(String(t).replace(m[0], '\n').trim()) };
}
async function blocContexte(D) {
  if (!D || !CTX_OK.test(D.cle || '')) return null;
  const motif = '%' + marqueCtx(D.cle).replace(/[%_\\]/g, '\\$&') + '%';
  let { data: L } = await sb.from('demandes').select('id, statut, reponse, repondu_le, cree_le').ilike('texte', motif).order('cree_le', { ascending: false }).limit(1);
  let d = (L || [])[0];
  if (!d && D.sourceConnue) return null;
  if (!d && proprio() && !etat.apercu && CTX_AUTO.test(D.cle) && !(etat.ctxDemande || {})[D.cle]) { // une seule demande automatique par tâche
    etat.ctxDemande = Object.assign(etat.ctxDemande || {}, { [D.cle]: true });
    const id = await demanderContexteElement(D); if (id) d = { id, statut: 'envoyee' }; }
  const relancer = async (e) => { e.target.disabled = true; const id = await demanderContexteElement(D); if (id) rendu(); };
  const corps = !d && vueEquipe() ? el('p', { className: 'info', style: 'margin:0' }, 'Pas encore de contexte pour cet élément.')
    : !d ? el('div', { className: 'pile', style: 'gap:8px' }, el('p', { className: 'info', style: 'margin:0' }, 'Pas encore de contexte pour cet élément.'),
      el('button', { className: 'btn btn-l mini', style: 'align-self:flex-start', onclick: relancer }, '🤖 Demander le contexte à un agent'))
    : d.reponse ? [enBref(d.reponse).bref ? el('p', { className: 'q-pourquoi' }, enBref(d.reponse).bref) : null, texteRiche(enBref(d.reponse).reste), el('div', { className: 'ctx-pied' }, el('span', { className: 'info' }, '🤖 Retrouvé par un agent' + (d.repondu_le ? ' · ' + heureCourte(d.repondu_le) : '')),
        el('button', { className: 'lien-plus', style: 'margin:0', onclick: relancer }, '↻ Actualiser'))]
    : el('p', { className: 'q-attente' }, '⏳ Un agent retrouve d’où ça vient (documents, liens) ' + prochainPassage() + '.');
  return el('section', { className: 'q-carte ctx-carte' }, el('h3', {}, /^tache:/.test(D.cle) ? '🧭 Pourquoi cette tâche' : '🧭 D’où ça vient'), corps);
}
// Ouvre la page de carnet d'un élément. Renvoie « fermer » : revient à la page d'avant (l'action qui suit fait le rendu).
const LIEN_RETRO = 'https://claude.ai/artifact/GAxeVgiKtx2WDvSeCG9qu2'; // rétroplanning 2027 (OES + Brasserie), fait avec Claude le 15/12/2026
// Contexte commun des prompts Brasserie (stocké « § » dans la tâche, la base limite le texte à 500 caractères)
const CTX_BRASSERIE = 'Contexte : Brasserie Caquot, brasserie artisanale familiale et indépendante (Entrelacs, Savoie), bières et softs, boutique, privatisations et tireuses (Ours Event), 10 ans en 2027. Piliers : sport (porté par les softs, loi Évin), haute gastronomie, culture et art. Ton fun, propre, de saison, humain et familial. ';
// Qui est concerné par une tâche : personnes et entreprises de l'annuaire citées dans le texte (photo, sinon logo de la société, sinon initiales).
async function chargerAnnuaire() {
  if (etat.annuaire && Date.now() - etat.annuaire.lu < 45 * 60000) return etat.annuaire;
  const { data } = await sb.from('personnes').select('*');
  const L = (data || []).filter((p) => !membresGroupe(p)), photos = {};
  const ch = [...new Set(L.filter((p) => p.photo).map((p) => p.photo))];
  if (ch.length) { const { data: u } = await sb.storage.from('pieces').createSignedUrls(ch, 3600); (u || []).forEach((x) => { if (x.signedUrl) photos[x.path] = x.signedUrl; }); }
  const prenoms = {}; L.forEach((p) => { const k = normNom(p.prenom || ''); if (k) prenoms[k] = (prenoms[k] || 0) + 1; });
  etat.annuaire = { lu: Date.now(), L, photos, prenoms };
  return etat.annuaire;
}
// Après chaque nom de l'annuaire, son entreprise ou son rôle (demande de Camille, 23/12/2026). Une seule fois par texte.
async function chargerOrgs() {
  if (etat.orgs) return; etat.orgs = [];
  try { const { data } = await sb.from('personnes').select('prenom, nom, role, societe, section, groupe'), vus = new Set();
    const court = (x) => String(x || '').split(/[,;·(]/)[0].trim(), nul = (x) => !x || /^(CP|Partenaire|Équipe festival)|^\d/.test(x) || x.length > 44;
    const mettre = (n, o, fest) => { n = String(n || '').replace(/\s+/g, ' ').trim(); if (vus.has(n) || !/^[A-ZÀ-Ý][^ ]+( [^ ]+){1,2}$/.test(n) || nul(o) || normNom(n).includes(normNom(o))) return; vus.add(n); etat.orgs.push({ n, o, fest }); };
    (data || []).forEach((p) => { const nom = [p.prenom, p.nom].filter(Boolean).join(' '), fest = SECTIONS_ENT(p.section || '', p.groupe) === 'festival', m = String(p.role || '').match(/^([A-ZÀ-Ý][^(]{3,40}?) \(([^)]*)\)/);
      if (m) mettre(m[1], court(nom.replace(m[1], '').replace(/^\s*[-–]|[-–]\s*$/g, '')), fest);
      mettre(nom, nul(court(p.societe)) ? court(p.role) : court(p.societe), fest); });
  } catch (e) { console.error(e); }
}
function avecOrg(texte, espace) {
  let t = String(texte || ''); if (!t || !etat.orgs) return t; const bas = normNom(t), bc = canonE(espace) === 'bc';
  etat.orgs.forEach(({ n, o, fest }) => { if (bc && fest) return; const i = t.indexOf(n); if (i < 0 || bas.includes(normNom(o))) return; const f = i + n.length; if (/^[\wÀ-ÿ-]|^\s*\(/.test(t.slice(f))) return; t = t.slice(0, f) + ' (' + o + ')' + t.slice(f); });
  return t;
}
const MAILS_PERSO = /@(gmail|hotmail|outlook|live|yahoo|icloud|orange|free|sfr|wanadoo|laposte|me)\./i;
// Logo d'entreprise : depuis le site (colonne site) ou le domaine du mail pro. Service gratuit de Google (autorisé dans la CSP de index.html).
const logoSociete = (p) => { if (p.facebook) return 'https://graph.facebook.com/' + encodeURIComponent(p.facebook) + '/picture?type=large'; // photo de profil de la page Facebook publique
  const site = String(p.site || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].trim();
  const d = site || (!MAILS_PERSO.test(p.email || '') ? (String(p.email || '').split('@')[1] || '').trim() : '');
  return d ? 'https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=128&url=' + encodeURIComponent('https://' + d) : null; }; // 404 si pas de logo → initiales
// Tâche Brasserie : jamais les gens d'Ours en Scène (commissions, bénévoles, partenaires du festival) — demande de Camille, 17/12/2026.
const ESP_BRASSERIE = (e) => ['brasserie', 'bc'].includes(e);
function gensCites(texte, A, espace) {
  if (!A) return [];
  const L = ESP_BRASSERIE(espace) ? A.L.filter((p) => SECTIONS_ENT(p.section || '', p.groupe) !== 'festival') : A.L;
  const prenoms = {}; L.forEach((p) => { const k = normNom(p.prenom || ''); if (k) prenoms[k] = (prenoms[k] || 0) + 1; });
  const t = ' ' + normNom(texte) + ' ', mot = (k) => k.length >= 4 && t.includes(' ' + k + ' '), vus = new Set(), out = [];
  for (const p of L) {
    const plein = normNom([p.prenom, p.nom].filter(Boolean).join(' ')), pre = normNom(p.prenom || ''), soc = normNom(p.societe || '');
    const ok = (p.prenom && mot(plein)) || (pre && prenoms[pre] === 1 && mot(pre)) || (!p.prenom && mot(normNom(p.nom || ''))) || (soc && mot(soc));
    if (ok && !vus.has(p.id)) { vus.add(p.id); out.push(p); }
  }
  return out.slice(0, 6);
}
function bulleGens(p, A, taille) {
  const url = (p.photo && A.photos[p.photo]) || logoSociete(p);
  return url ? el('img', { className: 'avatar-photo', src: url, alt: '', title: [p.prenom, p.nom].filter(Boolean).join(' ') + (p.societe ? ' · ' + p.societe : ''), style: 'width:' + taille + 'px;height:' + taille + 'px;object-fit:cover;background:#fff', onerror: (e) => e.target.replaceWith(avatarPersonne(p, null, taille)) })
    : el('span', { title: [p.prenom, p.nom].filter(Boolean).join(' ') }, avatarPersonne(p, null, taille));
}
function blocGens(texte, A, espace) {
  const G = gensCites(texte, A, espace); if (!G.length) return null;
  return el('section', { className: 'q-carte' }, el('h3', { style: 'margin:0 0 10px' }, '👥 Avec qui'),
    el('div', { className: 'pile', style: 'gap:10px' }, G.map((p) => el('button', { className: 'ligne', style: 'gap:12px;flex-wrap:nowrap;align-items:center;background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit', onclick: () => { etat.annuaire = null; fichePersonne(p, [p.section].filter(Boolean)); } },
      bulleGens(p, A, 44), el('div', {}, el('b', {}, [p.prenom, p.nom].filter(Boolean).join(' ')), el('br'), el('span', { className: 'info' }, [p.role, p.societe].filter(Boolean).join(' · ') || p.groupe || ''))))),
    el('p', { className: 'info', style: 'margin:10px 0 0' }, 'Photo ou logo manquant ? Ajoute-le dans Contacts, il apparaîtra partout.'));
}
// Prompt d'une tâche du rétroplanning (« Prompt : » ou « Prompt à coller dans Claude : »), contexte brasserie déplié.
function promptDe(texte) {
  const p = String(texte || '').split(/\n\n/).find((x) => /^Prompt(?: à coller dans Claude)? :\n/.test(x));
  return p ? p.replace(/^Prompt(?: à coller dans Claude)? :\n/, '').trim().replace(/^§\s*/, CTX_BRASSERIE) : '';
}
// Gros boutons en haut d'une tâche : Fait, Supprimer, Lancer dans Claude, Confier à un agent (avec l'état de sa réponse).
// Rien n'est effacé de la base : une tâche faite ou supprimée reste dans l'historique (faite = true) pour les agents, mais sort de « à faire ».

// ---------- Valider une tâche (15/12/2026) ----------
// La tâche reste affichée dans la journée avec ✅. Fenêtre : déposer les documents → copie sur le Mac,
// puis c'est Camille qui choisit de les mettre (ou non) sur le Drive. Bouton « Et après ? » : la suite concrète (physique, administratif).
const DRIVE_DOSSIER = {
  festival: ['OURS EN SCÈNE 2027', 'https://drive.google.com/drive/folders/1rpeYIJV1DwVehAXd9-ODLUOsKvoVXZBv'],
  brasserie: ['Brasserie Caquot pour tous › CAMILLE AUBERT', 'https://drive.google.com/drive/folders/1cvm7GGmKKX3OBHRqatplDVT_E8drFWCC'] };
const espaceDrive = (e) => (['festival', 'oes'].includes(e) ? 'festival' : ['brasserie', 'bc'].includes(e) ? 'brasserie' : null);
const nomEntite = (e) => ({ festival: 'Ours en Scène', brasserie: 'Brasserie Caquot', agence: 'Agence Origin', veilleuse: 'Veilleuse' })[espaceDrive(e) || e] || 'QG';
async function copierSurMac(fichiers, prefixe) {
  const nom = (f) => (prefixe + ' - ' + f.name).replace(/[\/\\:*?"<>|]/g, '-');
  if (window.showDirectoryPicker) { // Chrome / Edge : on choisit une fois le dossier du Mac
    try { if (!etat.dossierMac) etat.dossierMac = await window.showDirectoryPicker({ id: 'qg-documents', mode: 'readwrite' });
      for (const f of fichiers) { const h = await etat.dossierMac.getFileHandle(nom(f), { create: true }); const w = await h.createWritable(); await w.write(f); await w.close(); }
      return 'dans le dossier « ' + etat.dossierMac.name + ' » de ton Mac'; } catch (e) { if (e && e.name === 'AbortError') return null; }
  }
  for (const f of fichiers) { const u = URL.createObjectURL(f); const a = el('a', { href: u, download: nom(f) }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
  return 'dans Téléchargements sur ton Mac';
}
function terminerTache(t, annuler) {
  const titre = titreLong(t.texte), auj = aujourdhui(), dossier = DRIVE_DOSSIER[espaceDrive(t.espace)];
  const prefixe = auj + ' - ' + nomEntite(t.espace) + ' - ' + titreCourt(t.texte, 40).replace(/^\d+ (?:h(?: \d+)?|min) · /, '');
  let fichiers = [], docs = (t.documents || []).slice();
  const corps = el('div', { className: 'pile', style: 'gap:12px' });
  const fermer = (ok) => { voile.remove(); if (!ok && annuler) annuler(); };
  const valider = async () => {
    let { error } = await sb.from('taches').update({ faite: true, faite_le: new Date().toISOString(), faite_par: etat.prenom || null, documents: docs.length ? docs : null }).eq('id', t.id);
    if (error) ({ error } = await sb.from('taches').update({ faite: true }).eq('id', t.id));
    if (error) return alerteErreur(error);
    fermer(true); rendu();
  };
  const suite = () => window.open('https://claude.ai/new?q=' + encodeURIComponent('Je viens de finir cette tâche (' + nomEntite(t.espace) + ') : « ' + titre + ' ».\nDis-moi concrètement ce que je dois faire ENSUITE, étape par étape : les gestes physiques (signer, scanner, ranger l’original, poster…), les démarches administratives (à qui, sur quel site, avec quelles pièces, dans quel délai) et qui prévenir. Termine par une liste de tâches datées que je peux mettre dans mon QG.'), '_blank', 'noopener');
  const etape1 = () => { const input = el('input', { type: 'file', multiple: true, style: 'width:100%' });
    const info = el('p', { className: 'info', style: 'margin:0' });
    input.onchange = () => { fichiers = [...input.files]; info.textContent = fichiers.length ? fichiers.length + ' document(s) : ' + fichiers.map((f) => f.name).join(', ') : ''; };
    corps.replaceChildren(
      el('h3', { style: 'margin:0' }, '✅ Bravo, c’est fait !'),
      el('p', { style: 'margin:0' }, titreCourt(t.texte, 140)),
      el('div', { className: 'q-carte', style: 'margin:0' }, el('b', {}, '📎 Les documents de cette tâche'), el('p', { className: 'info', style: 'margin:4px 0 8px' }, 'Le document final (PDF signé, devis, visuel…). Une copie est enregistrée sur ton Mac.'), input, info),
      el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' },
        el('button', { className: 'btn', type: 'button', onclick: async (e) => { if (!fichiers.length) return valider(); e.target.disabled = true;
          const ou = await copierSurMac(fichiers, prefixe); if (!ou) { e.target.disabled = false; return; }
          docs = docs.concat(fichiers.map((f) => ({ nom: f.name, mac: true, drive: false, le: auj })));
          proprio() && dossier ? etape2(ou) : (await valider()); } }, '💾 Enregistrer sur mon Mac et valider'),
        el('button', { className: 'btn btn-l', type: 'button', onclick: valider }, 'Pas de document, valider'),
        el('button', { className: 'btn btn-l', type: 'button', onclick: suite, title: 'Ouvre Claude : la suite concrète, physique et administrative' }, '▶ Et après ?'),
        el('button', { className: 'btn btn-l', type: 'button', style: 'margin-left:auto', onclick: () => fermer(false) }, 'Annuler'))); };
  const etape2 = (ou) => corps.replaceChildren(
    el('h3', { style: 'margin:0' }, '💾 Copie enregistrée'),
    el('p', { style: 'margin:0' }, fichiers.length + ' document(s) enregistré(s) ' + ou + '.'),
    el('p', { style: 'margin:0' }, el('b', {}, 'Tu les mets aussi sur le Drive ?'), ' C’est toi qui choisis.'),
    el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' },
      el('button', { className: 'btn', type: 'button', onclick: () => { window.open(dossier[1], '_blank', 'noopener'); docs = docs.map((d) => (fichiers.some((f) => f.name === d.nom) ? { ...d, drive: true } : d)); valider(); } }, '☁️ Oui, ouvrir « ' + dossier[0] + ' »'),
      el('button', { className: 'btn btn-l', type: 'button', onclick: valider }, 'Non, seulement sur mon Mac')),
    el('p', { className: 'info', style: 'margin:0' }, 'Le dossier Drive s’ouvre dans un onglet : glisse-y les fichiers depuis ' + (ou.includes('Téléchargements') ? 'Téléchargements' : 'ton dossier') + '.'));
  etape1();
  const voile = el('div', { className: 'voile voile-haut', onclick: (e) => { if (e.target === voile) fermer(false); } }, el('div', { className: 'panneau', role: 'dialog', 'aria-label': 'Valider la tâche', style: 'max-width:560px;width:calc(100% - 32px)' }, corps));
  document.body.append(voile);
}
// Ligne d'une tâche faite, laissée dans la journée avec ✅ (clic sur ✅ : la remettre à faire)
const ligneFaite = (t, ouvrir) => el('div', { className: 'aj-tuile aj-faite', style: '--c:#9CA3AF' },
  el('button', { className: 'aj-case-faite', title: 'Remettre à faire', onclick: async () => { if (!window.confirm('Remettre « ' + titreCourt(t.texte, 60) + ' » dans les choses à faire ?')) return; await sb.from('taches').update({ faite: false, faite_le: null }).eq('id', t.id); rendu(); } }, '✅'),
  el('button', { className: 'aj-corps', onclick: ouvrir }, el('span', { className: 'aj-t' }, titreCourt(t.texte, 64)),
    el('small', {}, 'fait' + (t.faite_le ? ' à ' + new Date(t.faite_le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '') + ((t.documents || []).length ? ' · 📎 ' + t.documents.length + ' doc' + (t.documents.some((d) => d.drive) ? ' · ☁️ Drive' : ' · 💾 Mac') : ''))),
  el('span', { className: 'aj-emo' }, '✅'));
const faitDuJour = (t, jour) => t.faite && !/^🗑/.test(t.texte || '') && (t.faite_le ? new Date(t.faite_le).toLocaleDateString('sv-SE') === jour : t.echeance === jour);

function barreTache(x, espace, getFermer) {
  const marque = '[tâche ' + x.id + ']', titre = titreLong(x.texte), pr = promptDe(x.texte);
  const fin = async (maj) => { const { error } = await sb.from('taches').update(maj).eq('id', x.id); if (error) return alerteErreur(error); getFermer()(); rendu(); window.scrollTo(0, 0); };
  const fait = () => { getFermer()(); terminerTache({ id: x.id, texte: x.texte, espace: espace || x.ent || x.espace, documents: x.documents }); };
  const suppr = () => { if (!window.confirm('Supprimer « ' + titre.slice(0, 80) + ' » de tes choses à faire ?\n(Elle reste dans l’historique pour les agents.)')) return;
    fin({ faite: true, texte: ('🗑 Supprimée le ' + new Date().toLocaleDateString('fr-FR') + ' · ' + x.texte).slice(0, 500) }); };
  const lancer = () => window.open('https://claude.ai/new?q=' + encodeURIComponent((pr || titre) + (pr ? '\n\n(Tâche : ' + titre + ')' : '')), '_blank', 'noopener');
  const etatAgent = el('div', { className: 'info', style: 'margin-top:8px' });
  const majEtat = async () => {
    const motif = '%' + marque.replace(/[%_\\]/g, '\\$&') + '%';
    const { data } = await sb.from('demandes').select('id, statut, reponse, repondu_le').ilike('texte', motif).order('cree_le', { ascending: false }).limit(1);
    const d = (data || [])[0]; if (!d) return etatAgent.replaceChildren();
    if (d.reponse) etatAgent.replaceChildren(el('section', { className: 'q-carte', style: 'margin-top:4px' }, el('h3', { style: 'margin:0 0 6px' }, '🤖 Réponse de l’agent' + (d.repondu_le ? ' · ' + heureCourte(d.repondu_le) : '')), texteRiche(d.reponse)));
    else etatAgent.replaceChildren(el('span', { className: 'pastille', style: 'background:#FFF4E3;color:#8A5A10' }, d.statut === 'en_cours' ? '⏳ L’agent travaille dessus' : '⏳ En file · réponse ' + prochainPassage()));
  };
  majEtat();
  const agent = async (e) => { e.target.disabled = true;
    const id = await demandeAgent('Fais cette tâche de mon QG ' + marque + ' : « ' + titre + ' ».\n' + (pr ? 'Consigne : ' + pr + '\n' : '') + 'Texte complet de la tâche : ' + String(x.texte).slice(0, 1500) + '\nCherche ce qu’il faut dans le QG, le Drive et Gmail. Ne modifie aucun document partagé, n’envoie rien à personne : prépare le travail (brouillon, tableau, texte) pour que je le valide.', espace);
    if (id) majEtat(); else e.target.disabled = false; };
  const gros = 'font-size:16px;padding:12px 18px;border-radius:12px;font-weight:700';
  return el('div', {},
    el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:wrap;margin:4px 0 6px' },
      el('button', { className: 'btn', style: gros, onclick: fait }, '✓ Fait'),
      el('button', { className: 'btn btn-l', style: gros, onclick: lancer, title: 'Ouvre Claude avec le prompt de la tâche déjà écrit' }, '▶ Faire avec Claude'),
      el('button', { className: 'btn btn-danger', style: gros + ';margin-left:auto', onclick: suppr, 'aria-label': 'Supprimer la tâche' }, '🗑')),
    el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap;margin:0 0 6px' },
      el('span', { className: 'info' }, 'Qui s’en occupe :'),
      ...[['camille', 'Camille'], ['meline', 'Méline']].map(([k, l]) => el('button', { className: 'filtre' + ((x.qui || 'camille') === k ? ' actif' : ''), onclick: async () => { await sb.from('taches').update({ qui: k === 'camille' ? null : k }).eq('id', x.id); getFermer()(); rendu(); } }, l)),
      el('button', { className: 'btn btn-l mini', style: 'margin-left:auto', onclick: async () => { if (x.attente) { await sb.from('taches').update({ attente: null }).eq('id', x.id); getFermer()(); return rendu(); } const q = window.prompt('En attente de qui ou de quoi ? (ex. signature d’Antoine)'); if (!q) return; await sb.from('taches').update({ attente: q.slice(0, 120) }).eq('id', x.id); getFermer()(); rendu(); } }, x.attente ? '▶ Reprendre (attendait : ' + x.attente + ')' : '⏳ En attente de…')),
    (x.documents || []).length ? el('p', { className: 'info', style: 'margin:4px 0' }, '📎 Documents : ' + x.documents.map((d) => d.nom + (d.drive ? ' (Mac + Drive)' : ' (Mac)')).join(', ')) : null,
    etatAgent);
}
// Corps d'une tâche du rétroplanning : « Livrable », « Prompt à coller dans Claude » (bouton Copier), « Source ».
function detailTache(texte) {
  const parts = String(texte || '').split(/\n\n/).slice(1); if (!parts.length) return [];
  return parts.map((p) => {
    if (/^Prompt(?: à coller dans Claude)? :\n/.test(p)) return null; // le bouton ▶ Faire avec Claude l'ouvre déjà
    let m;
    m = p.match(/^Livrable : ([\s\S]*)$/); if (m) return el('p', {}, el('b', {}, '🎯 Résultat attendu : '), m[1]);
    m = p.match(/^Source : ([\s\S]*)$/); if (m) return el('p', { className: 'info' }, el('b', {}, '🧭 Source : '), m[1], ' · ', el('a', { href: LIEN_RETRO, target: '_blank', rel: 'noopener', className: 'lien-doc' }, '↗ Ouvrir le rétroplanning 2027'));
    return el('p', { style: 'white-space:pre-wrap' }, p); });
}
function pageCarnetDe(D, titre, surTitre, contenu, pied) {
  etat.carnetDef = Object.assign({ retour: etat.page === 'carnet' ? (etat.carnetDef && etat.carnetDef.retour) || 'accueil' : etat.page, titre, sur: surTitre, contenu, pied }, D);
  etat.page = 'carnet'; rendu(); window.scrollTo(0, 0);
  return () => { const r = etat.carnetDef.retour; transmettreNotes(etat.carnetDef); etat.page = r; };
}
async function pageCarnet() {
  const D = etat.carnetDef; if (!D) { etat.page = 'accueil'; return pageAccueil(); }
  const { data: c } = await sb.from('carnet').select('*').eq('cle', D.cle).maybeSingle();
  const k = kEnt(D.espace), medias = (c && c.medias) || [];
  const ctx = await blocContexte(D);
  const statut = el('span', { className: 'carnet-statut' }, c && c.maj_le ? 'Enregistré · ' + heureCourte(c.maj_le) + (c.par ? ' · par ' + c.par : '') : '');
  let minut;
  const sauver = async (champs) => { statut.textContent = 'Enregistrement…';
    const qui = etat.apercu ? 'Camille' : etat.prenom || 'Camille';
    const { error } = await sb.from('carnet').upsert(Object.assign({ cle: D.cle, titre: D.titre, espace: D.espace || null, maj_le: new Date().toISOString(), par: qui }, champs));
    statut.textContent = error ? '⚠ Pas enregistré' : 'Enregistré ✓ · ' + qui; if (error) alerteErreur(error); };
  const zone = el('textarea', { riche: true, className: 'carnet-notes', placeholder: 'Écris ici ce que tu veux : ce qu’on t’a dit, ce que tu as décidé, une idée, un rappel…\nLes agents le garderont en historique pour cet élément.', oninput: () => { clearTimeout(minut); statut.textContent = '…'; minut = setTimeout(() => sauver({ notes: zone.value }), 700); } }, (c && c.notes) || '');
  const fichier = el('input', { type: 'file', accept: 'image/*,video/*,application/pdf', multiple: true, hidden: true, onchange: async () => {
    const L = [...fichier.files]; if (!L.length) return; statut.textContent = 'Envoi de ' + L.length + ' fichier' + (L.length > 1 ? 's' : '') + '…';
    const ajout = [];
    for (const f of L) { const chemin = 'carnet/' + cleSure(D.cle) + '/' + Date.now() + '-' + f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const { error } = await sb.storage.from('visuels').upload(chemin, f, { contentType: f.type || 'application/octet-stream', upsert: false });
      if (error) { alerteErreur(error); continue; } ajout.push({ chemin, nom: f.name, type: f.type || '', quand: new Date().toISOString() }); }
    await sauver({ notes: zone.value, medias: medias.concat(ajout) }); rendu(); } });
  const urls = {}; if (medias.length) { const { data } = await sb.storage.from('visuels').createSignedUrls(medias.map((m) => m.chemin), 3600); (data || []).forEach((u) => { if (u.signedUrl) urls[u.path] = u.signedUrl; }); }
  const retirer = async (m) => { if (!confirm('Retirer « ' + m.nom + ' » de ce carnet ?')) return; await sb.storage.from('visuels').remove([m.chemin]); await sauver({ notes: zone.value, medias: medias.filter((x) => x.chemin !== m.chemin) }); rendu(); };
  const retour = () => { clearTimeout(minut); const r = D.retour || 'accueil'; (zone.value !== ((c && c.notes) || '') ? sauver({ notes: zone.value }) : Promise.resolve()).then(() => transmettreNotes(D)); etat.page = r; rendu(); window.scrollTo(0, 0); };
  return [el('main', {}, el('div', { className: 'tableau carnet-page' },
    el('div', { className: 'carnet-haut' }, el('button', { className: 'carnet-retour', onclick: retour }, '← Retour'), chip(k), el('span', { className: 'info' }, D.sur || '')),
    el('h1', { className: 'carnet-titre' }, D.titre),
    el('div', { className: 'carnet-contenu' }, D.contenu),
    ctx,
    el('section', { className: 'carnet-feuille' },
      el('div', { className: 'carnet-feuille-tete' }, el('h3', {}, proprio() && !etat.apercu ? '✍️ Notes partagées (toi + Méline)' : '✍️ Notes partagées (avec Camille)'), statut), zone,
      el('div', { className: 'carnet-medias-tete' }, el('h3', {}, '📷 Photos et vidéos'), el('button', { className: 'btn btn-l mini', onclick: () => fichier.click() }, '+ Ajouter'), fichier),
      medias.length ? el('div', { className: 'carnet-medias' }, medias.map((m) => { const u = urls[m.chemin];
        return el('figure', {}, !u ? el('div', { className: 'carnet-media-vide' }, '…') : /^video/.test(m.type) ? el('video', { src: u, controls: true, preload: 'metadata' }) : !/^image/.test(m.type) ? el('a', { href: u, target: '_blank', rel: 'noopener', className: 'carnet-doc' }, el('span', { className: 'carnet-doc-ic' }, /pdf/.test(m.type) ? '📄' : '📎'), el('span', { className: 'carnet-doc-nom' }, m.nom)) : el('a', { href: u, target: '_blank', rel: 'noopener' }, el('img', { src: u, alt: m.nom })),
          el('button', { className: 'carnet-retirer', title: 'Retirer', 'aria-label': 'Retirer ' + m.nom, onclick: () => retirer(m) }, '✕')); }))
        : el('button', { className: 'carnet-depot', onclick: () => fichier.click() }, 'Ajoute des photos, des vidéos ou des PDF (jusqu’à 50 Mo chacun)')),
    D.pied && D.pied.filter(Boolean).length ? el('div', { className: 'carnet-actions' }, D.pied) : null))];
}

/* ---------- questions à poser : à qui, pourquoi, contexte et trace des réponses ---------- */
const STATUT_Q = { a_poser: ['À poser', 'q-s-poser'], posee: ['En attente', 'q-s-attente'], repondue: ['Répondue', 'q-s-ok'], abandonnee: ['Abandonnée', 'q-s-off'] };
const ENT_Q = [['festival', 'Festival'], ['brasserie', 'Brasserie'], ['agence', 'Agence'], ['perso', 'Perso']];
const kEnt = (e) => ENT_FIL[e] || 'perso';
const heureCourte = (x) => { const d = new Date(x); return isNaN(d) ? '' : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d); };
async function majQuestion(q, champs, entree) {
  const historique = (Array.isArray(q.historique) ? q.historique : []).concat([Object.assign({ quand: new Date().toISOString() }, entree)]);
  const { error } = await sb.from('questions').update(Object.assign({}, champs, { historique, maj_le: new Date().toISOString() })).eq('id', q.id);
  if (error) { alerteErreur(error); return false; } return true;
}
async function noterReponse(q, r) {
  const id = await demandeAgent('Camille a obtenu une réponse à une question de son QG (onglet Questions).\nQuestion : « ' + q.texte + ' »' + (q.a_qui ? ' (posée à ' + q.a_qui + ')' : '') + '.\n' +
    (q.contexte ? 'Contexte : ' + String(q.contexte).slice(0, 1500) + '\n' : q.pourquoi ? 'Pourquoi : ' + q.pourquoi + '\n' : '') + 'Réponse obtenue : « ' + r + ' ».\n' +
    'Mets cette réponse à profit pour faire avancer le reste du QG : 1) dis précisément ce qu’elle change (tâches à cocher, à ajouter ou à annuler ; relances à préparer ou à abandonner ; tableaux ou fiches à mettre à jour) ; 2) prépare en brouillon ce qui peut l’être ; 3) retiens l’information utile pour la suite (mémoire des agents, espace ' + (q.espace || 'tous') + '). Rien n’est envoyé ni publié, et tu ne contactes personne.', q.espace);
  if (await majQuestion(q, { statut: 'repondue', reponse: r }, { quoi: 'Réponse notée' + (id ? ' · transmise à un agent pour avancer sur le reste du QG' : ''), demande: id || undefined })) rendu();
}
async function ouvrirQuestion(q) {
  const ids = [q.demande_id, ...(q.historique || []).map((h) => h && h.demande)].filter(Boolean);
  const { data: dems } = ids.length ? await sb.from('demandes').select('id, statut, reponse, repondu_le').in('id', ids) : { data: [] };
  const dem = (id) => (dems || []).find((d) => d.id === id);
  const demCtx = q.demande_id && dem(q.demande_id);
  const derniereRep = [...(q.historique || [])].reverse().find((h) => h && h.demande && /Réponse/.test(h.quoi || ''));
  const suiteAgent = derniereRep && dem(derniereRep.demande);
  const k = kEnt(q.espace), s = STATUT_Q[q.statut] || STATUT_Q.a_poser;
  const etapes = [['a_poser', 'À poser'], ['posee', 'Posée'], ['repondue', 'Répondue']], idx = etapes.findIndex(([e]) => e === q.statut);
  const zone = el('textarea', { rows: 4, placeholder: 'Ce qu’on t’a répondu…', maxLength: 2000 }, q.reponse || '');
  let fermer;
  const agir = async (champs, entree) => { if (await majQuestion(q, champs, entree)) { fermer(); rendu(); } };
  const blocRep = el('div', { className: 'q-repform', hidden: true }, zone,
    el('p', { className: 'info', style: 'margin:0' }, '🤖 Un agent lira ta réponse demain matin pour mettre à jour le reste du QG (tâches, relances, mémoire). Tu valideras ce qu’il propose.'),
    el('button', { className: 'btn', onclick: async () => { const r = zone.value.trim(); if (!r) return zone.focus(); fermer(); await noterReponse(q, r); } }, 'Enregistrer la réponse'));
  const etatAgent = (d) => !d ? null : d.reponse ? texteRiche(d.reponse) : el('p', { className: 'q-attente' }, '⏳ Un agent s’en occupe ' + prochainPassage() + '.');
  const contenu = [
    el('div', { className: 'q-meta' }, chip(k), el('span', { className: 'q-qui' }, el('span', { className: 'q-avatar' }, initiales(q.a_qui)), q.a_qui || 'Personne précise'),
      q.echeance ? el('span', { className: 'q-date' + (q.echeance < aujourdhui() && ['a_poser', 'posee'].includes(q.statut) ? ' retard' : '') }, '📅 ' + dateFr(q.echeance)) : null),
    q.statut === 'abandonnee' ? el('p', { className: 'q-attente' }, 'Question abandonnée.') : el('ol', { className: 'q-etapes' }, etapes.map(([, t], i) => el('li', { className: i < idx ? 'fait' : i === idx ? 'actuel' : '' }, el('span', {}, i < idx ? '✓' : String(i + 1)), t))),
    q.reponse ? el('div', { className: 'q-carte q-carte-rep' }, el('h3', {}, '💬 La réponse'), el('p', {}, avecLiens(q.reponse))) : null,
    suiteAgent || derniereRep ? el('div', { className: 'q-carte q-carte-agent' }, el('h3', {}, '🤖 Ce que l’agent en a fait'), etatAgent(suiteAgent) || el('p', { className: 'info' }, 'Réponse transmise.')) : null,
    blocRep,
    el('div', { className: 'q-carte' }, el('h3', {}, '🧭 Pourquoi cette question'),
      q.pourquoi ? el('p', { className: 'q-pourquoi' }, q.pourquoi) : null,
      q.contexte ? texteRiche(q.contexte) : demCtx ? etatAgent(demCtx) :
        el('div', { className: 'pile', style: 'gap:8px' }, el('p', { className: 'info', style: 'margin:0' }, 'Pas encore de contexte détaillé.'),
          el('button', { className: 'btn btn-l mini', style: 'align-self:flex-start', onclick: async () => { const id = await demandeContexte(q); if (id) { fermer(); rendu(); } } }, '🤖 Demander le contexte à un agent'))),
    el('details', { className: 'q-carte q-hist', open: false }, el('summary', {}, '🕘 Historique · ' + (q.historique || []).length),
      el('ol', { className: 'q-timeline' }, [...(q.historique || [])].reverse().map((h) => el('li', {}, el('b', {}, heureCourte(h.quand)), ' ', h.quoi))))];
  const pied = [
    q.statut === 'a_poser' ? el('button', { className: 'btn', onclick: () => agir({ statut: 'posee' }, { quoi: 'Question posée' + (q.a_qui ? ' à ' + q.a_qui : '') }) }, '✓ Je l’ai posée') : null,
    q.statut !== 'abandonnee' ? el('button', { className: 'btn' + (q.statut === 'a_poser' ? ' btn-l' : ''), onclick: (e) => { blocRep.hidden = false; e.target.hidden = true; zone.focus(); } }, q.statut === 'repondue' ? '✎ Modifier la réponse' : '💬 Noter la réponse') : null,
    ['a_poser', 'posee'].includes(q.statut) ? el('button', { className: 'btn btn-l', onclick: () => agir({ statut: 'abandonnee' }, { quoi: 'Question abandonnée' }) }, 'Plus besoin') : null,
    q.statut !== 'a_poser' ? el('button', { className: 'btn btn-l', onclick: () => agir({ statut: 'a_poser' }, { quoi: 'Remise à poser' }) }, '↺ À reposer') : null];
  contenu.unshift(el('p', { className: 'q-question' }, q.texte));
  fermer = pageCarnetDe({ cle: 'question:' + q.id, espace: q.espace }, (q.icone ? q.icone + ' ' : '') + titreQ(q), s[0] + (q.a_qui ? ' · ' + q.a_qui : ''), contenu, pied);
}
async function demandeContexte(q) {
  const id = await demandeAgent('Contexte d’une question de mon QG (onglet Questions) : « ' + q.texte + ' »' + (q.a_qui ? ', à poser à ' + q.a_qui : '') + (q.pourquoi ? '. Ce que j’ai noté : ' + q.pourquoi : '') + '.\n' +
    'Retrouve d’où vient cette question en cherchant dans le Drive, Notion, Gmail et le QG (tâches, journal, demandes passées), pour que dans 6 mois je comprenne encore pourquoi je la posais. Réponds avec ces titres, chacun sur sa ligne : D’OÙ ÇA VIENT, CE QU’ON SAIT, CE QUE LA RÉPONSE DÉBLOQUE, SOURCES (liens https). Ne contacte personne.', q.espace);
  if (id) await majQuestion(q, { demande_id: id }, { quoi: 'Contexte demandé à un agent', demande: id });
  return id;
}
function nouvelleQuestion(Q) {
  const fTexte = el('textarea', { rows: 2, placeholder: 'La question à poser…', maxLength: 500 });
  const fQui = el('input', { placeholder: 'À qui ?', maxLength: 80, list: 'liste-qui' });
  const fTitre = el('input', { placeholder: 'En 2-3 mots (ex. Accès brasserie)', maxLength: 40 });
  const fPourquoi = el('textarea', { rows: 3, placeholder: 'Pourquoi tu te la poses (ce que tu sais, d’où ça vient)…', maxLength: 1500 });
  const fEnt = el('select', {}, ENT_Q.map(([k, t]) => el('option', { value: k }, t)));
  const fDate = el('input', { type: 'date' });
  let fermer;
  const ajouter = async () => { const t = fTexte.value.trim(); if (!t) return fTexte.focus();
    const { data, error } = await sb.from('questions').insert({ texte: t, titre: fTitre.value.trim() || null, a_qui: fQui.value.trim() || null, pourquoi: fPourquoi.value.trim() || null, espace: fEnt.value, echeance: fDate.value || null, historique: [{ quand: new Date().toISOString(), quoi: 'Question ajoutée' }] }).select('*').single();
    if (error) return alerteErreur(error);
    await demandeContexte(data); fermer(); rendu(); };
  fermer = panneau('Nouvelle question', 'Questions', el('div', { className: 'pile', style: 'gap:12px' },
    el('label', { className: 'q-champ' }, 'Question', fTexte), el('label', { className: 'q-champ' }, 'Titre court', fTitre), el('label', { className: 'q-champ' }, 'À qui', fQui),
    el('div', { className: 'ligne', style: 'gap:10px' }, el('label', { className: 'q-champ', style: 'flex:1' }, 'Entité', fEnt), el('label', { className: 'q-champ', style: 'flex:1' }, 'Pour quand', fDate)),
    el('label', { className: 'q-champ' }, 'Pourquoi', fPourquoi),
    el('datalist', { id: 'liste-qui' }, [...new Set(Q.map((q) => q.a_qui).filter(Boolean))].map((p) => el('option', { value: p }))),
    el('p', { className: 'info', style: 'margin:0' }, '🤖 Un agent complétera le contexte (d’où vient la question, ce qu’on sait, les documents liés).')),
    [el('button', { className: 'btn', onclick: ajouter }, 'Ajouter la question')]);
  fTexte.focus();
}
const titreQ = (q) => q.titre || titreCourt(q.texte, 28);
const couleurNom = (n) => { const P = ['#C0623A', '#B8862F', '#7A5AA8', '#3E8A7A', '#B4486E', '#4A6FA5']; let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return P[h % P.length]; };
async function pageQuestions() {
  const { data, error } = await sb.from('questions').select('*').order('echeance', { nullsFirst: false }).order('cree_le');
  if (error) return pageVide('Questions', 'Les questions n’ont pas pu se charger. Recharge la page.');
  const Q = data || [], auj = aujourdhui(), nb = (s) => Q.filter((q) => q.statut === s).length;
  const fs = etat.filtreQ === 'repondue' || etat.filtreQ === 'toutes' ? etat.filtreQ : 'ouvertes';
  const vis = Q.filter((q) => fs === 'ouvertes' ? ['a_poser', 'posee'].includes(q.statut) : fs === 'repondue' ? q.statut === 'repondue' : true);
  const ENTQ = [['festival', 'Ours en Scène'], ['brasserie', 'Brasserie'], ['agence', 'Agence'], ['perso', 'Perso']];
  const FQ = filtreTri('questions', [['tout', 'Tout', vis.length], ...ENTQ.map(([k, t]) => [k, t, vis.filter((q) => (q.espace || 'perso') === k).length]).filter((x) => x[2]), ['retard', 'En retard', vis.filter((q) => q.echeance && q.echeance < auj).length]],
    [['nombre', 'Plus de questions d’abord'], ['echeance', 'Échéance la plus proche'], ['az', 'Personne A → Z'], ['recent', 'Ajoutées récemment']], '#1B1725');
  const vis2 = vis.filter((q) => FQ.f === 'tout' || (FQ.f === 'retard' ? q.echeance && q.echeance < auj : (q.espace || 'perso') === FQ.f));
  const triQ = (l) => FQ.t === 'recent' ? l.slice().sort((a, b) => String(b.cree_le).localeCompare(String(a.cree_le))) : FQ.t === 'echeance' ? l.slice().sort((a, b) => (a.echeance || '9999').localeCompare(b.echeance || '9999')) : l;
  const cols = {}; triQ(vis2).forEach((q) => { const p = q.a_qui || 'À définir'; (cols[p] = cols[p] || []).push(q); });
  const minEch = (qs) => qs.reduce((m, q) => (q.echeance && q.echeance < m ? q.echeance : m), '9999');
  const triCols = (a, b) => FQ.t === 'az' ? parNom(a[0], b[0]) : FQ.t === 'echeance' ? minEch(a[1]).localeCompare(minEch(b[1])) : FQ.t === 'recent' ? String(b[1][0].cree_le).localeCompare(String(a[1][0].cree_le)) : b[1].length - a[1].length;
  const ICO_S = { posee: '⏳', repondue: '✓', abandonnee: '–' };
  const tuile = (q) => { const k = kEnt(q.espace), retard = q.echeance && q.echeance < auj && ['a_poser', 'posee'].includes(q.statut);
    return el('button', { className: 'qt qt-' + q.statut, style: '--c:' + vif(k), title: q.texte, onclick: () => ouvrirQuestion(q) },
      el('span', { className: 'qt-ico' }, q.icone || '❓'), el('span', { className: 'qt-corps' }, el('span', { className: 'qt-titre' }, titreQ(q)), q.titre ? el('small', { className: 'qt-q' }, q.texte) : null),
      ICO_S[q.statut] ? el('span', { className: 'qt-etat' }, ICO_S[q.statut]) : retard ? el('span', { className: 'qt-retard', title: 'En retard' }) : null); };
  const kpi = (n, t, cl) => el('div', { className: 'qk ' + (cl || '') }, el('b', {}, String(n)), el('span', {}, t));
  return [el('main', {}, el('div', { className: 'tableau q-page' },
    el('div', { className: 'q-tete' }, el('h1', { className: 'bonjour' }, 'Questions'),
      el('div', { className: 'q-seg' }, [['ouvertes', 'En cours'], ['repondue', 'Répondues'], ['toutes', 'Toutes']].map(([k, t]) => el('button', { className: fs === k ? 'actif' : '', onclick: () => { etat.filtreQ = k; rendu(); } }, t))),
      el('button', { className: 'btn q-plus', onclick: () => nouvelleQuestion(Q) }, '+ Question')),
    el('div', { className: 'q-kpis' }, kpi(nb('a_poser'), 'à poser', nb('a_poser') ? 'chaud' : ''), kpi(nb('posee'), 'en attente'), kpi(nb('repondue'), 'répondues', 'ok')),
    FQ.barre,
    Object.keys(cols).length ? el('div', { className: 'qb' }, Object.entries(cols).sort(triCols).map(([p, qs]) =>
      el('section', { className: 'qb-col' },
        el('header', {}, el('span', { className: 'qb-av', style: 'background:' + couleurNom(p) }, initiales(p)),
          el('div', {}, el('b', {}, p.replace(/\s*\(.*\)/, '')), (p.match(/\((.*)\)/) || [])[1] ? el('small', {}, (p.match(/\((.*)\)/) || [])[1]) : null),
          el('span', { className: 'qb-nb' }, String(qs.length))),
        el('div', { className: 'qb-tuiles' }, qs.map(tuile)),
        fs === 'ouvertes' ? el('button', { className: 'qb-rdv', onclick: () => lancerRdv(p) }, '▶ Rendez-vous avec ' + p.replace(/\s*\(.*\)/, '')) : null)))
      : el('div', { className: 'q-vide' }, el('span', {}, fs === 'ouvertes' ? '🎉' : '🗂️'), fs === 'ouvertes' ? 'Aucune question en cours' : 'Rien ici pour l’instant')))];
}

/* ---------- mode rendez-vous : les questions d'une personne, une par une ---------- */
function lancerRdv(qui) { etat.rdvQui = qui || null; etat.rdvI = 0; etat.page = 'rdv'; rendu(); window.scrollTo(0, 0); }
async function pageRdv() {
  const qui = etat.rdvQui;
  const { data } = await sb.from('questions').select('*').in('statut', ['a_poser', 'posee']).order('echeance', { nullsFirst: false }).order('cree_le');
  const L = (data || []).filter((q) => !qui || (q.a_qui || 'À définir') === qui);
  const quitter = el('button', { className: 'carnet-retour', onclick: () => { etat.page = 'questions'; rendu(); window.scrollTo(0, 0); } }, '← Quitter le rendez-vous');
  if (!L.length) return [el('main', {}, el('div', { className: 'tableau carnet-page' }, quitter, el('div', { className: 'q-vide' }, el('span', {}, '🎉'), 'Toutes les questions' + (qui ? ' pour ' + qui.replace(/\s*\(.*\)/, '') : '') + ' sont posées.')))];
  const i = Math.min(Math.max(etat.rdvI || 0, 0), L.length - 1), q = L[i], k = kEnt(q.espace);
  const aller = (n) => { etat.rdvI = n; rendu(); window.scrollTo(0, 0); };
  const zone = el('textarea', { riche: true, className: 'rdv-reponse', placeholder: 'Sa réponse… (clique sur 🎙️ pour la dicter)', maxLength: 2000 });
  const notee = async () => { const r = zone.value.trim(); if (!r) return zone.focus(); await noterReponse(q, r); };
  return [el('main', {}, el('div', { className: 'tableau carnet-page rdv' },
    el('div', { className: 'carnet-haut' }, quitter, qui ? el('span', { className: 'q-qui' }, el('span', { className: 'qb-av', style: 'width:30px;height:30px;font-size:12px;background:' + couleurNom(qui) }, initiales(qui)), qui) : null,
      el('span', { className: 'info', style: 'margin-left:auto' }, 'Question ' + (i + 1) + ' sur ' + L.length)),
    el('div', { className: 'rdv-points' }, L.map((x, j) => el('button', { className: j === i ? 'actuel' : j < i ? 'vu' : '', 'aria-label': 'Question ' + (j + 1), onclick: () => aller(j) }))),
    el('section', { className: 'rdv-carte', style: '--c:' + vif(k) },
      el('div', { className: 'rdv-ico' }, q.icone || '❓'), chip(k), el('h1', {}, q.texte),
      q.pourquoi ? el('p', { className: 'q-pourquoi' }, q.pourquoi) : null,
      q.contexte ? el('details', { className: 'q-carte' }, el('summary', { style: 'cursor:pointer;font-weight:600' }, '🧭 Le contexte'), texteRiche(q.contexte)) : null),
    zone,
    el('div', { className: 'carnet-actions' },
      el('button', { className: 'btn', onclick: notee }, '💬 Réponse notée'),
      el('button', { className: 'btn btn-l', onclick: async () => { if (await majQuestion(q, { statut: 'posee' }, { quoi: 'Question posée' + (q.a_qui ? ' à ' + q.a_qui : '') + ' · réponse plus tard' })) aller(i + 1); } }, '⏳ Réponse plus tard'),
      el('button', { className: 'btn btn-l', onclick: () => aller(i + 1 < L.length ? i + 1 : 0) }, 'Passer →'),
      i > 0 ? el('button', { className: 'btn btn-l', onclick: () => aller(i - 1) }, '← Précédente') : null)))];
}
async function blocQuestionsJour() {
  const { data } = await sb.from('questions').select('a_qui, espace, echeance, statut').in('statut', ['a_poser', 'posee']);
  const lim = ajouterJours(7), L = (data || []).filter((q) => !q.echeance || q.echeance <= lim);
  if (!L.length) return null;
  const P = {}; L.forEach((q) => { const p = q.a_qui || 'À définir'; (P[p] = P[p] || []).push(q); });
  const proche = L.map((q) => q.echeance).filter(Boolean).sort()[0];
  const quand = !proche || proche <= aujourdhui() ? 'aujourd’hui' : proche === ajouterJours(1) ? 'demain' : jourFr(proche).toLowerCase().replace(/^(\S+)/, '$1');
  return el('section', { className: 'qj' },
    el('div', { className: 'qj-tete' }, el('h3', {}, '❓ Questions à poser · ' + quand), el('button', { className: 'va-lire', onclick: () => { etat.page = 'questions'; rendu(); } }, 'Tout voir →')),
    el('div', { className: 'qj-personnes' }, Object.entries(P).sort((a, b) => b[1].length - a[1].length).map(([p, qs]) =>
      el('button', { className: 'qj-p', onclick: () => lancerRdv(p) }, el('span', { className: 'qb-av', style: 'background:' + couleurNom(p) }, initiales(p)),
        el('span', { className: 'qj-nom' }, p.replace(/\s*\(.*\)/, ''), el('small', {}, qs.length + ' question' + (qs.length > 1 ? 's' : ''))), el('span', { className: 'qj-go' }, '▶')))));
}
async function blocQuestionsPersonne(v) {
  const cles = [v.prenom, (v.nom || '').split(/\s+/)[0]].filter((x) => x && x.length > 2).map((x) => x.toLowerCase());
  if (!cles.length) return null;
  const { data } = await sb.from('questions').select('*').order('maj_le', { ascending: false });
  const L = (data || []).filter((q) => q.a_qui && cles.some((c) => q.a_qui.toLowerCase().includes(c)));
  if (!L.length) return null;
  const ouv = L.filter((q) => ['a_poser', 'posee'].includes(q.statut)), rep = L.filter((q) => q.statut === 'repondue');
  return el('div', { className: 'q-carte' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('h3', {}, '❓ Questions · ' + ouv.length + ' en cours'),
      ouv.length ? el('button', { type: 'button', className: 'btn mini', onclick: () => { document.querySelectorAll('.voile').forEach((x) => x.remove()); lancerRdv(ouv[0].a_qui); } }, '▶ Rendez-vous') : null),
    el('div', { className: 'pile', style: 'gap:6px' }, [...ouv, ...rep.slice(0, 5)].map((q) => el('button', { type: 'button', className: 'qt qt-' + q.statut, style: '--c:' + vif(kEnt(q.espace)), onclick: () => { document.querySelectorAll('.voile').forEach((x) => x.remove()); ouvrirQuestion(q); } },
      el('span', { className: 'qt-ico' }, q.icone || '❓'), el('span', { className: 'qt-corps' }, el('span', { className: 'qt-titre' }, titreQ(q)), q.reponse ? el('small', { className: 'qt-q' }, '💬 ' + q.reponse) : null)))));
}

/* ---------- journal : tout ce qui s'ajoute dans le QG, dans l'ordre ---------- */
async function chargerFil(jours = 14) {
  const depuis = new Date(Date.now() - jours * 86400000).toISOString();
  const sur = async (q) => { try { const { data, error } = await q; return error ? [] : (data || []); } catch (e) { return []; } };
  const [taches, fiches, dem, demR, mem, notes, questions] = await Promise.all([
    sur(sb.from('taches').select('texte, espace, cree_le, faite').is('detail', null).gte('cree_le', depuis)),
    sur(sb.from('fiches').select('nom, espace, cree_le, maj_le').gte('maj_le', depuis)),
    sur(sb.from('demandes').select('texte, espace, cree_le').gte('cree_le', depuis)),
    sur(sb.from('demandes').select('texte, espace, statut, repondu_le, reponse').gte('repondu_le', depuis)),
    sur(sb.from('memoire_agents').select('texte, espace, rubrique, cree_le, source').gte('cree_le', depuis)),
    sur(sb.from('notes').select('texte, type, cree_le, fiches(nom, espace)').gte('cree_le', depuis)),
    sur(sb.from('questions').select('texte, a_qui, espace, historique, reponse').gte('maj_le', depuis))]);
  const court = (t, n = 110) => { t = String(t || '').split('\n')[0].trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
  const ev = [];
  taches.forEach((t) => ev.push({ q: t.cree_le, qui: 'qg', type: 'Tâche', texte: court(t.texte), long: t.texte, ent: t.espace }));
  fiches.forEach((f) => { if (f.cree_le >= depuis) ev.push({ q: f.cree_le, qui: 'qg', type: 'Fiche créée', texte: f.nom, ent: f.espace });
    if (f.maj_le && f.cree_le && new Date(f.maj_le) - new Date(f.cree_le) > 60000) ev.push({ q: f.maj_le, qui: 'qg', type: 'Fiche modifiée', texte: f.nom, ent: f.espace }); });
  dem.forEach((d) => ev.push({ q: d.cree_le, qui: 'agent', type: 'Demande aux agents', texte: court(d.texte), ent: d.espace, page: 'claude' }));
  demR.forEach((d) => ev.push({ q: d.repondu_le, qui: 'agent', type: d.statut === 'a_valider' ? 'À valider' : 'Réponse d’agent', texte: court(d.texte), long: d.reponse || d.texte, ent: d.espace, page: d.statut === 'a_valider' ? 'valider' : 'claude' }));
  mem.forEach((m) => ev.push({ q: m.cree_le, qui: 'agent', type: m.source === 'agent' ? 'Agent a retenu' : 'Consigne agents', texte: court(m.texte), ent: m.espace }));
  notes.forEach((n) => ev.push({ q: n.cree_le, qui: 'qg', type: 'Échange noté', texte: ((n.fiches && n.fiches.nom) ? n.fiches.nom + ' · ' : '') + court(n.texte), ent: n.fiches && n.fiches.espace }));
  const grpQ = {}; questions.forEach((q) => (Array.isArray(q.historique) ? q.historique : []).forEach((h) => { if (!h || !h.quand || h.quand < depuis) return;
    const cle = (h.quoi || '') + '|' + String(h.quand).slice(0, 16); (grpQ[cle] = grpQ[cle] || []).push({ q, h }); }));
  Object.values(grpQ).forEach((L) => { const { h } = L[0], rep = /Réponse/.test(h.quoi || ''), quoi = String(h.quoi || '').split(' · ')[0];
    ev.push({ q: h.quand, qui: 'qg', type: rep ? 'Réponse obtenue' : L.length > 1 ? L.length + ' questions' : 'Question', ent: L[0].q.espace, page: 'questions',
      texte: L.length > 1 ? quoi + ' : ' + [...new Set(L.map((x) => (x.q.a_qui || '').replace(/\s*\(.*\)/, '')).filter(Boolean))].join(', ') : court(L[0].q.texte),
      long: L.map((x) => '- ' + x.q.texte + (x.q.a_qui ? ' (à ' + x.q.a_qui + ')' : '') + (rep && x.q.reponse ? '\n  Réponse : ' + x.q.reponse : '')).join('\n') }); });
  const J = (etat.releves && etat.releves.journal && etat.releves.journal.items) || [];
  J.forEach((x) => { if (x && x.quand && x.quand >= depuis) ev.push({ q: x.quand, qui: 'auto', type: x.tache || 'Tâche automatique', texte: court(x.resultat, 160), long: String(x.resultat || ''), etat: x.etat }); });
  return ev.filter((x) => x.q).sort((a, b) => String(b.q).localeCompare(String(a.q)));
}
const VIF = { oes: '#CF3F66', bc: '#D99A12', ao: '#6A1838', ve: '#7C5CFF', cn: '#F07C1A', perso: '#3E9B5B', auto: '#64748B' };
const LETTRE = { oes: 'F', bc: 'B', ao: 'A', ve: 'V', cn: 'C', perso: 'P', auto: '⚙' };
const vif = (k) => VIF[k] || VIF.perso;
const badgeEnt = (k, titre) => el('span', { className: 'badge-ent', style: 'background:' + vif(k), title: titre || '' }, LETTRE[k] || '•');
const ENT_FIL = { festival: 'oes', brasserie: 'bc', agence: 'ao', clients: 'ao', veilleuse: 've', oes: 'oes', bc: 'bc', ao: 'ao', ve: 've' };
const QUI_FIL = { qg: ['📝', 'Ajouté dans le QG'], agent: ['🤖', 'Agents'], auto: ['⏰', 'Tâche automatique'] };
const entFil = (x) => ENT_FIL[x.ent] || (x.qui === 'auto' ? 'auto' : 'perso');
const NOM_ENT = { oes: 'Festival', bc: 'Brasserie', ao: 'Agence', ve: 'Veilleuse', perso: 'Perso', auto: 'Automatique' };
const COUL_ENT = (k) => vif(k);
function titreCourt(t, n = 60) { t = String(t || '').split('\n')[0].replace(/^Passation Livie · /, '').replace(/^Agent [^·]+· /, '').trim();
  const c = t.split(/(?<=[.!?])\s|\s·\s|\s:\s|\s—\s/)[0]; t = c.length >= 12 ? c : t; return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; }
// Explication en clair des tâches automatiques (le texte brut de l'agent reste en « détail technique »)
const TACHES_AUTO = {
  'Relevé du site et des réseaux': 'Chaque jour, récupère les chiffres de ton site, de tes réseaux, de tes devis et de tes avis Google.',
  'Copie des relevés et finances': 'Recopie ces chiffres dans le QG pour tes graphiques.',
  'Demandes depuis l\'appli': 'Fait travailler les agents sur les demandes envoyées depuis le QG.',
  'Alertes': 'Vérifie que tout marche et te prévient s’il y a un souci.',
  'Posts Agence Origin': 'Prépare les posts de l’agence.',
  'Tri du matin': 'Chaque matin, fait le point sur ta journée.',
  'Bilan du lundi': 'Chaque lundi, fait le bilan de la semaine.' };
const NOMS_CLAIRS = [[/admin(istration)? du site/i, 'l’admin de ton site agence-origin.fr'], [/search console|\bSC\b/i, 'Google Search Console (stats Google du site)'], [/veilleuse/i, 'l’admin de Veilleuse'], [/notion/i, 'Notion'], [/supabase/i, 'Supabase (la base du QG)'], [/meta|facebook|instagram/i, 'Meta (Facebook/Instagram)'], [/abby/i, 'Abby'], [/gmail/i, 'Gmail'], [/drive/i, 'Google Drive']];
function expliquerAuto(x) {
  const t = String(x.long || x.texte || ''), aFaire = [];
  const reco = [...t.matchAll(/(?:reconnexion|connexion)[^.;\n]*?(?:nécessaire|à refaire|demandée)[^.;\n]*/gi)].map((m) => m[0]).join(' ');
  const services = NOMS_CLAIRS.filter(([re]) => re.test(reco)).map(([, n]) => n).filter((n) => !/Veilleuse/.test(n)); // Veilleuse n'est pas prioritaire : jamais signalée
  if (services.length) aFaire.push('Te reconnecter à : ' + services.join(', ') + '.');
  else if (reco.replace(/(l.)?admin(istration)?\s+(de\s+)?veilleuse|veilleuse|reconnexion|connexion|nécessaire|à refaire|demandée|\bet\b|[\s,;:()]/gi, '').length > 2) aFaire.push('Une connexion est à refaire (voir le détail technique).');
  if (/non mis à jour|pas mis à jour|en attente/i.test(t) && !aFaire.length) aFaire.push('Une mise à jour n’a pas pu se faire : regarde le détail technique.');
  const val = (t.match(/(\d+)\s+demandes?[^.]*?à valider/i) || [])[1];
  if (val) aFaire.push(val + ' réponse' + (val > 1 ? 's' : '') + ' à valider dans « À valider ».');
  return { role: TACHES_AUTO[x.type] || 'Tâche automatique.', ok: x.etat !== 'probleme' && !services.length, aFaire };
}
function detailFil(x) {
  if (x.qui !== 'auto') return [el('div', { className: 'journal-texte' }, avecLiens(x.long || x.texte))];
  const e = expliquerAuto(x);
  return [el('p', { className: 'expl-role' }, e.role),
    el('p', { className: 'expl-etat ' + (e.ok ? 'ok' : 'pb') }, e.ok ? '✓ Fait, tout va bien.' : '⚠ Fait en partie : il y a un souci.'),
    e.aFaire.length ? el('div', { className: 'expl-afaire' }, el('b', {}, '👉 À faire pour toi'), el('ul', {}, e.aFaire.map((a) => el('li', {}, a)))) : el('p', { className: 'info', style: 'margin:0' }, 'Rien à faire pour toi.'),
    el('details', { className: 'expl-tech' }, el('summary', {}, 'Détail technique'), el('div', { className: 'journal-texte' }, avecLiens(x.long || x.texte)))];
}
function ligneFil(x, avecJour) {
  const d = new Date(x.q), h = isNaN(d) ? '' : new Intl.DateTimeFormat('fr-FR', avecJour ? { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' }).format(d);
  const k = entFil(x), pb = x.etat === 'probleme';
  return el('details', { className: 'fil-ligne' },
    el('summary', {}, el('span', { className: 'fil-heure' }, h), badgeEnt(k, NOM_ENT[k]),
      el('span', { className: 'fil-ico', title: QUI_FIL[x.qui][1] }, QUI_FIL[x.qui][0]),
      el('span', { className: 'fil-titre' }, el('b', {}, x.type), ' ', x.qui === 'auto' ? '' : titreCourt(x.texte, 55)),
      pb ? el('span', { className: 'pastille', style: 'background:#FDECEC;color:#B42318' }, '⚠ à regarder') : null),
    el('div', { className: 'fil-detail' }, ...detailFil(x),
      x.page ? el('button', { className: 'btn btn-l mini', onclick: () => { etat.page = x.page; rendu(); window.scrollTo(0, 0); } }, x.page === 'valider' ? 'Aller valider →' : 'Ouvrir →') : null));
}
function compteParEnt(ev) { const c = {}; ev.forEach((x) => { const k = entFil(x); c[k] = (c[k] || 0) + 1; }); return c; }
function pastillesEnt(c, onclick, actif) {
  return el('div', { className: 'ent-pastilles' }, ['oes', 'bc', 'ao', 've', 'perso', 'auto'].filter((k) => c[k]).map((k) =>
    el('button', { className: 'ent-pastille' + (actif === k ? ' actif' : ''), style: '--c:' + COUL_ENT(k), onclick: onclick ? () => onclick(k) : null }, badgeEnt(k), NOM_ENT[k], el('b', {}, String(c[k])))));
}
function blocNouveautes(ev) {
  const hier = ajouterJours(-1), recents = ev.filter((x) => String(x.q).slice(0, 10) >= hier);
  const voir = (k) => { etat.page = 'journal'; etat.filtreEntFil = k || 'tout'; rendu(); window.scrollTo(0, 0); };
  return el('section', { className: 'bloc blanc carte-maquette', id: 'nouveautes' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:baseline' }, el('h3', { className: 'titre-maquette' }, 'Depuis hier'),
      el('button', { className: 'lien-plus', style: 'margin:0', onclick: () => voir() }, 'journal →')),
    recents.length ? pastillesEnt(compteParEnt(recents), voir) : el('p', { className: 'info' }, 'Rien de nouveau.'));
}
function ouvrirFil(x) {
  const k = entFil(x), d = new Date(x.q);
  const fermer = pageCarnetDe({ cle: 'journal:' + cleSure((x.type || '') + '_' + String(x.q || '').slice(0, 19)), espace: ({ oes: 'festival', bc: 'brasserie', ao: 'agence', ve: 'veilleuse' })[k] || null }, x.qui === 'auto' ? x.type : titreLong(x.texte) || x.type, QUI_FIL[x.qui][0] + ' ' + x.type + ' · ' + NOM_ENT[k] + (isNaN(d) ? '' : ' · ' + heureCourte(x.q)),
    el('div', { className: 'pile', style: 'gap:12px' }, x.qui === 'auto' ? detailFil(x) : texteRiche(x.long || x.texte)),
    x.page ? [el('button', { className: 'btn', onclick: () => { fermer(); etat.page = x.page; rendu(); window.scrollTo(0, 0); } }, x.page === 'valider' ? 'Aller valider →' : 'Ouvrir la page →')] : null);
}
async function pageJournal() {
  await chargerReleves();
  const ev = await chargerFil(30), fe = etat.filtreEntFil || 'tout';
  const fqui = etat.filtreQuiFil || '';
  const vis = ev.filter((x) => (fe === 'tout' || entFil(x) === fe) && (!fqui || (fqui === 'pb' ? x.qui === 'auto' && !expliquerAuto(x).ok : x.qui === fqui)));
  const auj = aujourdhui(), jour = (q) => { const d = new Date(q); return isNaN(d) ? '?' : d.toLocaleDateString('fr-CA'); };
  // dernier passage de chaque tâche automatique : s'il a un souci, il remonte en haut
  const derniers = {}; ev.filter((x) => x.qui === 'auto').forEach((x) => { if (!derniers[x.type]) derniers[x.type] = x; });
  const soucis = Object.values(derniers).filter((x) => !expliquerAuto(x).ok);
  const dAuj = ev.filter((x) => jour(x.q) === auj);
  const compte = (qui) => dAuj.filter((x) => x.qui === qui).length;
  const parJour = {}; vis.forEach((x) => (parJour[jour(x.q)] = parJour[jour(x.q)] || []).push(x));
  const heure = (q) => { const d = new Date(q); return isNaN(d) ? '' : new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(d); };
  const EMO = (x) => x.qui === 'agent' ? (x.type === 'À valider' ? '🟠' : x.type === 'Demande aux agents' ? '📨' : /retenu|Consigne/.test(x.type) ? '🧠' : '🤖')
    : /Réponse obtenue/.test(x.type) ? '💡' : /question/i.test(x.type) ? '❓' : x.type === 'Fiche créée' ? '🆕' : x.type === 'Fiche modifiée' ? '✏️' : x.type === 'Échange noté' ? '💬' : x.type === 'Tâche' ? '✅' : '📝';
  const ligne = (x) => { const k = entFil(x), titre = /^\d+ questions$/.test(x.type) ? x.type + ' ajoutées' : titreCourt(x.texte, 48);
    return el('button', { className: 'jr-tuile', style: '--c:' + vif(k), title: x.type + ' · ' + (x.texte || ''), onclick: () => ouvrirFil(x) },
      el('span', { className: 'jr-emo' }, EMO(x)), el('span', { className: 'jr-t' }, titre), el('span', { className: 'jr-h' }, heure(x.q))); };
  const blocAuto = (its) => { const vus = {}; its.forEach((x) => { if (!vus[x.type]) vus[x.type] = x; });
    return el('div', { className: 'jr-auto' }, el('span', { className: 'jr-auto-titre' }, '⏰'),
      el('div', { className: 'jr-auto-puces' }, Object.values(vus).map((x) => { const ok = expliquerAuto(x).ok;
        return el('button', { className: 'jr-puce ' + (ok ? 'ok' : 'pb'), onclick: () => ouvrirFil(x), title: TACHES_AUTO[x.type] || '' }, (ok ? '✓ ' : '⚠ ') + x.type); }))); };
  const nomJour = (d) => d === auj ? 'Aujourd’hui' : d === ajouterJours(-1) ? 'Hier' : jourFr(d);
  return [el('main', {}, el('div', { className: 'tableau' },
    el('h1', { className: 'bonjour' }, 'Journal'),
    el('div', { className: 'jr-chiffres' },
      [['qg', '📝', 'par toi', compte('qg')], ['agent', '🤖', 'agents', compte('agent')], ['auto', '⏰', 'automatique', compte('auto')]].map(([q, i, t, n]) =>
        el('button', { className: 'jr-chiffre' + (fqui === q ? ' actif' : ''), title: 'Afficher seulement : ' + t, onclick: () => { etat.filtreQuiFil = fqui === q ? '' : q; rendu(); } }, el('span', { className: 'jr-ico' }, i), el('b', {}, String(n)), el('span', {}, t))),
      el('button', { className: 'jr-chiffre' + (soucis.length ? ' pb' : ' ok') + (fqui === 'pb' ? ' actif' : ''), onclick: () => { if (soucis.length === 1) return ouvrirFil(soucis[0]); etat.filtreQuiFil = fqui === 'pb' ? '' : 'pb'; rendu(); } }, el('span', { className: 'jr-ico' }, soucis.length ? '⚠' : '✓'), el('b', {}, String(soucis.length)), el('span', {}, soucis.length ? 'à regarder' : 'tout va bien'))),
    fqui ? el('button', { className: 'q-filtre-qui jr-filtre', onclick: () => { etat.filtreQuiFil = ''; rendu(); } }, 'Filtre : ' + ({ qg: 'par toi', agent: 'agents', auto: 'automatique', pb: 'à regarder' })[fqui] + ' ✕') : null,
    soucis.length ? el('div', { className: 'jr-soucis' }, soucis.map((x) => el('button', { className: 'jr-puce pb', onclick: () => ouvrirFil(x) }, '⚠ ' + x.type))) : null,
    el('div', { className: 'q-onglets' },
      el('button', { className: fe === 'tout' ? 'actif' : '', onclick: () => { etat.filtreEntFil = 'tout'; rendu(); } }, 'Tout', el('span', {}, String(ev.length))),
      Object.entries(compteParEnt(ev)).sort((a, b) => b[1] - a[1]).map(([k, n]) => el('button', { className: fe === k ? 'actif' : '', style: '--c:' + vif(k), onclick: () => { etat.filtreEntFil = fe === k ? 'tout' : k; rendu(); } }, el('i', { className: 'jr-dot' }), NOM_ENT[k] || k, el('span', {}, String(n))))),
    Object.keys(parJour).length ? Object.entries(parJour).map(([d, its]) => { const autres = its.filter((x) => x.qui !== 'auto'), autos = its.filter((x) => x.qui === 'auto');
      return el('section', { className: 'jr-jour' },
        el('h3', {}, nomJour(d)),
        autres.length ? el('div', { className: 'jr-grille' }, autres.map(ligne)) : null, autos.length ? blocAuto(autos) : null); })
      : el('p', { className: 'vide' }, 'Rien pour l’instant.')))];
}

function blocTri(T, auj) {
  if (!T || !Array.isArray(T.lignes) || !T.lignes.length) return null;
  const ICO = { agenda: '📅', festival: '🎤', brasserie: '🍺', agence: '📷', story: '📱', reunion: '🗣️', echeance: '⏳', veille: '🔎', info: '•' };
  const ENTT = { festival: 'oes', brasserie: 'bc', agence: 'ao' };
  const vieux = T.date && T.date !== auj;
  return el('section', { className: 'bloc blanc carte-maquette tri-matin', id: 'tri-matin' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:baseline' },
      el('h3', { className: 'titre-maquette' }, 'Tri du matin'),
      el('span', { className: 'info' }, (vieux ? 'du ' + dateCourte(T.date) : 'ce matin') + (T.jfestival != null ? ' · J-' + T.jfestival + ' avant le festival' : ''))),
    el('div', { className: 'pile', style: 'gap:10px' }, T.lignes.slice(0, 9).map((l) => el('div', { className: 'tri-ligne' + (l.type === 'festival' || l.type === 'brasserie' || l.type === 'agence' ? ' point-cle' : '') },
      el('span', { className: 'tri-ico' }, ICO[l.type] || '•'),
      el('div', { style: 'flex:1;min-width:0' }, l.titre ? el('b', {}, l.titre + ' ') : null, el('span', {}, avecLiens(l.texte || '')),
        l.action ? el('div', { className: 'tri-action' }, '→ ' + l.action) : null,
        l.lien && /^https:\/\//.test(l.lien) ? el('a', { className: 'lien', href: l.lien, target: '_blank', rel: 'noopener' }, ' Voir') : null),
      ENTT[l.type] ? chip(ENTT[l.type]) : null))));
}

function blocJournal(J) {
  const items = (J && Array.isArray(J.items)) ? J.items : [];
  if (!items.length) return null;
  const derniers = {}; items.forEach((x) => { if (x && x.tache && !derniers[x.tache]) derniers[x.tache] = x; });
  const lignes = Object.values(derniers).sort((a, b) => String(b.quand).localeCompare(String(a.quand)));
  const heure = (q) => { const d = new Date(q); return isNaN(d) ? '' : new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d); };
  const ok = (x) => x.etat === 'probleme' ? el('span', { className: 'pastille', style: 'background:#FDECEC;color:#B42318' }, 'À regarder') : x.etat === 'rien' ? el('span', { className: 'pastille', style: 'background:#F3F4F6;color:#6B7280' }, 'Rien à signaler') : el('span', { className: 'pastille', style: 'background:#F6E1EA;color:#8A2F55' }, 'Fait');
  return bloc('Ce que tes tâches automatiques ont fait', items.length + ' passages', tableauNotion([['Tâche'], ['Quand'], ['État'], ['Résultat']], lignes.map((x) => {
    const hist = items.filter((y) => y.tache === x.tache).slice(0, 8);
    return { cellules: [el('b', {}, x.tache), heure(x.quand), ok(x), el('span', { className: 'journal-resume' }, String(x.resultat || '').split('\n')[0])],
      detail: el('div', { className: 'pile', style: 'gap:10px' }, hist.map((y) => el('div', {}, el('div', { className: 'info' }, heure(y.quand)), el('div', { className: 'journal-texte' }, avecLiens(String(y.resultat || '')))))) };
  }), 'Aucun passage enregistré pour l’instant.'));
}

function blocActions(acts, semaine) {
  if (!acts.length) return null;
  const EV = etat.etatValider || {};
  const cle = (t) => 'bilan:' + semaine + ':' + String(t).slice(0, 60);
  const marquer = async (t, v) => { const { data } = await sb.from('qg_contenu').select('etat').eq('cle', 'valider').maybeSingle(); const E = Object.assign({}, (data && data.etat) || {}); if (v) E[cle(t)] = v; else delete E[cle(t)]; await majEtatQG('valider', E); rendu(); };
  const visibles = acts.filter((t) => EV[cle(t)] !== 'suppr'), masquees = acts.length - visibles.length;
  return bloc('Actions conseillées', visibles.filter((t) => EV[cle(t)] !== 'fait').length + ' à faire', el('div', { className: 'pile', style: 'gap:8px' },
    visibles.map((t, i) => { const fait = EV[cle(t)] === 'fait';
      return el('div', { className: 'tri-ligne point-cle' + (fait ? ' action-faite' : '') }, el('span', { className: 'num-action' }, fait ? '✓' : String(i + 1)), el('span', { style: 'flex:1' }, t),
        el('button', { className: 'btn btn-l mini', title: fait ? 'Remettre à faire' : 'Marquer comme fait', onclick: () => marquer(t, fait ? null : 'fait') }, fait ? '↺' : '✓ Fait'),
        el('button', { className: 'btn btn-l mini', title: 'Supprimer cette action', 'aria-label': 'Supprimer cette action', onclick: () => marquer(t, 'suppr') }, '✕')); }),
    masquees ? el('button', { className: 'lien', style: 'background:none;border:0;cursor:pointer;font:inherit;font-size:13px;align-self:flex-start;color:#8A5A3C', onclick: async () => { for (const t of acts) if (EV[cle(t)] === 'suppr') delete EV[cle(t)]; await majEtatQG('valider', Object.assign({}, EV)); rendu(); } }, 'Réafficher ' + masquees + ' action' + (masquees > 1 ? 's' : '') + ' supprimée' + (masquees > 1 ? 's' : '')) : null));
}

function blocBilan(B, auj) {
  const liste = Array.isArray(B) ? B : Array.isArray(B && B.instantanes) ? B.instantanes : [];
  const tri = liste.filter((x) => x && (x.message || x.meta)).sort((a, b) => (a.semaine < b.semaine ? -1 : 1));
  const d = tri[tri.length - 1], avant = tri[tri.length - 2];
  if (!d) return null;
  if (auj && d.semaine && (new Date(auj) - new Date(d.semaine)) / 86400000 > 6) return null;
  const RS = { ig: 'Instagram', fb: 'Facebook', li: 'LinkedIn', tt: 'TikTok' };
  const C = (d.meta && d.meta.comptes) || {};
  const lignes = [];
  Object.entries(C).forEach(([k, c]) => ['ig', 'fb', 'li', 'tt'].forEach((r) => { const x = c[r]; if (!x) return; const nom = (c.nom || k).replace(/\s*\(.*\)$/, '');
    lignes.push({ nom, r, vues: nbStat(x.vues), evol: nbStat(x.evol), gain: nbStat(x.abonnes), perdus: nbStat(x.perdus), texteVues: x.vues }); }));
  // 1. évolution des vues (diverging)
  const evo = lignes.filter((l) => l.evol != null).sort((a, b) => b.evol - a.evol);
  const mxE = Math.max(1, ...evo.map((l) => Math.min(300, Math.abs(l.evol))));
  const grEvo = evo.length ? el('div', { className: 'pile', style: 'gap:6px' }, evo.map((l) => { const w = Math.round(Math.min(300, Math.abs(l.evol)) / mxE * 100);
    return el('div', { className: 'div-ligne' }, el('span', { className: 'div-nom' }, l.nom + ' · ' + RS[l.r]),
      el('div', { className: 'div-axe' }, el('div', { className: 'div-g' }, l.evol < 0 ? el('i', { className: 'baisse', style: 'width:' + w + '%' }) : null), el('div', { className: 'div-d' }, l.evol >= 0 ? el('i', { className: 'hausse', style: 'width:' + w + '%' }) : null)),
      el('b', { className: 'div-val ' + (l.evol < 0 ? 'baisse' : 'hausse') }, (l.evol > 0 ? '+' : '') + l.evol + ' %')); })) : el('p', { className: 'info' }, 'Pas encore d’évolution relevée.');
  // 2. vues par compte
  const vues = lignes.filter((l) => l.vues).sort((a, b) => b.vues - a.vues).slice(0, 10);
  const mxV = Math.max(1, ...vues.map((l) => l.vues));
  const grVues = el('div', { className: 'pile', style: 'gap:6px' }, vues.map((l) => el('div', { className: 'barre-h compacte' }, el('span', {}, l.nom + ' · ' + RS[l.r]), el('div', {}, el('i', { style: 'width:' + Math.max(2, Math.round(l.vues / mxV * 100)) + '%;background:#B4536F' })), el('b', {}, l.texteVues))));
  // 3. tuiles devis, avis, Google
  const co = (d.abby && d.abby.compteurs) || {}, sg = +co.signes || 0, rf = +co.refuses || 0, at = +co.attente || 0, dec = sg + rf;
  const relancer = ((d.abby && d.abby.devis) || []).filter((x) => x.statut === 'Envoyé' && x.fin && (new Date(x.fin) - new Date(d.semaine)) / 86400000 <= 7).map((x) => x.num);
  const G = d.google || {}, av = G.avis || {}, sc = G.sc || {};
  const comp = (cle, f) => { if (!avant) return null; const v1 = f(d), v0 = f(avant); if (v1 == null || v0 == null || v1 === v0) return null; return el('span', { className: 'evo ' + (v1 > v0 ? 'hausse' : 'baisse') }, (v1 > v0 ? '▲ ' : '▼ ') + Math.abs(Math.round((v1 - v0) * 10) / 10)); };
  const tuiles = el('section', { className: 'stats-esp' },
    carteStat('Devis signés', el('span', { style: 'font-size:14px' }, sg + ' sur ' + dec + ' tranchés'), { anneau: anneau(dec ? sg / dec : 0, '#B4536F', '#F4DEE4', (dec ? Math.round(sg / dec * 100) : 0) + ' %', 80) }),
    carteStat('Devis en attente', el('div', {}, el('b', { className: 'gros-chiffre' }, String(at)), el('div', { style: 'font-size:13px;color:#8A2A12;font-weight:500' }, relancer.length ? 'à relancer : ' + relancer.join(', ') : 'rien à relancer cette semaine')), { accent: '#B4486E' }),
    carteStat('Avis Google', el('div', { className: 'pile', style: 'gap:6px;margin-top:6px' }, Object.values(av).map((x) => el('div', { className: 'ligne', style: 'gap:8px;justify-content:space-between' }, el('span', {}, x.nom), el('b', {}, '★ ' + x.note), el('span', { className: 'info' }, x.n + ' avis')))), { accent: '#B8862F' }),
    carteStat('Google · clics (28 j)', el('div', { className: 'pile', style: 'gap:6px;margin-top:6px' }, Object.values(sc).map((x) => el('div', { className: 'ligne', style: 'gap:8px;justify-content:space-between' }, el('span', {}, x.site), el('b', {}, x.clics + ' clics'), el('span', { className: 'info' }, 'pos. ' + x.position)))), { accent: '#5B6B8A' }));
  // 4. actions
  const acts = Array.isArray(d.actions) && d.actions.length ? d.actions : String(d.message || '').split('\n').map((l) => l.trim()).filter((l) => /^\d\.\s/.test(l)).map((l) => l.replace(/^\d\.\s*/, ''));
  const notes = String(d.message || '').split(/\n| · /).map((l) => l.trim()).filter((l) => /reconnexion|premier bilan/i.test(l));
  const lundi = new Date((auj || aujourdhui()) + 'T12:00:00').getDay() === 1;
  const ouvert = etat.bilanOuvert != null ? etat.bilanOuvert : lundi;
  const infoB = (d.semaine ? 'semaine du ' + dateCourte(d.semaine) : '') + (d.meta && d.meta.periode ? ' · réseaux ' + d.meta.periode : '');
  const entete = el('button', { className: 'bilan-entete', 'aria-expanded': String(ouvert), onclick: () => { etat.bilanOuvert = !ouvert; rendu(); } },
    el('span', { className: 'chevron' + (ouvert ? ' ouvert' : '') }, '›'), el('h3', { className: 'titre-maquette', style: 'margin:0;flex:1;text-align:left' }, 'Bilan du lundi'),
    el('span', { className: 'info' }, ouvert ? infoB : (dec ? sg + '/' + dec + ' devis signés · ' : '') + at + ' en attente' + (relancer.length ? ' · à relancer : ' + relancer.join(', ') : '') + ' · ouvrir'));
  if (!ouvert) return el('section', { className: 'bloc blanc carte-maquette bilan-ferme', id: 'bilan-lundi' }, entete);
  return el('section', { className: 'bloc blanc carte-maquette', id: 'bilan-lundi' },
    entete,
    tuiles,
    el('div', { className: 'deux-col' },
      el('div', { className: 'col' }, bloc('Évolution des vues sur 30 jours', '▲ hausse · ▼ baisse', grEvo)),
      el('div', { className: 'col' }, bloc('Vues par compte (30 j)', null, grVues))),
    blocActions(acts.slice(0, 3), d.semaine || ''),
    notes.length ? el('p', { className: 'info', style: 'margin:0' }, notes.join(' · ')) : null);
}

/* ---------- photo : choisir, zoomer et recentrer ---------- */
const lireDataUrl = (blob) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(blob); });
function champPhoto({ nom, url, chemin, taille, err, change }) {
  const zone = el('div', { className: 'photo-zone' }, avatarPersonne({ nom }, url, taille));
  const montrer = (src) => zone.replaceChildren(el('img', { className: 'avatar-photo', src, alt: '', style: 'width:' + taille + 'px;height:' + taille + 'px' }));
  const ouvrir = async (src) => { const blob = await recadrerPhoto(src); if (!blob) return; change(new File([blob], 'photo.jpg', { type: 'image/jpeg' })); montrer(await lireDataUrl(blob)); };
  const choix = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const fi = choix.files[0]; choix.value = ''; if (!fi) return;
    if (fi.size > 15728640) { err().textContent = 'Photo trop lourde (15 Mo maximum).'; return; } await ouvrir(await lireDataUrl(fi)); } });
  const recadrer = el('button', { type: 'button', className: 'btn btn-l', hidden: !chemin, onclick: async () => {
    const { data, error } = await sb.storage.from('pieces').download(chemin); if (error || !data) { err().textContent = 'Photo illisible, choisis-la à nouveau.'; return; } await ouvrir(await lireDataUrl(data)); } }, 'Recadrer');
  return el('div', { className: 'ligne', style: 'gap:16px;align-items:center' }, zone,
    el('div', { className: 'pile', style: 'gap:8px' }, el('span', { className: 'info' }, 'Photo du contact'),
      el('div', { className: 'ligne', style: 'gap:8px' }, el('button', { type: 'button', className: 'btn btn-l', onclick: () => choix.click() }, chemin || url ? 'Changer la photo' : 'Choisir une photo'), recadrer), choix));
}
function recadrerPhoto(src) {
  return new Promise((fini) => {
    const T = 280; const img = new Image();
    let z = 1, x = 0, y = 0, base = 1;
    const vue = el('div', { className: 'recadre-vue', style: 'width:' + T + 'px;height:' + T + 'px' });
    const zoom = el('input', { type: 'range', min: '1', max: '4', step: '0.01', value: '1', 'aria-label': 'Zoom' });
    const borner = () => { const w = img.naturalWidth * base * z, h = img.naturalHeight * base * z; x = Math.min(0, Math.max(T - w, x)); y = Math.min(0, Math.max(T - h, y)); };
    const peindre = () => { borner(); img.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;user-select:none;pointer-events:none;transform:translate(' + x + 'px,' + y + 'px) scale(' + base * z + ')'; };
    const zoomer = (nz, cx = T / 2, cy = T / 2) => { nz = Math.min(4, Math.max(1, nz)); const k = nz / z; x = cx - (cx - x) * k; y = cy - (cy - y) * k; z = nz; zoom.value = String(z); peindre(); };
    zoom.oninput = () => zoomer(Number(zoom.value));
    const doigts = new Map(); let dist0 = 0, z0 = 1;
    vue.addEventListener('pointerdown', (e) => { vue.setPointerCapture(e.pointerId); doigts.set(e.pointerId, [e.clientX, e.clientY]); if (doigts.size === 2) { const [a, b] = [...doigts.values()]; dist0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = z; } });
    vue.addEventListener('pointermove', (e) => { const p = doigts.get(e.pointerId); if (!p) return;
      if (doigts.size === 1) { x += e.clientX - p[0]; y += e.clientY - p[1]; doigts.set(e.pointerId, [e.clientX, e.clientY]); peindre(); }
      else { doigts.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...doigts.values()]; const r = vue.getBoundingClientRect(); zoomer(z0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / (dist0 || 1), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); } });
    const lacher = (e) => doigts.delete(e.pointerId);
    vue.addEventListener('pointerup', lacher); vue.addEventListener('pointercancel', lacher);
    vue.addEventListener('wheel', (e) => { e.preventDefault(); const r = vue.getBoundingClientRect(); zoomer(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    const fermer = (res) => { voile.remove(); document.removeEventListener('keydown', echap); fini(res); };
    const echap = (e) => { if (e.key === 'Escape') fermer(null); };
    const valider = () => { const c = document.createElement('canvas'); c.width = c.height = 512; const s2 = 512 / T; const ctx = c.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, 512, 512); ctx.drawImage(img, x * s2, y * s2, img.naturalWidth * base * z * s2, img.naturalHeight * base * z * s2);
      c.toBlob((b) => fermer(b), 'image/jpeg', 0.9); };
    const boite = el('div', { className: 'panneau recadre', role: 'dialog', 'aria-label': 'Recadrer la photo' },
      el('div', { className: 'actions entete' }, el('h2', {}, 'Recadrer la photo'), el('button', { type: 'button', className: 'btn btn-l', onclick: () => fermer(null) }, 'Annuler')),
      el('p', { className: 'info', style: 'margin:0' }, 'Fais glisser la photo pour la recentrer, et zoome avec le curseur (ou la molette, ou deux doigts).'),
      el('div', { className: 'recadre-cadre' }, vue),
      el('div', { className: 'ligne', style: 'gap:10px;align-items:center' }, el('span', {}, '−'), zoom, el('span', {}, '+')),
      el('div', { className: 'actions pied' }, el('button', { type: 'button', className: 'btn', onclick: valider }, 'Valider le cadrage')));
    const voile = el('div', { className: 'voile voile-haut', onclick: (e) => { if (e.target === voile) fermer(null); } }, boite);
    img.onload = () => { base = Math.max(T / img.naturalWidth, T / img.naturalHeight); x = (T - img.naturalWidth * base) / 2; y = (T - img.naturalHeight * base) / 2; vue.append(img); peindre(); };
    img.onerror = () => fermer(null);
    img.alt = ''; img.src = src;
    document.addEventListener('keydown', echap); document.body.append(voile);
  });
}

async function pageAnnuaire() {
  const { data } = await sb.from('personnes').select('*').order('ordre');
  const liste = data || [];
  const sections = [...new Set(liste.map((p) => p.section).filter(Boolean))];
  if (!etat.section || !sections.includes(etat.section)) etat.section = sections[0];
  const r = (etat.rechercheAnnuaire || '').trim().toLowerCase();
  const vis = liste.filter((p) => r ? [p.prenom, p.nom, p.role, p.societe, p.sujet, p.savoir, p.groupe, p.email, p.telephone].join(' ').toLowerCase().includes(r) : p.section === etat.section);
  const groupes = [...new Set(vis.map((p) => p.groupe || 'Sans groupe'))];
  const photos = {};
  const chemins = [...new Set([...vis, ...(vis.some(membresGroupe) ? liste : [])].filter((p) => p.photo).map((p) => p.photo))];
  if (chemins.length) { const { data: u } = await sb.storage.from('pieces').createSignedUrls(chemins, 3600); (u || []).forEach((x) => { if (x.signedUrl) photos[x.path] = x.signedUrl; }); }
  noterPortraits(liste, photos);
  const rech = el('input', { type: 'search', placeholder: 'Chercher une personne, une entreprise…', value: etat.rechercheAnnuaire || '', oninput: (e) => { etat.rechercheAnnuaire = e.target.value; clearTimeout(etat.tAnn); etat.tAnn = setTimeout(rendu, 250); } });
  const carte = (p) => el('button', { className: 'trombi', onclick: () => fichePersonne(p, sections) },
    avatarsPersonne(p, photos[p.photo], 84),
    el('b', { className: 'trombi-nom' }, [p.prenom, p.nom].filter(Boolean).join(' ')),
    p.role ? el('span', { className: 'trombi-role' }, p.role) : null,
    p.societe ? el('span', { className: 'info' }, p.societe) : null,
    p.sujet ? el('span', { className: 'trombi-sujet' }, '→ ' + p.sujet) : null);
  return [el('div', { className: 'barre' }, rech, el('button', { className: 'btn', onclick: () => fichePersonne(null, sections) }, '+ Ajouter une personne')),
    !r && el('nav', { className: 'onglets sous' }, sections.map((s) => el('button', { className: 'onglet', 'aria-pressed': String(s === etat.section), style: s === etat.section ? 'background:#374151' : '', onclick: () => { etat.section = s; rendu(); } }, s + ' · ' + liste.filter((p) => p.section === s).length))),
    el('main', {}, el('div', { className: 'tableau large' }, groupes.length ? groupes.map((g) => bloc(g, String(vis.filter((p) => (p.groupe || 'Sans groupe') === g).length),
      el('div', { className: 'grille-trombi' }, vis.filter((p) => (p.groupe || 'Sans groupe') === g).map(carte)))) : el('p', { className: 'info' }, 'Personne ne correspond.')))];
}
// Fiches à plusieurs personnes (« Mauve, Alexandra et Céline ») : une bulle par personne, avec sa photo si elle a sa propre fiche.
// Plusieurs personnes sur une carte (demande de Camille 16/12/2026 : « quand il y a 2 noms, mettre deux bulles ») :
// « A, B et C », ou un nom complet dans Prénom + un autre dans Nom, ou deux « Prénom Nom » collés.
const majMot = (s) => s.replace(/(^|[\s-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase());
function membresGroupe(x) {
  const pr = String(x.prenom || '').trim(), no = String(x.nom || '').trim();
  if (/\s/.test(pr) && /\s/.test(no) && !/[,&·]|\set\s/i.test(pr + ' ' + no)) return [majMot(pr), majMot(no)];
  const t = [pr, no].filter(Boolean).join(' ').replace(/\(.*?\)/g, '').split('·').pop();
  let m = t.split(/\s*,\s*|\s+et\s+|\s*&\s*/i).map((s) => s.trim()).filter(Boolean);
  m = m.flatMap((s) => { const w = s.split(/\s+/); return w.length === 4 && w.every((v) => /^\p{Lu}/u.test(v)) ? [w.slice(0, 2).join(' '), w.slice(2).join(' ')] : [s]; });
  return m.length > 1 ? m : null;
}
const nomCarte = (x) => { const m = membresGroupe(x); return m ? (m.length > 1 ? m.slice(0, -1).join(', ') + ' et ' + m[m.length - 1] : m[0]) : [x.prenom, x.nom].filter(Boolean).join(' '); };
function noterPortraits(liste, photos) {
  etat.portraits = (liste || []).filter((x) => x.photo && photos[x.photo] && !membresGroupe(x))
    .map((x) => ({ n: normNom([x.prenom, x.nom].filter(Boolean).join(' ').replace(/\(.*?\)/g, '').split('·').pop()), url: photos[x.photo] }));
}
function portraitDe(nom) {
  const [p, s] = normNom(nom).split(' ');
  if (!p) return null;
  const ok = (etat.portraits || []).filter((x) => { const [a, b] = x.n.split(' '); return a === p && (!s || (b || '')[0] === s[0]); });
  return ok.length === 1 ? ok[0].url : null;
}
function avatarsPersonne(p, url, taille) {
  const m = membresGroupe(p);
  if (!m) return avatarPersonne(p, url, taille);
  const t = Math.round(taille * (m.length > 2 ? 0.62 : 0.74));
  return el('span', { className: 'avatars-groupe', title: m.join(', ') }, m.map((n) => avatarPersonne({ nom: n }, portraitDe(n), t)));
}
function avatarPersonne(p, url, taille) {
  const ini = ((p.prenom || '')[0] || '') + ((p.nom || '?')[0] || '');
  const teintes = ['#C83A61', '#B8862F', '#B4486E', '#6E4B5E', '#1B1725', '#5B6B8A'];
  const t = teintes[[...(p.nom || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % teintes.length];
  return url ? el('img', { className: 'avatar-photo', src: url, alt: '', style: 'width:' + taille + 'px;height:' + taille + 'px' })
    : el('span', { className: 'avatar-ini', style: 'width:' + taille + 'px;height:' + taille + 'px;background:' + t + ';font-size:' + Math.round(taille / 2.8) + 'px' }, ini.toUpperCase());
}
// Index des PDF Abby rangés dans le stockage privé du QG (abby/index.json + abby/<id>.pdf)
async function chargerIndexAbby() {
  if (etat.abbyIndex && Date.now() - etat.abbyIndex.lu < 5 * 60000) return etat.abbyIndex.docs;
  try { const { data } = await sb.storage.from('pieces').download('abby/index.json'); const j = data ? JSON.parse(await data.text()) : null;
    etat.abbyIndex = { lu: Date.now(), docs: (j && j.docs) || [], maj: j && j.maj }; } catch (e) { etat.abbyIndex = { lu: Date.now(), docs: [] }; }
  return etat.abbyIndex.docs;
}
async function apercuDoc(d) {
  const { data, error } = await sb.storage.from('pieces').createSignedUrl(d.path, 3600);
  if (error || !data) { window.alert('Ce document n’est pas encore dans le QG.'); return; }
  const nomFichier = (d.num || 'document').replace(/[^A-Za-z0-9 _-]/g, '') + '.pdf';
  const zonePdf = el('div', { className: 'apercu-zone' }, el('p', { className: 'info', style: 'margin:auto' }, 'Chargement du document…'));
  const fermer = () => voile.remove();
  const envoyer = async () => {
    try { const blob = await (await fetch(data.signedUrl)).blob(); const fichier = new File([blob], nomFichier, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [fichier] })) { await navigator.share({ files: [fichier], title: d.type + ' ' + d.num }); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nomFichier; a.click();
      window.location.href = 'mailto:?subject=' + encodeURIComponent(d.type + ' ' + d.num + ' · Agence Origin') + '&body=' + encodeURIComponent('Bonjour,\n\nVous trouverez ci-joint ' + (d.type === 'Devis' ? 'le devis ' : 'la facture ') + d.num + '.\n\nBelle journée,\nCamille · Agence Origin');
    } catch (e) { if (e && e.name !== 'AbortError') window.alert('Envoi impossible : télécharge le PDF puis joins-le à ton mail.'); }
  };
  const voile = el('div', { className: 'voile apercu-voile', onclick: (e) => { if (e.target === voile) fermer(); } },
    el('div', { className: 'apercu-boite' },
      el('div', { className: 'apercu-tete' }, el('b', {}, d.type + ' ' + d.num), el('span', { className: 'info' }, [d.client, dateFr(d.date)].filter(Boolean).join(' · ')),
        el('div', { className: 'ligne', style: 'gap:8px;margin-left:auto' },
          el('button', { className: 'btn', onclick: envoyer }, '✉️ Envoyer'),
          el('a', { className: 'btn btn-l', href: data.signedUrl, download: nomFichier, target: '_blank', rel: 'noopener' }, '⬇︎ Télécharger'),
          el('button', { className: 'btn btn-l', onclick: fermer }, 'Fermer'))),
      zonePdf));
  document.body.append(voile);
  let blob = null;
  try { blob = await (await fetch(data.signedUrl)).blob(); } catch (e) { /* réseau */ }
  try {
    const pdfjs = await import('https://esm.sh/pdfjs-dist@4.0.379/build/pdf.min.mjs?raw');
    const src = await (await fetch('https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.min.mjs?raw')).text();
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { type: 'module' });
    const doc = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
    zonePdf.replaceChildren();
    const largeur = Math.min(zonePdf.clientWidth - 32, 900), ratio = window.devicePixelRatio || 1;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: (largeur / v1.width) * ratio });
      const cv = el('canvas', { className: 'apercu-page' }); cv.width = vp.width; cv.height = vp.height; cv.style.width = (vp.width / ratio) + 'px';
      zonePdf.append(cv); await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    }
  } catch (e) { console.error(e); if (blob) zonePdf.replaceChildren(el('iframe', { className: 'apercu-pdf', src: URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })), title: d.type + ' ' + d.num })); }
}
async function blocDevisFactures(nomF, descF) {
  const normal = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!etat.releves || !etat.releves.abby) { try { await chargerReleves(); } catch (e) { /* hors ligne */ } }
  const index = await chargerIndexAbby();
  const VIDES = new Set(['les', 'des', 'une', 'pour', 'chez', 'restaurant', 'pharmacie', 'groupe', 'sarl', 'sas', 'brin', 'agence', 'societe', 'com']);
  const mots = (t) => normal(t).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((m) => m.length >= 4 && !VIDES.has(m));
  const motsFiche = new Set([...mots(nomF), ...mots((descF || '').slice(0, 160))]);
  const colle = (client) => { const c = normal(client).trim(); return String(nomF).split('·').map((x) => normal(x).trim()).some((n) => n.length > 2 && c.length > 2 && (c.includes(n) || n.includes(c))) || mots(client).some((m) => motsFiche.has(m)); };
  const abby = (etat.releves && etat.releves.abby) || {}, fin = (etat.releves && etat.releves.finances_agence) || {};
  const vus = new Set(), docs = [];
  index.forEach((d) => { if (!vus.has(d.num) && colle(d.client)) { vus.add(d.num); docs.push(d); } });
  [...(fin.devis || []), ...(abby.devis || [])].forEach((d) => { if (!vus.has(d.num) && colle(d.client)) { vus.add(d.num); docs.push({ ...d, type: 'Devis' }); } });
  [...(fin.factures || []), ...(abby.factures || [])].forEach((d) => { if (!vus.has(d.num) && colle(d.client)) { vus.add(d.num); docs.push({ ...d, type: 'Facture' }); } });
  docs.sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const COUL_ST = { 'Signé': ['#DCFCE7', '#166534'], 'Payé': ['#DCFCE7', '#166534'], 'Finalisé': ['#E0F2FE', '#075985'], 'Envoyé': ['#FEF3C7', '#92400E'], 'Refusé': ['#FDECEC', '#B42318'], 'Expiré': ['#F3F4F6', '#6B7280'], 'Brouillon': ['#F3F4F6', '#6B7280'], 'En retard': ['#FDECEC', '#B42318'] };
  const eur = (n) => n == null ? '' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
  const nbDev = docs.filter((d) => d.type === 'Devis').length, nbFac = docs.length - nbDev;
  return el('div', { className: 'bloc' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:baseline' }, el('h3', {}, 'Devis et factures'), el('span', { className: 'info' }, docs.some((d) => d.path) ? 'clique pour voir et envoyer' : '')),
    docs.length ? [
      el('div', { className: 'ent-pastilles' },
        el('span', { className: 'ent-pastille', style: '--c:#6B7280' }, 'Devis', el('b', {}, String(nbDev))),
        el('span', { className: 'ent-pastille', style: '--c:#6B7280' }, 'Factures', el('b', {}, String(nbFac)))),
      el('div', { className: 'liste-jour' }, docs.map((d) => { const c = COUL_ST[d.statut] || ['#F3F4F6', '#374151'];
        return el(d.path ? 'button' : 'div', { type: 'button', className: 'doc-ligne' + (d.path ? ' doc-clic' : ''), onclick: d.path ? () => apercuDoc(d) : null },
          el('span', { className: 'doc-type' }, d.type === 'Devis' ? '📄' : '🧾'), el('b', {}, d.num), el('span', { className: 'info' }, dateFr(d.date)),
          el('span', { className: 'pastille', style: 'background:' + c[0] + ';color:' + c[1] }, d.statut + (d.fin && d.statut === 'Envoyé' ? ' · expire le ' + dateCourte(d.fin) : '')),
          el('span', { style: 'margin-left:auto;font-weight:600' }, proprio() && d.montant != null ? eur(d.montant) : ''), d.path ? el('span', { className: 'info' }, '›') : null); }))]
      : el('p', { className: 'info', style: 'margin:0' }, 'Aucun devis ni facture trouvé pour ce client.'));
}
async function fichePersonne(p, sections) {
  const v = p || { section: etat.section || (sections || [])[0] || 'Contacts', groupe: '', nom: '', contacts: [] };
  let urlPhoto = null;
  if (v.photo) { const { data } = await sb.storage.from('pieces').createSignedUrl(v.photo, 3600); urlPhoto = data && data.signedUrl; }
  const champ = (cle, type, ph) => el('input', { type: type || 'text', value: v[cle] || '', placeholder: ph || '' });
  const f = { prenom: champ('prenom', 'text', 'Prénom'), nom: champ('nom', 'text', 'Nom (ou nom de l’organisme)'), role: champ('role', 'text', 'Rôle, fonction'), societe: champ('societe', 'text', 'Société, association…'),
    telephone: champ('telephone', 'tel', '06 …'), email: champ('email', 'email', 'nom@exemple.fr'), adresse: champ('adresse', 'text', 'Adresse'), site: champ('site', 'text', 'www.exemple.fr'),
    section: el('input', { value: v.section || '', list: 'liste-sections' }), groupe: champ('groupe', 'text', 'Groupe (ex. Commission Logistique)'),
    sujet: champ('sujet', 'text', 'Sujet en cours avec cette personne'), savoir: el('textarea', { value: v.savoir || '', placeholder: 'Ce qu’il faut savoir', style: 'min-height:90px' }) };
  let nouvellePhoto = null;
  const zoneP = champPhoto({ nom: [v.prenom, v.nom].filter(Boolean).join(' ') || '?', url: urlPhoto, chemin: v.photo, taille: 110, err: () => err, change: (fi) => { nouvellePhoto = fi; } });

  const err = el('p', { className: 'erreur', role: 'status' });
  const enregistrer = async (e) => {
    e.preventDefault();
    const em = f.email.value.trim(); if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { err.textContent = 'Adresse e-mail incomplète.'; return; }
    if (!f.nom.value.trim()) { err.textContent = 'Le nom est obligatoire.'; return; }
    const val = { prenom: f.prenom.value.trim() || null, nom: f.nom.value.trim(), role: f.role.value.trim() || null, societe: f.societe.value.trim() || null, telephone: f.telephone.value.trim() || null, site: f.site.value.trim() || null, email: em || null, adresse: f.adresse.value.trim() || null,
      section: f.section.value.trim() || 'Contacts', groupe: f.groupe.value.trim() || 'Sans groupe', sujet: f.sujet.value.trim() || null, savoir: f.savoir.value.trim() || null };
    let id = p && p.id;
    if (p) { const { error } = await sb.from('personnes').update(val).eq('id', id); if (error) { err.textContent = 'Enregistrement refusé.'; console.error(error); return; } }
    else { val.ordre = Date.now() % 1000000000; const { data, error } = await sb.from('personnes').insert(val).select('id').single(); if (error) { err.textContent = 'Enregistrement refusé.'; console.error(error); return; } id = data.id; }
    if (nouvellePhoto) {
      err.textContent = 'Envoi de la photo…';
      const chemin = 'photos/' + id + '-' + Date.now() + '.' + ((nouvellePhoto.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg');
      const { error } = await sb.storage.from('pieces').upload(chemin, nouvellePhoto, { contentType: nouvellePhoto.type || 'image/jpeg', upsert: false });
      if (error) { err.textContent = 'Fiche enregistrée, mais la photo a été refusée.'; console.error(error); return; }
      if (v.photo) await sb.storage.from('pieces').remove([v.photo]);
      await sb.from('personnes').update({ photo: chemin }).eq('id', id);
    }
    fermer(); rendu();
  };
  const contacts = (v.contacts || []).filter((c) => c && (c.tel || c.mail || c.p));
  const agenceP = p && /agence|client/i.test([v.section, v.groupe].join(' '));
  const blocDevisP = agenceP ? await blocDevisFactures([v.nom, v.societe].filter(Boolean).join(' · '), [v.role, v.savoir].filter(Boolean).join(' ')) : null;
  const form = el('form', { className: 'panneau', role: 'dialog', 'aria-label': p ? 'Modifier la fiche' : 'Nouvelle personne', onsubmit: enregistrer },
    el('div', { className: 'actions entete' }, el('h2', {}, p ? [v.prenom, v.nom].filter(Boolean).join(' ') : 'Nouvelle personne'), el('button', { type: 'button', className: 'btn btn-l', onclick: () => fermer() }, 'Fermer')),
    zoneP,
    p && (v.telephone || v.email) ? el('div', { className: 'ligne', style: 'gap:8px' }, v.telephone && el('a', { className: 'btn btn-l', href: 'tel:' + v.telephone.replace(/[^0-9+]/g, '') }, '📞 Appeler'), v.email && el('a', { className: 'btn btn-l', href: 'mailto:' + v.email }, '✉️ Écrire')) : null,
    blocDevisP,
    p ? await blocQuestionsPersonne(v) : null,
    p ? el('button', { type: 'button', className: 'btn btn-l', style: 'align-self:flex-start', onclick: () => { fermer(); pageCarnetDe({ cle: 'personne:' + p.id, espace: null }, [v.prenom, v.nom].filter(Boolean).join(' '), '📓 Carnet · ' + (v.role || v.section || 'Contact'), [], []); } }, '📓 Carnet de ' + (v.prenom || v.nom)) : null,
    el('datalist', { id: 'liste-sections' }, (sections || []).map((s) => el('option', { value: s }))),
    el('div', { className: 'grille' }, el('label', {}, 'Prénom', f.prenom), el('label', {}, 'Nom', f.nom), el('label', {}, 'Rôle', f.role), el('label', {}, 'Société', f.societe),
      el('label', {}, 'Téléphone', f.telephone), el('label', {}, 'E-mail', f.email), el('label', {}, 'Site internet', f.site), el('label', { className: 'large' }, 'Adresse', f.adresse),
      el('label', {}, 'Rubrique', f.section), el('label', {}, 'Groupe', f.groupe), el('label', { className: 'large' }, 'Sujet en cours', f.sujet), el('label', { className: 'large' }, 'À savoir', f.savoir)),
    contacts.length ? el('div', { className: 'pile' }, el('b', {}, 'Autres contacts enregistrés'), contacts.map((c) => el('div', { className: 'contact' }, el('b', {}, c.p || ''), c.f && el('span', { className: 'info' }, ' · ' + c.f),
      c.tel && el('a', { href: 'tel:' + c.tel.replace(/[^0-9+]/g, ''), className: 'lien' }, ' ' + c.tel), c.mail && el('a', { href: 'mailto:' + c.mail, className: 'lien' }, ' ' + c.mail)))) : null,
    err,
    el('div', { className: 'actions pied' }, el('button', { className: 'btn', type: 'submit' }, 'Enregistrer'),
      p && el('button', { type: 'button', className: 'btn btn-danger', onclick: async () => { if (!window.confirm('Supprimer la fiche de ' + [v.prenom, v.nom].filter(Boolean).join(' ') + ' ?')) return; if (v.photo) await sb.storage.from('pieces').remove([v.photo]); await sb.from('personnes').delete().eq('id', p.id); fermer(); rendu(); } }, 'Supprimer')));
  const voile = el('div', { className: 'voile', onclick: (e) => { if (e.target === voile) fermer(); } }, form);
  const fermer = () => voile.remove();
  document.body.append(voile);
}

/* ---------- visuels des posts (stockage privé « visuels », un dossier par post) ---------- */
const estVideo = (n) => /\.(mp4|mov)$/i.test(n);
async function listerVisuels(p) {
  const { data } = await sb.storage.from('visuels').list(p.id, { limit: 20, sortBy: { column: 'name', order: 'asc' } });
  const f = (data || []).filter((x) => x.name && x.id);
  if (!f.length) return [];
  const { data: u } = await sb.storage.from('visuels').createSignedUrls(f.map((x) => p.id + '/' + x.name), 3600);
  return f.map((x, i) => ({ nom: x.name, chemin: p.id + '/' + x.name, url: u && u[i] && u[i].signedUrl }));
}
function miniatures(p, opts = {}) {
  const boite = el('div', { className: 'miniatures' }, el('span', { className: 'info' }, 'Chargement des visuels…'));
  listerVisuels(p).then((l) => {
    if (!l.length) { boite.replaceChildren(el('span', { className: 'info' }, opts.vide || '')); return; }
    boite.replaceChildren(...l.map((v) => el('div', { className: 'miniature' },
      v.url && !estVideo(v.nom) ? el('a', { href: v.url, target: '_blank', rel: 'noopener' }, el('img', { src: v.url, alt: 'Visuel', loading: 'lazy' })) : el('a', { href: v.url || '#', target: '_blank', rel: 'noopener', className: 'miniature-video' }, '🎬'),
      opts.supprimer ? el('button', { type: 'button', className: 'miniature-x', 'aria-label': 'Retirer ce visuel', onclick: async () => { if (!confirm('Retirer ce visuel ?')) return; await sb.storage.from('visuels').remove([v.chemin]); await sb.from('posts').update({ nb_visuels: Math.max(0, l.length - 1) }).eq('id', p.id); opts.supprimer(); } }, '×') : null)));
  });
  return boite;
}
async function telechargerVisuels(p) {
  const l = await listerVisuels(p);
  for (const v of l) {
    const { data } = await sb.storage.from('visuels').createSignedUrl(v.chemin, 600, { download: v.nom.replace(/^\d+-/, '') });
    if (data && data.signedUrl) { const a = el('a', { href: data.signedUrl, download: v.nom.replace(/^\d+-/, '') }); document.body.append(a); a.click(); a.remove(); await new Promise((r) => setTimeout(r, 400)); }
  }
  return l.length;
}

/* ---------- publicités (Meta…) : vitrine sur le calendrier de posts ---------- */
const nbJours = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
function etatPub(c) {
  const auj = aujourdhui();
  if (c.statut === 'arretee') return ['Arrêtée', 'arretee'];
  if (auj < c.debut) return ['Programmée', 'prog'];
  if (auj > c.fin) return ['Terminée', 'finie'];
  if (c.statut === 'examen' && nbJours(c.debut, auj) < 2) return ['En examen chez Meta', 'examen'];
  return ['En diffusion', 'live'];
}
function vitrinePubs(liste) {
  if (!liste.length) return null;
  return el('section', { className: 'pubs-vitrine' }, liste.map((c) => {
    const [txt, cls] = etatPub(c), total = Math.max(1, nbJours(c.debut, c.fin) + 1), fait = Math.min(total, Math.max(0, nbJours(c.debut, aujourdhui()) + 1));
    const reste = Math.max(0, total - fait), r = c.resultats || {};
    return el('article', { className: 'pub-carte', onclick: () => ouvrirPub(c) },
      el('div', { className: 'pub-haut' }, el('span', { className: 'pub-tag' }, '📣 Publicité'), el('span', { className: 'pub-etat ' + cls }, el('i', {}), txt)),
      el('div', { className: 'pub-client' }, c.client),
      el('h3', { className: 'pub-titre' }, c.titre),
      el('div', { className: 'pub-chiffres' },
        el('div', {}, el('b', {}, (c.budget || 0) + ' €'), el('span', {}, 'budget total')),
        el('div', {}, el('b', {}, r.appels != null ? String(r.appels) : '—'), el('span', {}, c.objectif || 'résultats')),
        el('div', {}, el('b', {}, r.depense != null ? r.depense + ' €' : '—'), el('span', {}, 'dépensé')),
        el('div', {}, el('b', {}, cls === 'finie' ? '✓' : String(reste)), el('span', {}, cls === 'finie' ? 'terminée' : 'jours restants'))),
      el('div', { className: 'pub-frise' }, el('div', { style: 'width:' + Math.round(fait / total * 100) + '%' })),
      el('div', { className: 'pub-bas' }, el('span', {}, dateCourte(c.debut) + ' → ' + dateCourte(c.fin)),
        el('span', { className: 'pub-reseaux' }, (c.reseaux || []).map((x) => el('span', { className: 'pub-reseau' }, x)))),
      (c.variantes || []).length ? el('div', { className: 'pub-ab' }, c.variantes.map((v, i) => [i ? el('span', { className: 'pub-vs' }, 'vs') : null, el('span', { className: 'pub-var' }, v)]).flat()) : null);
  }));
}
function ouvrirPub(c) {
  const [txt] = etatPub(c), r = c.resultats || {};
  const ligne = (k, v) => v ? el('div', { className: 'ligne-info' }, el('span', { className: 'info' }, k), el('b', {}, v)) : null;
  const corps = el('div', { className: 'pile', style: 'gap:10px' },
    el('div', {}, el('span', { className: 'pub-tag' }, '📣 Publicité · ' + txt), el('h2', { style: 'margin:8px 0 2px' }, c.titre), el('p', { className: 'info', style: 'margin:0' }, c.client)),
    ligne('Période', dateFr(c.debut) + ' → ' + dateFr(c.fin)), ligne('Budget', (c.budget || 0) + ' € au total'), ligne('Objectif', c.objectif), ligne('Zone', c.zone), ligne('Âge', c.age), ligne('Réseaux', (c.reseaux || []).join(' + ')),
    ligne('Versions comparées', (c.variantes || []).join(' vs ')), ligne('Résultats', r.appels != null ? r.appels + ' ' + (c.objectif || '') + (r.depense != null ? ' · ' + r.depense + ' € dépensés' : '') + (r.maj ? ' (au ' + dateCourte(r.maj) + ')' : '') : 'pas encore relevés'),
    c.note && el('p', { className: 'note-post' }, c.note),
    c.lien && el('a', { className: 'btn', href: c.lien, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir dans le Gestionnaire de publicités ↗'));
  const voile = el('div', { className: 'voile', onclick: (e) => { if (e.target === voile) voile.remove(); } }, el('form', { className: 'panneau', role: 'dialog', 'aria-label': c.titre, onsubmit: (e) => e.preventDefault() }, corps, el('button', { type: 'button', className: 'btn btn-l', onclick: () => voile.remove() }, 'Fermer')));
  document.body.append(voile);
}

async function pagePosts() {
  const eq = vueEquipe(); // Méline : posts Brasserie et Festival seulement, pas de pub Agence
  const { data: brut } = await sb.from('posts').select('*').order('jour');
  const data = (brut || []).filter((p) => !eq || ['brasserie', 'festival'].includes(p.espace));
  const { data: ag } = eq ? { data: null } : await sb.from('espaces_contenu').select('donnees').eq('cle', 'agence').maybeSingle();
  const pubs = ((ag && ag.donnees) || {}).pubs || []; // campagnes de pub rangées dans l'espace Agence
  if (eq && !['tout', 'brasserie', 'festival'].includes(etat.filtrePosts || 'tout')) etat.filtrePosts = 'tout';
  const liste = (data || []).filter((p) => !etat.filtrePosts || etat.filtrePosts === 'tout' || p.espace === etat.filtrePosts);
  const espacesPosts = eq ? [['tout', 'Tout'], ['brasserie', 'Brasserie'], ['festival', 'Festival']] : proprio() ? [['tout', 'Tout'], ['agence', 'Agence'], ['clients', 'Clients'], ['brasserie', 'Brasserie'], ['festival', 'Festival']] : [['tout', 'Tout'], ['agence', 'Agence'], ['clients', 'Clients']];
  const enReserve = (p) => /^Réserve d’idées/.test(p.note || '');
  const reserve = liste.filter(enReserve);
  const semaines = {};
  liste.filter((p) => !enReserve(p)).forEach((p) => { const d = new Date(p.jour + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const k = d.toISOString().slice(0, 10); (semaines[k] = semaines[k] || []).push(p); });
  const carteP = (p) => {
    const copie = el('button', { type: 'button', className: 'btn btn-l', onclick: async () => { try { await navigator.clipboard.writeText(p.texte || ''); copie.textContent = 'Copié ✓'; } catch (e) { copie.textContent = 'Copie impossible'; } } }, 'Copier le texte');
    return el('article', { className: 'carte post', style: p.publie ? 'opacity:.55' : '' },
      el('div', { className: 'ligne' }, el('b', {}, dateFr(p.jour)), chip(p.espace, p.client || null), el('span', { className: 'pastille froid' }, p.reseau + (p.format ? ' · ' + p.format : ''))),
      el('b', {}, p.sujet),
      p.nb_visuels ? miniatures(p) : el('p', { className: 'info sans-visuel' }, '🖼 Pas encore de visuel'),
      p.canva && el('a', { href: p.canva, target: '_blank', rel: 'noopener noreferrer', className: 'info' }, 'Ouvrir le visuel dans Canva ↗'),
      p.texte && el('p', { className: 'brouillon' }, p.texte),
      p.note && el('p', { className: 'note-post' }, '⚠ ' + p.note),
      el('div', { className: 'ligne' }, copie,
        !p.publie && el('button', { type: 'button', className: 'btn btn-l', style: p.programme ? 'background:#DCFCE7;color:#166534;border-color:#86EFAC' : '', onclick: async () => { await sb.from('posts').update({ programme: !p.programme }).eq('id', p.id); rendu(); } }, p.programme ? '📅 Programmé' : 'Marquer programmé'),
        el('button', { type: 'button', className: 'btn', style: p.publie ? 'background:#E5E7EB;color:#374151' : '', onclick: async () => { await sb.from('posts').update({ publie: !p.publie }).eq('id', p.id); rendu(); } }, p.publie ? '✓ Publié' : 'Marquer publié'),
        el('button', { type: 'button', className: 'btn btn-l', onclick: () => modifierPost(p) }, 'Modifier'),
        !p.publie && ['Instagram', 'Facebook', 'LinkedIn'].includes(p.reseau) && el('button', { type: 'button', className: 'btn btn-l', title: 'Copie le texte et ouvre l’outil de programmation gratuit du réseau', onclick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(p.texte || ''); } catch (er) { /* copie impossible */ } const fenetre = window.open(p.reseau === 'LinkedIn' ? 'https://www.linkedin.com/feed/?shareActive=true' : 'https://business.facebook.com/latest/composer', '_blank', 'noopener'); const n = p.nb_visuels ? await telechargerVisuels(p) : 0; b.textContent = 'Texte copié' + (n ? ' · ' + n + ' visuel' + (n > 1 ? 's' : '') + ' téléchargé' + (n > 1 ? 's' : '') : '') + ' ✓'; if (!fenetre) alert('Ouvre Meta Business Suite ou LinkedIn : le texte est copié.'); } }, 'Programmer ↗'),
        proprio() && el('button', { type: 'button', className: 'btn btn-l', onclick: async () => { const a = window.prompt('Ton avis sur ce post (les agents s’en souviendront) :', ''); if (a && a.trim()) { await noterRetour(p.espace, 'Post « ' + p.sujet + ' » (' + p.reseau + (p.format ? ', ' + p.format : '') + (p.client ? ', ' + p.client : '') + ') : ' + a.trim()); alert('Retenu dans la mémoire des agents.'); } } }, 'Mon avis')));
  };
  const reste = (data || []).filter((p) => !p.publie).length;
  return [el('div', { className: 'barre' },
      el('button', { className: 'btn ajout', onclick: () => modifierPost(null) }, '+ Nouveau post'),
      el('span', { className: 'info' }, reste + ' post' + (reste > 1 ? 's' : '') + ' à publier · rien n’est publié automatiquement')),
    el('nav', { className: 'onglets sous' }, espacesPosts.map(([k, t]) => el('button', { className: 'onglet', 'aria-pressed': String((etat.filtrePosts || 'tout') === k), style: (etat.filtrePosts || 'tout') === k ? 'background:#374151' : '', onclick: () => { etat.filtrePosts = k; rendu(); } }, t))),
    (() => { const vue = etat.vuePosts || 'calendrier', mois = etat.moisPosts || aujourdhui().slice(0, 7);
      const decaler = (n) => { const [y, m] = mois.split('-').map(Number); const d = new Date(y, m - 1 + n, 15); etat.moisPosts = d.toISOString().slice(0, 7); rendu(); };
      const nav = el('div', { className: 'ligne', style: 'justify-content:space-between' },
        el('div', { className: 'filtres' }, [['calendrier', '📅 Calendrier'], ['tableau', '☰ Tableau'], ['cartes', '▦ Cartes']].map(([k, t]) => el('button', { className: 'filtre' + (vue === k ? ' actif' : ''), onclick: () => { etat.vuePosts = k; rendu(); } }, t))),
        vue === 'calendrier' ? el('div', { className: 'ligne', style: 'gap:6px' }, el('button', { className: 'btn btn-l mini', onclick: () => decaler(-1) }, '‹'), el('b', {}, new Date(mois + '-15').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })), el('button', { className: 'btn btn-l mini', onclick: () => decaler(1) }, '›')) : null);
      const prog = liste.filter((p) => !enReserve(p)), pubM = prog.filter((p) => p.jour.startsWith(mois));
      const recapP = el('div', { className: 'tuiles' }, el('div', { className: 'tuile' }, el('span', {}, 'Ce mois-ci'), el('b', {}, String(pubM.length))), el('div', { className: 'tuile' }, el('span', {}, 'Publiés'), el('b', {}, String(pubM.filter((p) => p.publie).length))),
        el('div', { className: 'tuile' + (prog.some((p) => !p.publie && p.jour < aujourdhui()) ? ' retard' : '') }, el('span', {}, 'En retard'), el('b', {}, String(prog.filter((p) => !p.publie && p.jour < aujourdhui()).length))), el('div', { className: 'tuile' }, el('span', {}, 'En réserve'), el('b', {}, String(reserve.length))));
      const pubsVues = pubs.filter((c) => !etat.filtrePosts || etat.filtrePosts === 'tout' || c.espace === etat.filtrePosts);
      const pubsMois = pubsVues.filter((c) => c.debut <= mois + '-31' && c.fin >= mois + '-01');
      const vitrine = vitrinePubs(pubsVues.filter((c) => c.fin >= aujourdhui()).length ? pubsVues.filter((c) => c.fin >= aujourdhui()) : pubsMois);
      let corps;
      if (vue === 'calendrier') corps = bloc('Calendrier', 'clique un post pour l’ouvrir', [el('div', { className: 'legende-posts' }, el('span', { className: 'lg afaire' }, 'À programmer'), el('span', { className: 'lg programme' }, '📅 Programmé sur le réseau'), el('span', { className: 'lg publie' }, '✓ Publié'), pubsMois.length ? el('span', { className: 'lg pub' }, '📣 Publicité en cours') : null), calendrierMois(mois, prog.map((p) => ({ d: p.jour, t: (p.client || ENT[p.espace][0]) + ' · ' + p.sujet, ent: p.espace, post: p, clic: () => modifierPost(p) })), null, pubsMois.map((c) => ({ debut: c.debut, fin: c.fin, t: c.client + ' · ' + c.titre, clic: () => ouvrirPub(c) })))]);
      else if (vue === 'tableau') corps = bloc('Tous les posts', String(prog.length), tableauNotion([['Date', '80px'], ['Sujet'], ['Entité', '120px'], ['Réseau', '130px'], ['Visuel', '70px'], ['Statut', '100px']],
        prog.map((p) => ({ cellules: [dateCourte(p.jour), el('b', {}, p.sujet), chip(p.espace, p.client || null), el('span', { className: 'info' }, p.reseau + (p.format ? ' · ' + p.format : '')), p.nb_visuels ? '🖼 ' + p.nb_visuels : el('span', { className: 'prio p-semaine' }, 'à faire'), p.publie ? el('span', { className: 'pastille froid' }, '✓ Publié') : badgePrio(niveauPrio(p.jour)).cloneNode(true)], detail: carteP(p) }))));
      else corps = Object.keys(semaines).sort().map((k) => bloc('Semaine du ' + dateFr(k), String(semaines[k].length), el('div', { className: 'grille-cartes' }, semaines[k].map(carteP))));
      return el('main', {}, el('div', { className: 'tableau large' }, recapP, vitrine, nav, corps,
      reserve.length ? bloc('Réserve d’idées', String(reserve.length), el('p', { className: 'info', style: 'margin:0' }, 'Posts gardés de côté pour les jours sans idée. Change la date et retire la note « Réserve d’idées » pour les programmer.'), el('div', { className: 'grille-cartes' }, reserve.map(carteP))) : null,
      el('details', { className: 'info' }, el('summary', { style: 'cursor:pointer' }, 'Règles brasserie'), 'Mention « L’abus d’alcool est dangereux pour la santé, à consommer avec modération », pas de bière associée au sport ni aux riders, musiques de la Meta Sound Collection uniquement.'))); })()];
}
function modifierPost(p) {
  const v = p || { jour: aujourdhui(), espace: proprio() ? 'agence' : 'agence', client: '', reseau: 'Instagram', format: 'Post', sujet: '', texte: '', note: '' };
  const f = {
    jour: el('input', { type: 'date', value: v.jour, required: true }),
    espace: el('select', {}, (proprio() ? ['agence', 'clients', 'brasserie', 'festival'] : ['agence', 'clients']).map((k) => el('option', { value: k, selected: v.espace === k }, ENT[k][0]))),
    client: el('input', { value: v.client || '', placeholder: 'Nom du client (si client agence)' }),
    reseau: el('select', {}, ['Instagram', 'Facebook', 'LinkedIn', 'TikTok'].map((k) => el('option', { value: k, selected: v.reseau === k }, k))),
    format: el('input', { value: v.format || '' }),
    sujet: el('input', { value: v.sujet || '', required: true, maxLength: 300 }),
    texte: el('textarea', { value: v.texte || '', maxLength: 5000, style: 'min-height:180px' }),
    note: el('input', { value: v.note || '' }),
    canva: el('input', { type: 'url', value: v.canva || '', placeholder: 'https://www.canva.com/design/…' })
  };
  const err = el('p', { className: 'erreur' });
  const form = el('form', { className: 'panneau', role: 'dialog', 'aria-label': p ? 'Modifier le post' : 'Nouveau post', onsubmit: async (e) => {
    e.preventDefault();
    const cv = f.canva.value.trim(); if (cv && !/^https:\/\//.test(cv)) { err.textContent = 'Le lien Canva doit commencer par https://'; return; }
    const val = { jour: f.jour.value, espace: f.espace.value, client: f.client.value.trim() || null, reseau: f.reseau.value, format: f.format.value.trim() || null, sujet: f.sujet.value.trim(), texte: f.texte.value, note: f.note.value.trim() || null, canva: cv || null };
    const { error } = p ? await sb.from('posts').update(val).eq('id', p.id) : await sb.from('posts').insert(val);
    if (error) { err.textContent = 'Enregistrement refusé.'; return; }
    fermer(); rendu();
  } },
    el('div', { className: 'actions entete' }, el('h2', {}, p ? 'Modifier le post' : 'Nouveau post'), el('button', { type: 'button', className: 'btn btn-l', onclick: () => fermer() }, 'Fermer')),
    el('div', { className: 'grille' }, el('label', {}, 'Date', f.jour), el('label', {}, 'Espace', f.espace), el('label', {}, 'Réseau', f.reseau), el('label', {}, 'Format', f.format),
      el('label', { className: 'large' }, 'Client', f.client), el('label', { className: 'large' }, 'Sujet', f.sujet), el('label', { className: 'large' }, 'Texte', f.texte), el('label', { className: 'large' }, 'À vérifier', f.note), el('label', { className: 'large' }, 'Lien Canva (facultatif)', f.canva)),
    p && proprio() ? (() => { const zone = el('div', { className: 'pile' }); const etatV = el('span', { className: 'info', role: 'status' });
      const choix = el('input', { type: 'file', multiple: true, accept: 'image/*,video/mp4,video/quicktime' });
      const recharger = () => zone.replaceChildren(miniatures(p, { vide: 'Aucun visuel pour l’instant.', supprimer: recharger }));
      choix.addEventListener('change', async () => {
        for (const fi of [...choix.files]) {
          if (fi.size > 52428800) { etatV.textContent = '« ' + fi.name + ' » dépasse 50 Mo.'; continue; }
          etatV.textContent = 'Envoi de « ' + fi.name + ' »…';
          const nom = Date.now() + '-' + fi.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-100);
          const { error } = await sb.storage.from('visuels').upload(p.id + '/' + nom, fi, { contentType: fi.type || 'application/octet-stream', upsert: false });
          if (error) { etatV.textContent = 'Envoi refusé pour « ' + fi.name + ' ».'; console.error(error); continue; }
        }
        const l = await listerVisuels(p); await sb.from('posts').update({ nb_visuels: l.length }).eq('id', p.id); p.nb_visuels = l.length;
        if (!/refusé|dépasse/.test(etatV.textContent)) etatV.textContent = ''; choix.value = ''; recharger();
      });
      recharger();
      return el('div', { className: 'pile', style: 'margin-top:12px' }, el('b', {}, 'Visuels (images ou vidéos, 50 Mo max.)'), zone, el('div', { className: 'ligne' }, choix, etatV)); })() : el('p', { className: 'info' }, p ? '' : 'Enregistre le post pour ajouter ses visuels.'),
    err,
    el('div', { className: 'actions pied' }, el('button', { className: 'btn', type: 'submit' }, 'Enregistrer'),
      p && proprio() && el('button', { type: 'button', className: 'btn btn-danger', onclick: async () => { if (!window.confirm('Supprimer ce post ?')) return; await sb.from('posts').delete().eq('id', p.id); fermer(); rendu(); } }, 'Supprimer')));
  const voile = el('div', { className: 'voile', onclick: (e) => { if (e.target === voile) fermer(); } }, form);
  const fermer = () => voile.remove();
  document.body.append(voile);
}

/* ---------- graphiques Réseaux ---------- */
const nombre = (v) => { if (v == null) return null; const s = String(v).replace(/[\s  ]/g, '').replace(',', '.').replace('−', '-'); const m = s.match(/^[+-]?\d+(\.\d+)?/); if (!m) return null; let n = parseFloat(m[0]); if (/k$/i.test(s)) n *= 1000; if (/m$/i.test(s)) n *= 1e6; return n; };
const fmt = (n) => n == null ? '–' : n >= 10000 ? (n / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' k' : Math.round(n).toLocaleString('fr-FR');
function svgEl(tag, attrs = {}, ...enfants) { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(attrs).forEach(([k, v]) => { if (k === 'style') n.style.cssText = v; else n.setAttribute(k, String(v)); }); enfants.flat(Infinity).filter(Boolean).forEach((c) => n.append(typeof c === 'string' ? document.createTextNode(c) : c)); return n; }
function courbe(points, legende) {
  const W = 640, H = 220, g = 44, d = 16, h = 18, b = 30;
  if (points.length < 2) return el('p', { className: 'info' }, points.length ? 'Un seul relevé pour l’instant (' + fmt(points[0].v) + ' ' + legende + ' le ' + dateFr(points[0].jour) + '). La courbe se dessine dès le prochain relevé, demain matin.' : 'Pas encore de relevé pour ce compte.');
  const vs = points.map((p) => p.v), min = Math.min(...vs), max = Math.max(...vs), ecart = max - min || Math.max(1, max * 0.1);
  const t0 = new Date(points[0].jour).getTime(), t1 = new Date(points[points.length - 1].jour).getTime(), dt = t1 - t0 || 1;
  const X = (j) => g + (new Date(j).getTime() - t0) / dt * (W - g - d), Y = (v) => h + (1 - (v - (min - ecart * 0.1)) / (ecart * 1.2)) * (H - h - b);
  const chemin = points.map((p, i) => (i ? 'L' : 'M') + X(p.jour).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join(' ');
  const aire = chemin + ' L' + X(points[points.length - 1].jour).toFixed(1) + ' ' + (H - b) + ' L' + X(points[0].jour).toFixed(1) + ' ' + (H - b) + ' Z';
  const premier = points[0].v, dernier = points[points.length - 1].v, diff = dernier - premier;
  const s = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'graphe', role: 'img', 'aria-label': legende + ' : de ' + fmt(premier) + ' à ' + fmt(dernier) },
    [max, (max + min) / 2, min].map((v) => [svgEl('line', { x1: g, x2: W - d, y1: Y(v), y2: Y(v), class: 'graphe-grille' }), svgEl('text', { x: g - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'graphe-texte' }, fmt(v))]),
    svgEl('path', { d: aire, class: 'graphe-aire' }), svgEl('path', { d: chemin, class: 'graphe-ligne' }),
    points.map((p) => svgEl('circle', { cx: X(p.jour), cy: Y(p.v), r: 3.5, class: 'graphe-point' }, svgEl('title', {}, dateFr(p.jour) + ' : ' + fmt(p.v)))),
    svgEl('text', { x: g, y: H - 8, class: 'graphe-texte' }, dateFr(points[0].jour)), svgEl('text', { x: W - d, y: H - 8, 'text-anchor': 'end', class: 'graphe-texte' }, dateFr(points[points.length - 1].jour)));
  return el('div', {}, el('div', { className: 'ligne', style: 'gap:14px;margin-bottom:6px' }, el('b', { style: 'font-size:22px' }, fmt(dernier)), el('span', { className: 'info' }, legende),
    el('span', { className: 'pastille ' + (diff < 0 ? 'retard' : 'chaud') }, (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmt(Math.abs(diff)) + ' depuis le ' + dateFr(points[0].jour))), s);
}
async function blocEvolution(M) {
  const { data } = await sb.from('releves_historique').select('jour, donnees').eq('cle', 'meta').order('jour');
  const photos = (data || []).map((r) => ({ jour: r.jour, comptes: (r.donnees && r.donnees.comptes) || {} }));
  const bilan = etat.releves.bilan;
  const anciens = Array.isArray(bilan) ? bilan : Array.isArray(bilan && bilan.instantanes) ? bilan.instantanes : [];
  anciens.forEach((x) => { if (x && x.semaine && x.meta && !photos.some((p) => p.jour === x.semaine)) photos.push({ jour: x.semaine, comptes: x.meta.comptes || x.meta }); });
  photos.sort((a, b) => a.jour < b.jour ? -1 : 1);
  const NOMS = { ig: 'Instagram', fb: 'Facebook', li: 'LinkedIn', tt: 'TikTok' };
  const choix = [];
  Object.entries(M).forEach(([k, c]) => ['ig', 'fb', 'li', 'tt'].forEach((r) => { if (c[r]) { choix.push([k + '.' + r + '.vues', c.nom + ' · ' + NOMS[r] + ' · vues']); if (r === 'li' || r === 'tt') choix.push([k + '.' + r + '.total', c.nom + ' · ' + NOMS[r] + ' · abonnés']); } }));
  if (!choix.length) return null;
  const pointsDe = (cle) => { const [a, r2, m2] = cle.split('.'); return photos.filter((p) => nombre(((p.comptes[a] || {})[r2] || {})[m2]) != null).length; };
  if (!choix.some(([v]) => v === etat.serie)) etat.serie = choix.reduce((best, [v]) => pointsDe(v) > pointsDe(best) ? v : best, choix[0][0]);
  const [k, r, mesure] = etat.serie.split('.');
  const points = photos.map((p) => ({ jour: p.jour, v: nombre(((p.comptes[k] || {})[r] || {})[mesure]) })).filter((p) => p.v != null);
  const zone = el('div', {}, courbe(points, mesure === 'total' ? 'abonnés' : 'vues sur 30 jours'));
  const pastille = (actif, texte, cle) => el('button', { type: 'button', className: 'choix-pill' + (actif ? ' actif' : ''), 'aria-pressed': String(actif), onclick: () => { etat.serie = cle; rendu(); } }, texte);
  const clients = [...new Set(choix.map(([v]) => v.split('.')[0]))];
  const premierDe = (pred) => (choix.find(([v]) => pred(v.split('.'))) || [])[0];
  const choixClient = el('div', { className: 'choix-ligne' }, clients.map((c) => pastille(c === k, (M[c] && M[c].nom) || c, (r && premierDe(([a, r2, m2]) => a === c && r2 === r && m2 === mesure)) || premierDe(([a]) => a === c))));
  const reseaux = [...new Set(choix.map(([v]) => v.split('.')).filter(([a]) => a === k).map(([, r2]) => r2))];
  const choixReseau = el('div', { className: 'choix-ligne' }, reseaux.map((r2) => pastille(r2 === r, NOMS[r2], premierDe(([a, b, m2]) => a === k && b === r2 && m2 === mesure) || premierDe(([a, b]) => a === k && b === r2))));
  const mesures = choix.map(([v]) => v.split('.')).filter(([a, b]) => a === k && b === r).map(([, , m2]) => m2);
  const choixMesure = mesures.length > 1 ? el('div', { className: 'choix-ligne' }, mesures.map((m2) => pastille(m2 === mesure, m2 === 'total' ? 'Abonnés' : 'Vues', k + '.' + r + '.' + m2))) : null;
  return bloc('Évolution', photos.length + ' relevé' + (photos.length > 1 ? 's' : ''), el('div', { className: 'pile', style: 'gap:8px' }, choixClient, choixReseau, choixMesure), zone);
}

async function pageReseaux() {
  await chargerReleves();
  const R = etat.releves, M = (R.meta && R.meta.comptes) || {}, G = R.google || {}, S = R.site || {}, V = R.veilleuse || {};
  const NOMS = { fb: 'Facebook', ig: 'Instagram', li: 'LinkedIn', tt: 'TikTok' };
  const ligneReseau = (k, m) => el('div', { className: 'stat' }, el('span', { className: 'info' }, NOMS[k]),
    el('b', {}, k === 'li' || k === 'tt' ? (m.total || '–') + ' abonnés' : (m.vues || '–') + ' vues'),
    el('span', { className: 'info' }, [m.evol && m.evol + ' de vues', m.abonnes && m.abonnes + ' abonnés', k === 'li' && m.vues && m.vues + ' vues', k === 'tt' && m.jaime && m.jaime + ' j’aime'].filter(Boolean).join(' · ')));
  const ordre = ['bc', 'oes', 'ours', 'ao', 'cosette', 'banche', 'pharma', 'cn'];
  const evolution = await blocEvolution(M);
  return [el('main', {}, el('div', { className: 'tableau' },
    el('h1', { className: 'bonjour' }, 'Réseaux, site et Google'),
    el('p', { className: 'info' }, 'Statistiques gratuites relevées chaque matin, sur 30 jours' + (R.meta && R.meta.periode ? ' (' + R.meta.periode + ')' : '') + '. ' + luLe({ lu: R.meta && R.meta.__lu })),
    evolution,
    el('div', { className: 'grille-cartes' }, ordre.filter((k) => M[k]).map((k) => el('div', { className: 'carte' }, el('b', {}, M[k].nom),
      ['ig', 'fb', 'li', 'tt'].filter((r) => M[k][r]).map((r) => ligneReseau(r, M[k][r]))))),
    bloc('Google', luLe({ lu: G.__lu }),
      el('div', { className: 'grille-cartes' },
        Object.values(G.sc || {}).map((s) => el('div', { className: 'carte' }, el('b', {}, s.site), el('div', { className: 'stat' }, el('span', { className: 'info' }, 'Clics · apparitions (28 jours)'), el('b', {}, s.clics + ' · ' + s.impressions), el('span', { className: 'info' }, 'Taux de clic ' + s.ctr + ' · position moyenne ' + s.position)))),
        Object.values(G.avis || {}).map((a) => el('div', { className: 'carte' }, el('b', {}, a.nom), el('div', { className: 'stat' }, el('span', { className: 'info' }, 'Avis Google'), el('b', {}, '★ ' + a.note), el('span', { className: 'info' }, a.n + ' avis')))))),
    bloc('Site agence-origin.fr', luLe({ lu: S.__lu }),
      S.connexion ? el('p', { className: 'info' }, 'Reconnexion nécessaire à l’administration du site.') : el('div', { className: 'tuiles' },
        el('div', { className: 'tuile' }, el('span', {}, 'Visiteurs (30 jours)'), el('b', {}, String((S.enDirect || {}).visiteurs30 ?? '–'))),
        el('div', { className: 'tuile' }, el('span', {}, 'Pages vues'), el('b', {}, String((S.enDirect || {}).pagesVues ?? '–'))),
        el('div', { className: 'tuile' }, el('span', {}, 'Note SEO'), el('b', {}, (S.seo || {}).note || '–')),
        el('div', { className: 'tuile' }, el('span', {}, 'Pages indexées'), el('b', {}, (S.seo || {}).indexees || '–'))),
      (S.demandes || []).length ? el('div', { className: 'pile' }, el('p', { className: 'info' }, 'Dernières demandes reçues sur le site'), S.demandes.map((d) => el('div', { className: 'ligne-info' }, el('b', {}, d.nom), el('span', { className: 'info' }, d.service + ' · ' + dateFr(d.recue))))) : null),
    bloc('Veilleuse', luLe({ lu: V && V.__lu }),
      V && V.chiffres ? el('div', { className: 'tuiles' }, Object.entries({ nouveaux: 'Nouvelles inscrites', actifs: 'Actives', moderation: 'Modération', plantages: 'Plantages' }).map(([k, t]) => el('div', { className: 'tuile' }, el('span', {}, t), el('b', {}, String(V.chiffres[k] ?? '–')))))
        : el('p', { className: 'info' }, V && V.connexion ? 'Reconnexion à l’administration de Veilleuse nécessaire.' : 'Pas encore de chiffres relevés.'))))];
}


/* ---------- Festival : offres partenaires (stock des emplacements, ventes, historique des prix) ----------
   Données : espaces_contenu (cle 'festival') → donnees.partenaires_2027 = { source, offres, pools, ventes, prix_historique, questions }.
   offre : { n, nom, prix, fam, stock (null = quantité à clarifier), band (banderoles par vente), unite, el, prend ({ pool: nb } pour un stock partagé) } */
const ST_PART = { libre: ['Libre', '#F3F4F6', '#374151'], option: ['En option', '#FEF3C7', '#92400E'], confirme: ['Réservé', '#FDE7DF', '#9A3412'], paye: ['Payé', '#1B1725', '#FFFFFF'], complet: ['Complet', '#E5E7EB', '#4B5563'], flou: ['Quantité ?', '#FFF1EC', '#C83A61'] };
const FAM_PART = [['tout', 'Tout'], ['band', 'Banderoles'], ['scene', 'Scène'], ['ecran', 'Écrans'], ['video', 'Vidéo & live'], ['web', 'Réseaux'], ['objet', 'Objets & accès']];
const HOSPI_PART = { 500: [2, 1], 800: [3, 1], 1000: [4, 1], 1500: [6, 1], 2000: [8, 1], 2500: [10, 1], 3000: [12, 2], 4000: [16, 2], 5000: [20, 2], 6000: [22, 2], 8000: [32, 4], 10000: [36, 4] };
function calculPartenaires(P) {
  const offres = P.offres || [], pools = P.pools || {}, ventes = P.ventes || [];
  const ventesDe = (n) => ventes.filter((v) => v.offre === n);
  const qte = (n) => ventesDe(n).reduce((s, v) => s + (Number(v.qte) || 1), 0);
  const usage = {}; Object.keys(pools).forEach((k) => { usage[k] = 0; });
  offres.filter((o) => o.prend).forEach((o) => { const q = qte(o.n); Object.keys(o.prend).forEach((k) => { usage[k] = (usage[k] || 0) + o.prend[k] * q; }); });
  const parPool = (o, base) => Math.min(...Object.keys(o.prend).map((k) => Math.floor(((pools[k] || 0) - (base ? 0 : usage[k] || 0)) / o.prend[k])));
  const restant = (o) => o.prend ? Math.max(0, parPool(o, false)) : o.stock == null ? null : o.stock - qte(o.n);
  const total = (o) => o.prend ? parPool(o, true) : o.stock;
  const statut = (o) => { const r = restant(o), vs = ventesDe(o.n);
    if (r === 0) return !vs.length ? 'complet' : vs.every((v) => v.statut === 'paye') ? 'paye' : 'confirme';
    if (vs.some((v) => v.statut === 'option')) return 'option';
    if (vs.length) return 'confirme';
    return r == null ? 'flou' : 'libre'; };
  const connues = offres.filter((o) => !o.prend && o.stock != null);
  const sommePools = Object.values(pools).reduce((a, b) => a + b, 0), usePools = Object.values(usage).reduce((a, b) => a + b, 0);
  const vendu = ventes.filter((v) => v.statut !== 'option').reduce((s, v) => s + (Number(v.montant) || 0), 0);
  const encaisse = ventes.reduce((s, v) => s + (v.statut === 'paye' ? (Number(v.encaisse) || Number(v.montant) || 0) : (Number(v.encaisse) || 0)), 0);
  const band = (o) => o && o.band ? o.band : 0;
  return { offres, ventes, ventesDe, restant, total, statut, vendu, encaisse,
    potentiel: connues.reduce((s, o) => s + o.stock * o.prix, 0) + (Number(P.max_pools) || 0),
    nbTotal: connues.reduce((s, o) => s + o.stock, 0) + sommePools,
    nbLibres: connues.reduce((s, o) => s + Math.max(0, restant(o)), 0) + Math.max(0, sommePools - usePools),
    nbOptions: ventes.filter((v) => v.statut === 'option').length,
    bandTotal: connues.reduce((s, o) => s + band(o) * o.stock, 0),
    bandVendues: ventes.filter((v) => v.statut !== 'option').reduce((s, v) => s + band(offres.find((o) => o.n === v.offre)) * (Number(v.qte) || 1), 0),
    nbFlou: offres.filter((o) => !o.prend && o.stock == null).length };
}
async function sauverPartenaires(modif) { // relit la ligne juste avant d'écrire, pour ne rien écraser
  const { data, error } = await sb.from('espaces_contenu').select('donnees').eq('cle', 'festival').maybeSingle();
  if (error || !data) { alerteErreur(error || { message: 'Contenu du festival introuvable' }); return false; }
  const D = Object.assign({}, data.donnees || {}); const P = Object.assign({ ventes: [], historique: [] }, D.partenaires_2027 || {});
  modif(P); P.maj_le = new Date().toISOString(); D.partenaires_2027 = P;
  const { error: e2 } = await sb.from('espaces_contenu').update({ donnees: D }).eq('cle', 'festival');
  if (e2) { alerteErreur(e2); return false; }
  return true;
}
async function noterVentePartenaire(P, offreChoisie, vente) {
  const { data: fiches } = await sb.from('fiches_vue').select('id, nom').eq('espace', 'festival').eq('archivee', false).order('nom');
  const v = vente || {};
  const idListe = 'liste-partenaires-oes';
  const fEnt = el('input', { value: v.entreprise || '', list: idListe, placeholder: 'Nom de l’entreprise', required: true });
  const fOffre = el('select', {}, (P.offres || []).map((o) => el('option', { value: String(o.n), selected: (v.offre || offreChoisie) === o.n }, String(o.n).padStart(2, '0') + ' · ' + o.nom + ' · ' + euros(o.prix))));
  const fQte = el('input', { type: 'number', min: '1', step: '1', value: String(v.qte || 1) });
  const fMontant = el('input', { type: 'number', min: '0', step: '50', value: String(v.montant || '') });
  const fStatut = el('select', {}, [['option', 'En option (pas encore signé)'], ['confirme', 'Réservé (convention signée)'], ['paye', 'Payé']].map(([k, t]) => el('option', { value: k, selected: (v.statut || 'option') === k }, t)));
  const fEnc = el('input', { type: 'number', min: '0', step: '50', value: String(v.encaisse || ''), placeholder: 'si paiement partiel' });
  const fDate = el('input', { type: 'date', value: v.date || aujourdhui() });
  const fNote = el('input', { value: v.note || '', placeholder: 'Facultatif' });
  const err = el('p', { className: 'info', style: 'color:#9B2C1F;margin:0' });
  const prixAuto = () => { const o = (P.offres || []).find((x) => x.n === Number(fOffre.value)); if (o) fMontant.value = String(o.prix * (Number(fQte.value) || 1)); };
  fOffre.addEventListener('change', prixAuto); fQte.addEventListener('change', prixAuto); if (!v.montant) prixAuto();
  const champ = (t, n) => el('label', { className: 'champ' }, el('span', {}, t), n);
  const enregistrer = async () => {
    const ent = fEnt.value.trim(); if (!ent) { err.textContent = 'Indique l’entreprise.'; return; }
    const fi = (fiches || []).find((x) => normNom(x.nom) === normNom(ent));
    const n = { id: v.id || ('v' + Date.now()), date: fDate.value || aujourdhui(), entreprise: ent, fiche_id: fi ? fi.id : (v.fiche_id || null), offre: Number(fOffre.value), qte: Math.max(1, Number(fQte.value) || 1), montant: Number(fMontant.value) || 0, statut: fStatut.value, encaisse: Number(fEnc.value) || 0, note: fNote.value.trim() || null };
    const o = (P.offres || []).find((x) => x.n === n.offre), nomO = String(n.offre).padStart(2, '0') + ' · ' + (o ? o.nom : '');
    const ok = await sauverPartenaires((Q) => {
      Q.ventes = (Q.ventes || []).filter((x) => x.id !== n.id).concat([n]);
      Q.historique = (Q.historique || []).concat([{ quand: new Date().toISOString(), quoi: (vente ? 'Vente modifiée' : 'Vente notée') + ' · ' + ent + ' · ' + nomO + ' · ' + euros(n.montant) + ' · ' + ST_PART[n.statut][0] }]);
    });
    if (ok) { fermer(); rendu(); }
  };
  const supprimer = vente ? el('button', { type: 'button', className: 'btn btn-danger', onclick: async () => { if (!confirm('Retirer cette vente ?')) return;
    if (await sauverPartenaires((Q) => { Q.ventes = (Q.ventes || []).filter((x) => x.id !== v.id); Q.historique = (Q.historique || []).concat([{ quand: new Date().toISOString(), quoi: 'Vente retirée · ' + v.entreprise + ' · offre ' + v.offre }]); })) { fermer(); rendu(); } } }, 'Retirer') : null;
  const fermer = panneau(vente ? 'Modifier la vente' : 'Noter une vente', 'Partenaires 2027',
    el('div', { className: 'pile' }, el('datalist', { id: idListe }, (fiches || []).map((x) => el('option', { value: x.nom }))),
      champ('Entreprise', fEnt), champ('Offre', fOffre), el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:nowrap' }, champ('Quantité', fQte), champ('Montant TTC (€)', fMontant)),
      champ('Où en est-on ?', fStatut), el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:nowrap' }, champ('Déjà encaissé (€)', fEnc), champ('Date', fDate)), champ('Note', fNote), err),
    el('div', { className: 'ligne', style: 'justify-content:space-between;width:100%' }, supprimer || el('span'), el('button', { type: 'button', className: 'btn', style: 'background:#C83A61', onclick: enregistrer }, 'Enregistrer')));
}
function blocPartenaires2027(D) {
  const P = D.partenaires_2027;
  if (!P || !(P.offres || []).length) return null;
  const C = calculPartenaires(P);
  const FP = filtreTri('offres-partenaires', [...FAM_PART.map(([k, t]) => [k, t, k === 'tout' ? C.offres.length : C.offres.filter((o) => o.fam === k).length]), ['dispo', 'Disponibles', C.offres.filter((o) => { const r = C.restant(o); return r == null || r > 0; }).length], ['vendu', 'Vendues', C.offres.filter((o) => C.ventesDe(o.n).length).length], ['flou', 'Quantité ?', C.nbFlou]],
    [['num', 'Numéro'], ['prix', 'Prix croissant'], ['prixd', 'Prix décroissant'], ['restant', 'Plus de places restantes'], ['az', 'Nom A → Z']], '#C83A61');
  const fam = FAM_PART.some(([k]) => k === FP.f) ? FP.f : 'tout';
  const filtreSpecial = (o) => FP.f === 'dispo' ? (C.restant(o) == null || C.restant(o) > 0) : FP.f === 'vendu' ? C.ventesDe(o.n).length > 0 : FP.f === 'flou' ? (!o.prend && o.stock == null) : true;
  const triO = (a, b) => FP.t === 'prix' ? a.prix - b.prix || a.n - b.n : FP.t === 'prixd' ? b.prix - a.prix || a.n - b.n : FP.t === 'az' ? parNom(a.nom, b.nom) : FP.t === 'restant' ? ((C.restant(b) ?? -1) - (C.restant(a) ?? -1)) || a.n - b.n : a.n - b.n;
  const pct = C.potentiel ? Math.min(1, C.vendu / C.potentiel) : 0;
  const lignes = C.offres.filter((o) => fam === 'tout' || o.fam === fam).filter(filtreSpecial).slice().sort(triO).map((o) => {
    const r = C.restant(o), t = C.total(o), s = ST_PART[C.statut(o)], h = HOSPI_PART[o.prix] || [0, 0], vs = C.ventesDe(o.n);
    const unite = o.unite || 'emplacement';
    const reste = r == null ? 'quantité à clarifier' : t === 1 ? (r ? 'disponible' : 'vendu') : r + ' sur ' + t + ' ' + unite + (t > 1 ? 's' : '');
    const cases = t == null ? null : el('span', { className: 'part-cases', 'aria-hidden': 'true' }, Array.from({ length: Math.min(t, 10) }, (_, i) => el('i', { className: i < t - r ? 'pris' : '' })));
    return { cellules: [el('b', { className: 'part-num' }, String(o.n).padStart(2, '0')), el('div', {}, el('b', {}, o.nom), el('div', { className: 'info' }, o.el || '')), el('b', {}, euros(o.prix)),
      el('div', {}, cases, el('span', { className: 'info' }, reste)), el('span', { className: 'pastille', style: 'background:' + s[1] + ';color:' + s[2] }, s[0])],
      detail: el('div', { className: 'part-detail' },
        el('div', {}, el('span', { className: 'info' }, 'Mécénat / sponsoring'), el('p', {}, euros(o.prix - 50) + ' + 50 €')),
        el('div', {}, el('span', { className: 'info' }, 'Contreparties'), el('p', {}, h[0] + ' invitations · ' + h[1] + ' parking' + (h[1] > 1 ? 's' : ''))),
        o.band ? el('div', {}, el('span', { className: 'info' }, 'À produire'), el('p', {}, o.band + ' banderole' + (o.band > 1 ? 's' : '') + ' par vente')) : null,
        el('div', {}, el('span', { className: 'info' }, 'Acheteurs'), el('p', {}, vs.length ? vs.map((v) => v.entreprise + ' (' + ST_PART[v.statut][0].toLowerCase() + ')').join(', ') : 'Personne pour l’instant')),
        r !== 0 ? el('button', { type: 'button', className: 'btn btn-l mini', onclick: () => noterVentePartenaire(P, o.n) }, '+ Noter une vente') : null) };
  });
  const journal = (P.ventes || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const hist = (P.prix_historique || []);
  return el('section', { className: 'bloc blanc', id: 'partenaires' },
    el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('h3', {}, 'Offres partenaires 2027'),
      el('div', { className: 'ligne', style: 'gap:8px' }, el('span', { className: 'info' }, P.source || ''), el('button', { type: 'button', className: 'btn', style: 'background:#C83A61', onclick: () => noterVentePartenaire(P) }, '+ Noter une vente'))),
    el('div', { className: 'tuiles' },
      el('div', { className: 'tuile' }, el('span', {}, 'Vendu'), el('b', {}, euros(C.vendu)), el('span', {}, 'sur ' + euros(C.potentiel) + ' possibles · ' + Math.round(pct * 100) + ' %')),
      el('div', { className: 'tuile' }, el('span', {}, 'Encaissé'), el('b', {}, euros(C.encaisse)), el('span', {}, euros(Math.max(0, C.vendu - C.encaisse)) + ' à encaisser')),
      el('div', { className: 'tuile' }, el('span', {}, 'Emplacements libres'), el('b', {}, C.nbLibres + ' / ' + C.nbTotal), el('span', {}, C.nbOptions + ' en option')),
      el('div', { className: 'tuile' }, el('span', {}, 'Banderoles vendues'), el('b', {}, C.bandVendues + ' / ' + C.bandTotal), el('span', {}, C.nbFlou + ' offres sans quantité, hors total'))),
    el('div', { className: 'jauge-fond', style: 'margin:4px 0 2px' }, el('i', { style: 'width:' + Math.round(pct * 100) + '%;background:#C83A61' })),
    FP.barre,
    tableauNotion([['N°', '52px'], ['Offre'], ['Prix TTC', '110px'], ['Restant', '190px'], ['Statut', '120px']], lignes, 'Rien avec ce filtre.'),
    el('div', { className: 'grille-cartes' },
      el('div', { className: 'carte' }, el('b', {}, 'Journal des ventes'),
        journal.length ? el('div', { className: 'pile', style: 'gap:6px' }, journal.map((v) => { const o = C.offres.find((x) => x.n === v.offre) || {}; const s = ST_PART[v.statut] || ST_PART.option;
          return el('button', { type: 'button', className: 'ligne-info part-vente', onclick: () => noterVentePartenaire(P, v.offre, v) }, el('span', { className: 'info', style: 'width:52px;flex:none' }, dateCourte(v.date)),
            el('span', { style: 'flex:1;min-width:0;text-align:left' }, el('b', {}, v.entreprise), el('br'), el('span', { className: 'info' }, String(v.offre).padStart(2, '0') + ' · ' + (o.nom || '') + ((v.qte || 1) > 1 ? ' × ' + v.qte : ''))),
            el('span', { style: 'text-align:right' }, el('b', {}, euros(v.montant)), el('br'), el('span', { className: 'pastille', style: 'background:' + s[1] + ';color:' + s[2] }, s[0]))); }))
          : el('p', { className: 'info', style: 'margin:0' }, 'Aucune vente 2027 pour l’instant.')),
      el('div', { className: 'carte' }, el('b', {}, 'Historique des prix'),
        el('div', { className: 'pile', style: 'gap:8px' }, hist.map((x) => el('div', {}, el('div', { className: 'ligne', style: 'justify-content:space-between;flex-wrap:nowrap' }, el('span', {}, x.quoi), el('b', { style: 'flex:none;color:' + (x.sens < 0 ? '#B45309' : x.sens > 0 ? '#1B1725' : '#6B7280') }, x.ecart || '')), el('span', { className: 'info' }, x.quand + ' · ' + x.detail))))),
      (P.questions || []).length ? el('div', { className: 'carte' }, el('b', {}, 'À clarifier avant de vendre'),
        el('div', { className: 'pile', style: 'gap:6px' }, P.questions.map((q) => el('p', { className: 'desc', style: 'margin:0' }, el('b', { style: 'color:#C83A61' }, q.n + ' '), q.t)))) : null,
      (P.coquilles || []).length ? el('div', { className: 'carte' }, el('b', {}, 'Fautes à signaler à la commission'),
        el('div', { className: 'pile', style: 'gap:6px' }, P.coquilles.map((q) => el('p', { className: 'desc', style: 'margin:0' }, el('b', { style: 'color:#C83A61' }, 'p. ' + q.page + ' '), el('span', { className: 'info' }, '(offre ' + q.offre + ') '), '« ' + q.ecrit + ' » → ' + q.correct)))) : null),
    (P.historique || []).length ? el('details', {}, el('summary', { className: 'info', style: 'cursor:pointer' }, 'Historique des modifications (' + P.historique.length + ')'),
      el('div', { className: 'pile', style: 'gap:4px;margin-top:8px' }, P.historique.slice().reverse().map((x) => el('p', { className: 'info', style: 'margin:0' }, heureCourte(x.quand) + ' · ' + x.quoi)))) : null);
}

/* ---------- espaces : Festival, Brasserie, Agence ---------- */
async function pageEspaces() {
  const k = etat.espacePage || 'festival';
  const [{ data: c }] = await Promise.all([sb.from('espaces_contenu').select('*').eq('cle', k).maybeSingle()]);
  await chargerReleves();
  const D = (c && c.donnees) || {}, faits = (c && c.faits) || {}, M = (etat.releves.meta && etat.releves.meta.comptes) || {};
  const basculer = async (cle) => { const f = Object.assign({}, faits); if (f[cle]) delete f[cle]; else f[cle] = 1; await sb.from('espaces_contenu').update({ faits: f }).eq('cle', k); rendu(); };
  const coche = (cle, texte, extra) => el('label', { className: 'tache' + (faits[cle] ? ' faite' : '') }, el('input', { type: 'checkbox', checked: !!faits[cle], style: 'width:auto', onchange: () => basculer(cle) }), el('span', { style: 'flex:1' }, texte), extra || null);
  const resume = (cles) => el('div', { className: 'grille-cartes' }, cles.filter((x) => M[x]).map((x) => el('div', { className: 'carte' }, el('b', {}, M[x].nom),
    ['ig', 'fb', 'li', 'tt'].filter((r) => M[x][r]).map((r) => el('div', { className: 'stat' }, el('span', { className: 'info' }, { ig: 'Instagram', fb: 'Facebook', li: 'LinkedIn', tt: 'TikTok' }[r]),
      el('b', {}, (r === 'li' || r === 'tt') ? (M[x][r].total || '–') + ' abonnés' : (M[x][r].vues || '–') + ' vues'), el('span', { className: 'info' }, [M[x][r].evol, M[x][r].abonnes && M[x][r].abonnes + ' abonnés'].filter(Boolean).join(' · ')))))));
  const { count: nbFiches } = await sb.from('fiches_vue').select('id', { count: 'exact', head: true }).eq('espace', k === 'agence' ? 'agence' : k).eq('archivee', false);
  const lienCrm = el('button', { className: 'btn btn-l', type: 'button', onclick: () => { etat.page = 'crm'; etat.espace = k; etat.vue = 'tableau'; chargerFiches().then(rendu); } }, 'Voir les ' + (nbFiches || 0) + ' fiches dans Contacts');
  let corps = [];
  if (k === 'festival') {
    const j = D.ouverture ? Math.max(0, Math.ceil((new Date(D.ouverture + 'T12:00:00') - new Date()) / 86400000)) : null;
    const moisCourant = (() => { const n = new Date(); return (n.getFullYear() - 2026) * 12 + n.getMonth() - 11; })();
    const comm = D.commissions || [];
    const R = D.retroplanning || [], ic = Math.max(0, Math.min(R.length - 1, moisCourant));
    const nbPrio = comm.filter((x) => x.prioritaire && !faits['c:' + x.nom]).length, aTrouver = comm.filter((x) => /trouver|confirmer/i.test(x.referent + ' ' + x.prochaine));
    const ICOS = { 'Coordination': ['🧭', '#FDE7DF'], 'Bar bière': ['🍺', '#FCEFD2'], 'Bar cocktail': ['🍸', '#F7E1F0'], 'Catering': ['🍽️', '#E6F0FA'], 'Logistique': ['🚚', '#E4EEF7'], 'Banque (jetons)': ['🪙', '#FBF1D6'], 'Administratif': ['📋', '#EEF0F3'], 'Communication': ['📣', '#FDE4E4'], 'Programmation': ['🎤', '#EDE6FB'], 'Bénévoles': ['🙋', '#E3F4EC'], 'Partenaires': ['🤝', '#F1EBE2'], 'PMR, déchets & mobilité': ['♿', '#E3EEFB'] };
    const F = etat.releves.finances_festival || null, Sy = (F && F.synthese) || {};
    const budgetVide = !F || !(F.postes || []).some((x) => x.prevu || x.depense) && !Object.values(Sy).some((v) => typeof v === 'number' && v);
    const tf = R.reduce((a, m) => a + m.etapes.filter((e) => faits['r:' + m.mois + ':' + e]).length, 0), tt = R.reduce((a, m) => a + m.etapes.length, 0);
    const allerOnglet = (o) => () => { etat.ongletFest = o; rendu(); window.scrollTo(0, 0); };
    const tous = [
      el('div', { className: 'hero-esp' }, el('p', { className: 'surtitre', style: 'color:#C83A61' }, 'Festival Ours en Scène'), el('h1', { className: 'hero-titre' }, 'Un chef de projet par commission'),
        el('p', { className: 'info', style: 'font-size:16px;margin:8px 0 14px' }, comm.length + ' commissions, une prochaine étape chacune · ' + (D.lieu || 'Aix-les-Bains') + ' · 20 et 21 août 2027 (à confirmer)'),
        el('div', { className: 'ligne' }, el('button', { className: 'btn', style: 'background:#C83A61', onclick: () => { etat.page = 'cr'; etat.crEspace = 'festival'; rendu(); } }, 'Compte rendu de l’AG'), lienCrm)),
      el('section', { className: 'stats-esp' },
        carteStat('Avant le festival', el('span', { style: 'font-size:14px' }, '20 et 21 août 2027'), { sombre: true, clic: allerOnglet('retro'), anneau: anneau(j != null ? 1 - j / 365 : 0, '#CF3F66', '#4A4460', j != null ? 'J-' + j : '–', 88, true) }),
        carteStat('Commissions prioritaires', el('span', { className: 'info' }, 'sur ' + comm.length), { accent: '#CF3F66', clic: allerOnglet('commissions'), anneau: anneau(comm.length ? nbPrio / comm.length : 0, '#CF3F66', '#FCE7ED', String(nbPrio)) }),
        carteStat('Rétroplanning', grosChiffre(tf + '/' + tt, 'étapes', R[ic] ? R[ic].mois + ' : ' + R[ic].etapes.length + ' étape' + (R[ic].etapes.length > 1 ? 's' : '') + ' ce mois-ci' : ''), { accent: '#CF3F66', clic: allerOnglet('retro') }),
        carteStat('Référents à trouver', [grosChiffre(aTrouver.length)[0], el('div', { className: 'pastilles' }, comm.map((x) => el('span', { title: x.nom, style: 'background:' + (aTrouver.includes(x) ? '#CF3F66' : '#F3DCE3') })))], { accent: '#CF3F66', clic: allerOnglet('commissions') }),
        (() => { const P = D.partenaires_2027; if (!P || !(P.offres || []).length) return null; const C = calculPartenaires(P), p = C.potentiel ? C.vendu / C.potentiel : 0;
          return carteStat('Partenaires 2027', el('span', { className: 'info' }, euros(C.vendu) + ' sur ' + euros(C.potentiel) + ' · ' + C.nbLibres + ' places libres'), { accent: '#CF3F66', clic: allerOnglet('partenaires'), anneau: anneau(p, '#CF3F66', '#FCE7ED', Math.round(p * 100) + ' %') }); })(),
        carteReseaux(M, ['oes', 'ours'], '#CF3F66')),
      el('div', { id: 'budget' }), bloc('Budget 2027', F ? luLe({ lu: F.__lu }) : 'pas encore relevé',
        budgetVide ? el('p', { className: 'info' }, 'Le budget 2027 est encore vide dans ton classeur « Ours en Scène 2027 · recettes, dépenses et factures ». Dès que tu le remplis, les graphiques apparaissent ici (copie chaque matin).') : [
          el('div', { className: 'tuiles' }, [['Recettes encaissées', Sy.recettes_encaissees], ['Recettes attendues', Sy.recettes_attendues], ['Dépenses payées', Sy.depenses_payees], ['Dépenses à payer', Sy.depenses_a_payer]].map(([t, v]) => el('div', { className: 'tuile' }, el('span', {}, t), el('b', {}, euros(v))))),
          el('div', { className: 'tuiles' }, el('div', { className: 'tuile' + (Sy.resultat < 0 ? ' retard' : '') }, el('span', {}, 'Résultat prévisionnel'), el('b', {}, euros(Sy.resultat))), el('div', { className: 'tuile' }, el('span', {}, 'Budget prévu'), el('b', {}, euros(Sy.budget_prevu))),
            el('div', { className: 'tuile' + (Sy.factures_retard ? ' retard' : '') }, el('span', {}, 'Factures en retard'), el('b', {}, String(Sy.factures_retard || 0))), el('div', { className: 'tuile' }, el('span', {}, 'Reçus fiscaux à faire'), el('b', {}, String(Sy.recus_a_faire || 0)))),
          barresBudget((F.postes || []).filter((x) => x.prevu || x.depense), '#C83A61')],
        el('a', { href: 'https://claude.ai/artifact/TA3T8pd4MRPfoamvxC2X6B', target: '_blank', rel: 'noopener', className: 'info' }, 'Ouvrir le classeur des finances ↗')),
      blocPartenaires2027(D),
      el('section', { className: 'grille-commissions', id: 'commissions' }, comm.map((x, i) => { const ic2 = ICOS[x.nom] || ['⭐', '#F3F4F6'];
        return el('article', { className: 'commission', title: x.mission || '' },
          el('div', { className: 'ligne', style: 'gap:12px;flex-wrap:nowrap' }, el('span', { className: 'com-ico', style: 'background:' + ic2[1] }, ic2[0]),
            el('div', { style: 'flex:1;min-width:0' }, el('p', { className: 'com-num' }, 'Commission ' + String(i).padStart(2, '0')), el('p', { className: 'com-nom' }, x.nom)),
            el('span', { className: 'prio ' + (x.prioritaire ? 'p-urgent' : 'p-tard') }, x.prioritaire ? 'Priorité' : 'À suivre')),
          el('p', { className: 'com-ref' }, '👤 ' + x.referent),
          el('div', { className: 'com-etape' }, el('span', { className: 'info' }, 'Prochaine étape · '), coche('c:' + x.nom, x.prochaine))); })),
      el('section', { className: 'bloc blanc', id: 'retro' }, el('h2', { style: 'margin:0 0 4px' }, 'Rétroplanning 2027'), jauge(tf, tt, '#C83A61', 'Chaque étape déclenche des rappels à J-30, J-7 et J-1'),
        el('div', { className: 'retro-defile' }, el('div', { className: 'retro-grille', style: 'grid-template-columns:repeat(' + R.length + ',minmax(130px,1fr))' }, R.map((m, i) => { const fa = m.etapes.filter((e) => faits['r:' + m.mois + ':' + e]).length;
          return el('div', { className: 'retro-mois' + (i === ic ? ' actuel' : '') }, el('p', { className: 'retro-nom' }, m.mois.replace(/ 20\d\d$/, ''), i === ic ? el('span', { style: 'color:#CF3F66' }, ' · maintenant') : null),
            el('div', { className: 'retro-barre' }, el('i', { style: 'width:' + (m.etapes.length ? fa / m.etapes.length * 100 : 0) + '%' })),
            m.etapes.map((e) => el('label', { className: 'retro-etape' + (faits['r:' + m.mois + ':' + e] ? ' faite' : '') }, el('input', { type: 'checkbox', checked: !!faits['r:' + m.mois + ':' + e], onchange: () => basculer('r:' + m.mois + ':' + e) }), el('span', {}, e)))); }))))];
    const [hero, stats, , budget, part, , retro] = tous;
    const FC = filtreTri('commissions', [['tout', 'Toutes', comm.length], ['prio', 'Priorité', comm.filter((x) => x.prioritaire).length], ['suivre', 'À suivre', comm.filter((x) => !x.prioritaire).length], ['trouver', 'Référent à trouver', aTrouver.length], ['moi', 'Les miennes', comm.filter((x) => /toi|camille/i.test(x.referent)).length]],
      [['numero', 'Numéro de commission'], ['prio', 'Priorités d’abord'], ['az', 'Nom A → Z'], ['referent', 'Référent A → Z']], '#C83A61');
    const listeC = comm.map((x, i) => [x, i]).filter(([x]) => FC.f === 'tout' || (FC.f === 'prio' ? x.prioritaire : FC.f === 'suivre' ? !x.prioritaire : FC.f === 'trouver' ? aTrouver.includes(x) : /toi|camille/i.test(x.referent)))
      .sort((a, b) => FC.t === 'prio' ? (b[0].prioritaire ? 1 : 0) - (a[0].prioritaire ? 1 : 0) || a[1] - b[1] : FC.t === 'az' ? parNom(a[0].nom, b[0].nom) : FC.t === 'referent' ? parNom(a[0].referent, b[0].referent) : a[1] - b[1]);
    const grille = el('div', {}, FC.barre, listeC.length ? el('section', { className: 'grille-commissions', id: 'commissions' }, listeC.map(([x, i]) => { const ic2 = ICOS[x.nom] || ['⭐', '#F3F4F6'];
        return el('article', { className: 'commission', title: x.mission || '' },
          el('div', { className: 'ligne', style: 'gap:12px;flex-wrap:nowrap' }, el('span', { className: 'com-ico', style: 'background:' + ic2[1] }, ic2[0]),
            el('div', { style: 'flex:1;min-width:0' }, el('p', { className: 'com-num' }, 'Commission ' + String(i).padStart(2, '0')), el('p', { className: 'com-nom' }, x.nom)),
            el('span', { className: 'prio ' + (x.prioritaire ? 'p-urgent' : 'p-tard') }, x.prioritaire ? 'Priorité' : 'À suivre')),
          el('p', { className: 'com-ref' }, '👤 ' + x.referent),
          el('div', { className: 'com-etape' }, el('span', { className: 'info' }, 'Prochaine étape · '), coche('c:' + x.nom, x.prochaine))); })) : el('p', { className: 'info' }, 'Aucune commission dans ce filtre.'));
    const Pp = D.partenaires_2027, Cp = Pp && (Pp.offres || []).length ? calculPartenaires(Pp) : null;
    const ONG = [['commissions', '🧭 Commissions', comm.length], ['partenaires', '🤝 Partenaires', Cp ? Math.round(Cp.potentiel ? Cp.vendu / Cp.potentiel * 100 : 0) + ' %' : null], ['budget', '💶 Budget', null], ['retro', '🗓️ Rétroplanning', tf + '/' + tt]];
    const ong = ONG.some(([x]) => x === etat.ongletFest) ? etat.ongletFest : 'commissions';
    const nav = el('nav', { className: 'onglets onglets-fest', 'aria-label': 'Rubriques du festival' }, ONG.map(([x, t, n]) => el('button', { type: 'button', className: 'onglet', 'aria-pressed': String(ong === x), style: ong === x ? 'background:#C83A61;color:#FFFFFF;border-color:#C83A61' : '', onclick: allerOnglet(x) }, t, n != null ? el('span', { className: 'onglet-n' }, String(n)) : null)));
    corps = [hero, nav, ...({ commissions: [grille, stats], partenaires: [part || el('p', { className: 'info' }, 'Aucune offre partenaire chargée.')], budget: [budget], retro: [retro] })[ong]];

  } else if (k === 'brasserie') {
    const E = D.etiquettes || {};
    const jE = E.livraison ? Math.ceil((new Date(E.livraison + 'T12:00:00') - new Date()) / 86400000) : null;
    const eF = (E.etapes || []).filter((e, i) => faits['e:' + i]).length, eT = (E.etapes || []).length;
    const jP = D.prise_de_poste ? Math.ceil((new Date(D.prise_de_poste + 'T12:00:00') - new Date()) / 86400000) : null;
    corps = [
      el('div', { className: 'hero-esp' }, el('p', { className: 'surtitre', style: 'color:#7A5A10' }, 'Brasserie Caquot'), el('h1', { className: 'hero-titre' }, 'Communication et événementiel'),
        el('p', { className: 'info', style: 'font-size:16px;margin:8px 0 14px' }, 'Entrelacs · bio et local · 10 ans en 2027'), el('div', { className: 'ligne' }, el('button', { className: 'btn', style: 'background:#B8862F', onclick: () => { etat.page = 'cr'; etat.crEspace = 'brasserie'; rendu(); } }, 'Compte rendu du lundi'), lienCrm)),
      el('section', { className: 'stats-esp' },
        carteStat('Prise de poste', el('span', { style: 'font-size:14px' }, D.prise_de_poste ? dateFr(D.prise_de_poste) : ''), { sombre: true, anneau: anneau(jP != null ? 1 - jP / 60 : 0, '#D4A24C', '#4A3A20', jP != null ? (jP > 0 ? 'J-' + jP : '✓') : '–', 88, true) }),
        carteStat('Étiquettes cadeaux', el('span', { className: 'info' }, jE != null ? (jE >= 0 ? 'livraison dans ' + jE + ' j' : 'livraison passée') : ''), { accent: '#B8862F', clic: versBloc('etiquettes'), anneau: anneau(eT ? eF / eT : 0, '#B8862F', '#F5EAD3', eF + '/' + eT) }),
        carteStat('Chantiers', grosChiffre((D.chantiers || []).length, 'en cours'), { accent: '#B8862F', clic: versBloc('chantiers') }),
        carteReseaux(M, ['bc', 'ours'], '#B8862F')),
      el('div', { id: 'etiquettes' }), bloc('Campagne étiquettes personnalisées', E.livraison ? 'livraison ' + dateFr(E.livraison) : null, jauge((E.etapes || []).filter((e, i) => faits['e:' + i]).length, (E.etapes || []).length, '#B8862F', 'Avancement'), (E.etapes || []).map((e, i) => coche('e:' + i, e))),
      el('div', { id: 'chantiers' }), bloc('Chantiers', null, el('div', { className: 'grille-cartes' }, (D.chantiers || []).map((t) => el('div', { className: 'carte' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('b', {}, t.titre), el('span', { className: 'pastille froid' }, t.chiffre)), el('span', { className: 'desc' }, t.texte), coche('t:' + t.titre, '→ ' + t.action))))),
      bloc('Plan de com 2027', null, el('div', { className: 'pile' }, (D.plan_com || []).map((p) => el('div', { className: 'evt' }, el('span', { className: 'heure' }, p.mois), el('span', {}, p.theme))))),
      bloc('Règles à respecter', null, el('div', { className: 'pile' }, (D.regles || []).map((r) => el('p', { className: 'note-post regle' }, '• ' + r)))),
      bloc('Gamme', null, el('div', { className: 'ligne' }, (D.gamme || []).map((g) => el('span', { className: 'pastille tiede' }, g)))),
      bloc('Réseaux de la brasserie', null, resume(['bc']))];
  } else {
    const A = etat.releves.abby || {}, S = etat.releves.site || {}, cpt = A.compteurs || {}, FA = etat.releves.finances_agence || {};
    const somme = (l, f) => l.filter(f).reduce((a, x) => a + (Number(x.montant) || 0), 0);
    const dvA = FA.devis || [], fcA = FA.factures || [], prj = (FA.projets || []).filter((x) => x.ca || x.couts || x.marge);
    const attente = somme(dvA, (d) => d.statut === 'Envoyé'), aEncaisser = somme(fcA, (f) => /attente|retard/i.test(f.statut)), retard = somme(fcA, (f) => /retard/i.test(f.statut));
    const parStatut = {}; dvA.forEach((d) => { parStatut[d.statut] = (parStatut[d.statut] || 0) + (Number(d.montant) || 0); });
    const COLS = { 'Envoyé': '#B8862F', 'Signé': '#1B1725', 'Refusé': '#C7C2BC', 'Expiré': '#E0D6CC', 'Brouillon': '#EFE7DF' };
    const totDv = Object.values(parStatut).reduce((a, b) => a + b, 0);
    let acc = 0; const C = 2 * Math.PI * 40;
    const donut = totDv ? el('div', { className: 'ligne', style: 'gap:18px;align-items:center' },
      el('div', { className: 'anneau-boite', style: 'width:150px;height:150px' }, svgEl('svg', { viewBox: '0 0 100 100', width: 150, height: 150, role: 'img', 'aria-label': 'Montant des devis par statut' },
        svgEl('circle', { cx: 50, cy: 50, r: 40, fill: 'none', stroke: '#F3EEE9', 'stroke-width': 14 }),
        Object.entries(parStatut).map(([st, v]) => { const l = v / totDv * C; const c = svgEl('circle', { cx: 50, cy: 50, r: 40, fill: 'none', stroke: COLS[st] || '#B4486E', 'stroke-width': 14, 'stroke-dasharray': l.toFixed(1) + ' ' + C.toFixed(1), 'stroke-dashoffset': (-acc).toFixed(1), transform: 'rotate(-90 50 50)' }, svgEl('title', {}, st + ' : ' + euros(v))); acc += l; return c; })),
        el('span', { className: 'anneau-centre', style: 'font-size:15px' }, euros(totDv))),
      el('div', { className: 'pile', style: 'gap:6px' }, Object.entries(parStatut).map(([st, v]) => el('div', { className: 'ligne', style: 'gap:8px' }, el('i', { className: 'point', style: 'background:' + (COLS[st] || '#B4486E') }), el('span', {}, st), el('b', {}, euros(v)))))) : null;
    const mxP = Math.max(1, ...prj.map((x) => Math.max(x.ca || 0, x.couts || 0)));
    corps = [
      el('div', { className: 'hero-esp' }, el('p', { className: 'surtitre', style: 'color:#8A2F55' }, 'Agence Origin'), el('h1', { className: 'hero-titre' }, 'Ton agence en un coup d’œil'), el('p', { className: 'info', style: 'font-size:16px;margin:8px 0 0' }, 'Chiffre d’affaires, devis, factures et marges · ' + (FA.__lu ? luLe({ lu: FA.__lu }) : 'compta relevée chaque matin'))),
      (() => {
        const co = A.compteurs || {}, sg = +co.signes || 0, rf = +co.refuses || 0, at = +co.attente || 0, dec = sg + rf, taux = dec ? Math.round(sg / dec * 100) : 0;
        const env = [...(FA.devis || []), ...(A.devis || [])].filter((d) => d.statut === 'Envoyé' && d.fin);
        const proche = env.map((d) => Math.ceil((new Date(d.fin + 'T23:59:00') - new Date()) / 86400000)).sort((a, b) => a - b)[0];
        const totE = SITES_CHANTIER.reduce((t, x) => t + x.etapes, 0), faitesE = SITES_CHANTIER.reduce((t, x) => t + x.faites, 0), av = totE ? Math.round(faitesE / totE * 100) : 0;
        const COUL = [['#F4DEE4', '#4E2236'], ['#F6E7C1', '#5A4410'], ['#ECE3DD', '#3B2A22'], ['#E4E4F7', '#2F2F6B'], ['#F5E1D6', '#6B3416']];
        return el('section', { className: 'stats-esp' },
          carteStat('Clients suivis', el('div', {}, el('b', { className: 'gros-chiffre' }, String(CLIENTS_CM.length)),
            el('div', { className: 'avatars' }, CLIENTS_CM.map((n, i) => el('span', { className: 'avatar-mini', title: n, style: 'background:' + COUL[i % 5][0] + ';color:' + COUL[i % 5][1] }, n.split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).slice(-2).map((w) => w[0].toUpperCase()).join(''))))), { accent: '#B4486E', clic: () => { etat.page = 'crm'; rendu(); } }),
          carteStat('Devis signés', el('span', { style: 'font-size:14px' }, sg + ' sur ' + dec + ' devis tranchés'), { anneau: anneau(taux / 100, '#B4536F', '#F4DEE4', taux + ' %', 86), clic: versBloc('docs-abby') }),
          carteStat('Devis en attente', el('div', {}, el('b', { className: 'gros-chiffre' }, String(at)), el('div', { style: 'color:#8A2A12;font-weight:500;font-size:13px' }, proche != null ? (proche <= 0 ? 'un devis expire aujourd’hui' : 'le premier expire dans ' + proche + ' jour' + (proche > 1 ? 's' : '')) : 'rien en attente')), { accent: '#B4486E', clic: versBloc('docs-abby') }),
          carteStat('Sites en chantier', el('div', {}, el('b', { className: 'gros-chiffre' }, String(SITES_CHANTIER.length)), jauge(faitesE, totE, '#B4536F', av + ' % des étapes faites')), { accent: '#B4486E', clic: () => window.open('https://agence-origin.fr/admin', '_blank', 'noopener') }));
      })(),
      el('section', { className: 'stats-esp' },
        carteStat('CA du mois', grosChiffre(euros((FA.ca || {}).mois), null, (FA.ca || {}).mois_precedent != null ? 'mois dernier : ' + euros(FA.ca.mois_precedent) : ''), { sombre: true, clic: () => window.open('https://app.abby.fr/v2/billing/documents/invoices', '_blank', 'noopener') }),
        carteStat('CA de l’année', grosChiffre(euros((FA.ca || {}).annee)), { accent: '#B4486E', clic: () => window.open('https://app.abby.fr/v2/billing/documents/invoices', '_blank', 'noopener') }),
        carteStat('Devis en attente', grosChiffre(euros(attente), null, (cpt.attente ?? dvA.filter((d) => d.statut === 'Envoyé').length) + ' devis envoyés'), { accent: '#B4486E', clic: versBloc('docs-abby') }),
        carteStat('À encaisser', grosChiffre(euros(aEncaisser), null, retard ? euros(retard) + ' en retard' : 'aucune facture en retard'), { accent: retard ? '#B42318' : '#B4486E', clic: versBloc('docs-abby') })),
      el('div', { className: 'deux-col' },
        el('div', { className: 'col' }, bloc('Devis par statut (montants)', dvA.length + ' devis', donut || el('p', { className: 'info' }, 'Les montants arrivent avec le prochain relevé du matin.'))),
        el('div', { className: 'col' }, bloc('Marge par projet (Notion)', prj.length + ' projets', prj.length ? el('div', { className: 'pile', style: 'gap:10px' }, prj.slice(0, 8).map((x) => el('div', { className: 'budget-ligne' },
          el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('span', {}, x.nom), el('b', { style: 'color:' + ((x.marge || 0) < 0 ? '#B42318' : 'inherit') }, euros(x.marge))),
          el('div', { className: 'budget-barre' }, el('i', { className: 'prevu', style: 'width:' + ((x.ca || 0) / mxP * 100) + '%' }), el('i', { className: 'depense', style: 'width:' + ((x.couts || 0) / mxP * 100) + '%;background:#B4486E' })),
          el('span', { className: 'info' }, 'CA ' + euros(x.ca) + ' · coûts ' + euros(x.couts))))) : el('p', { className: 'info' }, 'Les marges arrivent avec la prochaine copie du matin.')))),
      el('div', { className: 'tuiles' }, el('div', { className: 'tuile' }, el('span', {}, 'Devis en attente'), el('b', {}, String(cpt.attente ?? '–'))),
        el('div', { className: 'tuile' }, el('span', {}, 'Devis signés'), el('b', {}, String(cpt.signes ?? '–'))),
        el('div', { className: 'tuile' }, el('span', {}, 'Visiteurs du site (30 j)'), el('b', {}, String((S.enDirect || {}).visiteurs30 ?? '–'))),
        el('div', { className: 'tuile' }, el('span', {}, 'Note SEO'), el('b', {}, (S.seo || {}).note || '–'))),
      (() => { const dv = A.devis || []; const st = {}; dv.forEach((d) => { st[d.statut] = (st[d.statut] || 0) + 1; }); const e = Object.entries(st); const mx = Math.max(1, ...e.map(([, n]) => n));
        const col = { 'Envoyé': '#B8862F', 'Signé': '#1B1725', 'Accepté': '#1B1725', 'Refusé': '#9CA3AF', 'Brouillon': '#D1D5DB' };
        return e.length ? bloc('Devis récents par statut', String(dv.length), el('div', { className: 'pile', style: 'gap:9px' }, e.map(([t, n]) => el('div', { className: 'barre-h' }, el('span', {}, t), el('div', {}, el('i', { style: 'width:' + Math.round(n / mx * 100) + '%;background:' + (col[t] || '#B4486E') })), el('b', {}, String(n)))))) : null; })(),
      el('div', { className: 'ligne' }, lienCrm, el('a', { className: 'btn btn-l', href: D.admin || 'https://agence-origin.fr/admin', target: '_blank', rel: 'noopener' }, 'Administration du site ↗')),
      (S.aFaire || []).length ? bloc('À faire sur le site', luLe({ lu: S.__lu }), el('div', { className: 'pile' }, S.aFaire.map((x) => el('a', { className: 'ligne-info', href: x.lien, target: '_blank', rel: 'noopener' }, el('b', {}, x.n + ' · ' + x.texte), el('span', { className: 'info' }, x.ou))))) : null,
      el('div', { id: 'docs-abby' }), bloc('Devis et factures récents (Abby)', luLe({ lu: A.__lu }), el('div', { className: 'pile' }, [...(FA.devis || A.devis || []).map((d) => ['Devis', d]), ...(FA.factures || A.factures || []).map((d) => ['Facture', d])].map(([t, d]) =>
        el('div', { className: 'ligne-info' }, el('b', {}, t + ' ' + d.num + ' · ' + d.client + (d.montant != null ? ' · ' + euros(d.montant) : '')), el('span', { className: 'info' }, d.statut + ' · ' + dateFr(d.date) + (d.fin && d.statut === 'Envoyé' ? ' · expire le ' + dateFr(d.fin) : '')))))),
      bloc('Clients en community management', (etat.releves.meta && etat.releves.meta.periode) || '30 derniers jours', tableauStatsCM(M, ['ao', 'cosette', 'banche', 'pharma', 'cn']))];
  }
  return [el('nav', { className: 'onglets sous' }, [['festival', 'Ours en Scène', '#C83A61'], ['brasserie', 'Brasserie Caquot', '#B8862F'], ['agence', 'Agence Origin', '#B4486E']].map(([cle, t, col]) =>
      el('button', { className: 'onglet', 'aria-pressed': String(k === cle), style: k === cle ? 'background:' + col : '', onclick: () => { etat.espacePage = cle; rendu(); } }, t))),
    el('main', {}, el('div', { className: 'tableau' }, ...corps.filter(Boolean)))];
}

/* ---------- petits graphiques réutilisables ---------- */
function jauge(fait, total, couleur, texte) {
  const pc = total ? Math.round(fait / total * 100) : 0;
  return el('div', { className: 'progres' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('span', { className: 'info' }, texte || ''), el('b', {}, fait + '/' + total + ' · ' + pc + ' %')),
    el('div', { className: 'jauge-fond' }, el('i', { style: 'width:' + pc + '%;background:' + (couleur || '#1B1725') })));
}
function colonnes(items, couleur) { // items : [{ t, fait, total, actuel }]
  const max = Math.max(1, ...items.map((x) => x.total));
  return el('div', { className: 'histo' }, items.map((x) => el('div', { className: 'histo-col' + (x.actuel ? ' actuelle' : ''), title: x.t + ' : ' + x.fait + '/' + x.total },
    el('div', { className: 'histo-barre', style: 'height:' + Math.round(x.total / max * 100) + '%' }, el('i', { style: 'height:' + (x.total ? Math.round(x.fait / x.total * 100) : 0) + '%;background:' + couleur })),
    el('span', {}, x.t))));
}

/* ---------- cartes de statistiques façon maquette ---------- */
const euros = (n) => (n == null || isNaN(n)) ? '–' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
const CLIENTS_CM = ['Un brin de Cosette', 'Restaurant La Banche', 'Charcutier du Nivolet', 'Grési Paysage', 'Pharmacie Les Grands Moulins'];
const SITES_CHANTIER = [{ nom: 'Site Charcutier du Nivolet', etapes: 7, faites: 3 }, { nom: 'Site Restaurant Chez Pejo', etapes: 7, faites: 0 }];
const nbStat = (v) => { if (v == null || v === '') return null; const t = String(v).replace(/\s| /g, '').replace(',', '.').replace('−', '-'); const m = t.match(/^([+-]?[\d.]+)(k)?/i); return m ? parseFloat(m[1]) * (m[2] ? 1000 : 1) : null; };
function tableauStatsCM(M, cles) {
  const RS = { ig: 'Instagram', fb: 'Facebook', li: 'LinkedIn', tt: 'TikTok' };
  const lignes = [];
  const ATTENDUS = { ao: ['li', 'tt', 'fb', 'ig'], cosette: ['ig', 'fb'], banche: ['fb', 'ig'], pharma: ['fb', 'ig'], cn: ['li', 'fb', 'ig'] };
  const NOMS = { ao: 'Agence Origin', cosette: 'Un brin de Cosette', banche: 'Restaurant La Banche', pharma: 'Pharmacie Les Grands Moulins', cn: 'Charcutier du Nivolet' };
  cles.forEach((k) => { const c = M[k] || {}; const rs = [...new Set([...(ATTENDUS[k] || []), ...['ig', 'fb', 'li', 'tt'].filter((r) => c[r])])];
    rs.forEach((r) => lignes.push({ k, r, nom: c.nom || NOMS[k] || k, d: c[r] || null })); });
  const mxV = Math.max(1, ...lignes.map((l) => (l.d && nbStat(l.d.vues)) || 0));
  const evo = (v) => { const n = nbStat(v); return v ? el('span', { className: 'evo ' + (n > 0 ? 'hausse' : n < 0 ? 'baisse' : '') }, (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '') + String(v).replace(/^[+−-]/, '')) : el('span', { className: 'info' }, '–'); };
  let prec = '';
  return tableauNotion([['Client'], ['Réseau'], ['Vues (30 j)'], ['Évolution'], ['Abonnés gagnés'], ['Perdus'], ['Total abonnés']], lignes.map((l) => {
    const premier = l.nom !== prec; prec = l.nom;
    if (!l.d) return { classe: premier ? 'groupe-debut' : '', cellules: [premier ? el('b', {}, l.nom) : '', RS[l.r], el('span', { className: 'info', style: 'font-style:italic' }, 'arrive avec le relevé du lundi'), '', '', '', ''] };
    const v = nbStat(l.d.vues);
    return { classe: premier ? 'groupe-debut' : '', cellules: [premier ? el('b', {}, l.nom) : '', RS[l.r],
      l.d.vues != null && l.d.vues !== '' ? el('div', { className: 'cellule-barre' }, el('span', {}, l.d.vues), el('i', { style: 'width:' + Math.max(3, Math.round((v || 0) / mxV * 100)) + '%' })) : el('span', { className: 'info' }, '–'),
      evo(l.d.evol), l.d.abonnes || '–', l.d.perdus != null && l.d.perdus !== '' ? (nbStat(l.d.perdus) ? '−' + String(l.d.perdus).replace(/^[−-]/, '') : '0') : '–', l.d.total || '–'] };
  }), 'Les statistiques arrivent avec le relevé du lundi.');
}
function anneau(pct, couleur, fond, centre, taille = 88, clair) {
  const c = 2 * Math.PI * 40, v = Math.max(0, Math.min(1, pct || 0));
  return el('div', { className: 'anneau-boite', style: 'width:' + taille + 'px;height:' + taille + 'px' },
    svgEl('svg', { viewBox: '0 0 100 100', width: taille, height: taille, 'aria-hidden': 'true' },
      svgEl('circle', { cx: 50, cy: 50, r: 40, fill: 'none', stroke: fond, 'stroke-width': 10 }),
      v > 0 && svgEl('circle', { cx: 50, cy: 50, r: 40, fill: 'none', stroke: couleur, 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-dasharray': (c * v).toFixed(1) + ' ' + c.toFixed(1), transform: 'rotate(-90 50 50)' })),
    el('span', { className: 'anneau-centre' + (clair ? ' clair' : '') }, centre));
}
const versBloc = (id) => () => { const n = document.getElementById(id); if (n) n.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
const carteStat = (titre, contenu, opts = {}) => el('div', { className: 'carte-stat' + (opts.sombre ? ' sombre' : '') + (opts.clic ? ' carte-clic' : ''), style: opts.accent ? '--accent:' + opts.accent : '', role: opts.clic ? 'button' : null, tabIndex: opts.clic ? 0 : null, onclick: opts.clic || null, onkeydown: opts.clic ? (e) => { if (e.key === 'Enter') opts.clic(); } : null }, opts.anneau || null,
  el('div', { style: 'min-width:0;flex:1' }, el('span', { className: 'surtitre' }, titre), contenu));
const grosChiffre = (v, unite, sous) => [el('p', { className: 'gros-chiffre' }, String(v), unite ? el('span', {}, ' ' + unite) : null), sous ? el('p', { className: 'info', style: 'margin:6px 0 0' }, sous) : null];
function carteReseaux(M, cles, accent) {
  const l = [];
  cles.forEach((k) => { const m = M[k]; if (!m) return; [['ig', 'Instagram'], ['fb', 'Facebook'], ['li', 'LinkedIn'], ['tt', 'TikTok']].forEach(([r, n]) => { if (m[r]) l.push({ nom: (cles.length > 1 ? ({ oes: 'Festival', ours: 'Ours Event', bc: 'Brasserie' }[k] || m.nom) + ' · ' : '') + n, v: r === 'li' || r === 'tt' ? (m[r].total || '–') + ' abonnés' : (m[r].vues || '–') + ' vues', s: [m[r].abonnes && m[r].abonnes + ' abonnés', m[r].evol].filter(Boolean).join(' · ') }); }); });
  return carteStat('Réseaux · 30 jours', l.length ? l.slice(0, 6).map((x) => el('div', { className: 'res-ligne' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('span', {}, x.nom), el('b', {}, x.v)), x.s ? el('span', { className: 'info' }, x.s) : null)) : el('p', { className: 'info' }, 'Relevé le lundi.'), { accent, clic: () => { etat.page = 'reseaux'; rendu(); } });
}
function barresBudget(postes, couleur) { // [{ poste, prevu, depense }]
  const mx = Math.max(1, ...postes.map((x) => Math.max(x.prevu || 0, x.depense || 0)));
  return el('div', { className: 'pile', style: 'gap:10px' }, postes.map((x) => { const dep = x.depense || 0, pr = x.prevu || 0, trop = pr && dep > pr;
    return el('div', { className: 'budget-ligne' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('span', {}, x.poste), el('span', { className: 'info' }, euros(dep) + ' / ' + (pr ? euros(pr) : 'non budgété'))),
      el('div', { className: 'budget-barre' }, el('i', { className: 'prevu', style: 'width:' + (pr / mx * 100) + '%' }), el('i', { className: 'depense', style: 'width:' + (dep / mx * 100) + '%;background:' + (trop ? '#B42318' : couleur) }))); }));
}

/* ---------- recherche partout ---------- */
async function pageRecherche() {
  const r = (etat.rechercheGlobale || '').trim();
  const champ = el('input', { type: 'search', placeholder: 'Chercher partout : client, personne, post, tâche, question, carnet…', value: r, oninput: (e) => { etat.rechercheGlobale = e.target.value; clearTimeout(etat.tRech); etat.tRech = setTimeout(rendu, 300); } });
  let res = [];
  if (r.length >= 2) {
    const motif = '%' + r.replace(/[%_,()]/g, ' ') + '%';
    const ou = (cols) => cols.map((c) => c + '.ilike.' + motif).join(',');
    const reqs = [sb.from('fiches_vue').select('id, espace, nom, description, prochaine_action, etape, chaleur, source, echeance, montant, archivee').or(ou(['nom', 'description', 'prochaine_action', 'source'])).limit(20),
      sb.from('posts').select('id, jour, espace, client, reseau, format, sujet, texte, note, publie').or(ou(['sujet', 'texte', 'client'])).limit(20)];
    if (proprio()) reqs.push(sb.from('personnes').select('id, section, groupe, nom, role, sujet').or(ou(['nom', 'role', 'sujet', 'savoir'])).limit(20), sb.from('taches').select('id, texte, echeance, faite').ilike('texte', motif).limit(20));
    if (proprio()) reqs.push(sb.from('carnet').select('cle, titre, espace, notes, medias, maj_le').or(ou(['titre', 'notes'])).order('maj_le', { ascending: false }).limit(20), sb.from('questions').select('*').or(ou(['texte', 'titre', 'reponse', 'contexte', 'a_qui'])).limit(20));
    const [f, p, pe, t, cn, qs] = await Promise.all(reqs);
    const ouvrirCarnetCle = async (x) => { if (/^question:/.test(x.cle)) { const { data: q } = await sb.from('questions').select('*').eq('id', x.cle.slice(9)).maybeSingle(); if (q) return ouvrirQuestion(q); } pageCarnetDe({ cle: x.cle, espace: x.espace }, x.titre || 'Carnet', '📓 Carnet', [], []); };
    res = [
      (f.data || []).length && bloc('Clients suivis', String(f.data.length), el('div', { className: 'pile' }, f.data.map((x) => el('button', { className: 'carte', onclick: () => { etat.espace = x.espace; ouvrirFiche(x); } }, el('div', { className: 'ligne' }, chip(x.espace), el('b', {}, x.nom)), x.description && el('span', { className: 'desc' }, x.description), x.prochaine_action && el('span', { className: 'action' }, '→ ' + x.prochaine_action))))),
      (p.data || []).length && bloc('Posts', String(p.data.length), el('div', { className: 'pile' }, p.data.map((x) => el('button', { className: 'carte', onclick: () => modifierPost(x) }, el('b', {}, x.sujet), el('span', { className: 'info' }, dateFr(x.jour) + ' · ' + x.reseau + (x.client ? ' · ' + x.client : '')))))),
      pe && (pe.data || []).length && bloc('Contacts', String(pe.data.length), el('div', { className: 'pile' }, pe.data.map((x) => el('button', { className: 'carte', onclick: async () => { etat.page = 'crm'; etat.ongletContacts = SECTIONS_ENT(x.section, x.groupe) === 'autres' ? 'autres' : null; if (SECTIONS_ENT(x.section, x.groupe) !== 'autres') etat.espace = SECTIONS_ENT(x.section, x.groupe); etat.recherche = x.nom; await chargerFiches(); rendu(); } }, el('b', {}, x.nom), el('span', { className: 'info' }, [x.role, x.groupe].filter(Boolean).join(' · ')))))),
      t && (t.data || []).length && bloc('Tâches', String(t.data.length), el('div', { className: 'pile' }, t.data.map((x) => el('div', { className: 'tache' + (x.faite ? ' faite' : '') }, el('span', { style: 'flex:1' }, x.texte), x.echeance && el('span', { className: 'pastille froid' }, dateFr(x.echeance)))))),
      qs && (qs.data || []).length && bloc('Questions', String(qs.data.length), el('div', { className: 'pile' }, qs.data.map((q) => el('button', { className: 'qt qt-' + q.statut, style: '--c:' + vif(kEnt(q.espace)), onclick: () => ouvrirQuestion(q) }, el('span', { className: 'qt-ico' }, q.icone || '❓'), el('span', { className: 'qt-corps' }, el('span', { className: 'qt-titre' }, titreQ(q)), el('small', { className: 'qt-q' }, q.reponse ? '💬 ' + q.reponse : q.texte)))))),
      cn && (cn.data || []).length && bloc('Carnets', String(cn.data.length), el('div', { className: 'pile' }, cn.data.map((x) => el('button', { className: 'qt', style: '--c:' + vif(kEnt(x.espace)), onclick: () => ouvrirCarnetCle(x) }, el('span', { className: 'qt-ico' }, '📓'), el('span', { className: 'qt-corps' }, el('span', { className: 'qt-titre' }, x.titre || 'Carnet'), el('small', { className: 'qt-q' }, (x.notes || '').slice(0, 160) + ((x.medias || []).length ? ' · 📷 ' + x.medias.length : ''))))))),
    ].filter(Boolean);
    if (!res.length) res = [el('p', { className: 'vide' }, 'Rien trouvé pour « ' + r + ' ».')];
  }
  return [el('div', { className: 'barre' }, champ), el('main', {}, el('div', { className: 'tableau' }, ...res))];
}

/* ---------- pages venues du QG : demander à Claude, à valider, compte rendu, Veilleuse, agents, équipes, alertes ---------- */
async function contenuQG(cle) {
  const { data } = await sb.from('qg_contenu').select('donnees, etat').eq('cle', cle).maybeSingle();
  return data || { donnees: {}, etat: {} };
}
async function majEtatQG(cle, etatQG) { const { error } = await sb.from('qg_contenu').update({ etat: etatQG, maj_le: new Date().toISOString() }).eq('cle', cle); if (error) alerteErreur(error); }
const enTete = (titre, sousTitre) => el('div', {}, el('h1', { className: 'bonjour' }, titre), sousTitre && el('p', { className: 'info', style: 'margin:4px 0 0' }, sousTitre));
const pageVide = (titre, texte) => [el('main', {}, el('div', { className: 'tableau large' }, enTete(titre), el('p', { className: 'vide' }, texte)))];
// Affiche sans risque des données dont la forme peut varier (relevés écrits par les tâches).
function rendreLibre(v, prof = 0) {
  if (v == null || v === '') return null;
  if (typeof v !== 'object') return el('span', {}, String(v));
  if (Array.isArray(v)) return el('div', { className: 'pile' }, v.map((x) => el('div', { className: 'ligne-info' }, rendreLibre(x, prof + 1))));
  const titre = v.titre || v.title || v.nom || v.t;
  const texte = v.texte || v.text || v.resume || v.detail;
  if (titre || texte) return el('div', { className: 'pile', style: 'gap:2px' }, titre && el('b', {}, String(titre)), texte && el('span', { className: 'desc' }, String(texte)),
    ...Object.entries(v).filter(([k]) => !['titre', 'title', 'nom', 't', 'texte', 'text', 'resume', 'detail', '__lu'].includes(k)).map(([k, x]) => typeof x === 'object' ? el('div', {}, el('span', { className: 'info' }, k), rendreLibre(x, prof + 1)) : el('span', { className: 'info' }, k + ' : ' + x)));
  return el('div', { className: 'pile', style: 'gap:4px' }, Object.entries(v).filter(([k]) => k !== '__lu').map(([k, x]) =>
    typeof x === 'object' && x ? el('div', { className: 'pile', style: 'gap:4px' }, el(prof ? 'b' : 'h3', { style: 'margin:6px 0 0;font-size:14px' }, k), rendreLibre(x, prof + 1)) : el('div', { className: 'ligne' }, el('span', { className: 'info', style: 'min-width:140px' }, k), el('span', {}, String(x)))));
}

const STATUTS = { envoyee: ['Envoyée', 'froid'], en_cours: ['En cours', 'tiede'], repondue: ['Répondue', 'chaud'], a_valider: ['À valider', 'retard'], validee: ['Validée', 'froid'], refusee: ['Refusée', 'froid'] };
async function pageClaude() {
  const { data } = await sb.from('demandes').select('*').order('cree_le', { ascending: false }).limit(100);
  const champ = el('textarea', { placeholder: 'Ta demande : un post à rédiger, une relance à préparer, une info à chercher…', maxLength: 4000, style: 'min-height:110px' });
  const espace = el('select', { style: 'max-width:220px' }, [['', 'Pour quel espace ?'], ['agence', 'Agence Origin'], ['festival', 'Ours en Scène'], ['brasserie', 'Brasserie Caquot'], ['veilleuse', 'Veilleuse'], ['perso', 'Perso']].map(([v, t]) => el('option', { value: v }, t)));
  const envoyer = async () => { const t = champ.value.trim(); if (!t) return; const { error } = await sb.from('demandes').insert({ texte: t, espace: espace.value || null }); if (error) return alerteErreur(error); rendu(); };
  const changer = async (d, statut) => { const { error } = await sb.from('demandes').update({ statut }).eq('id', d.id); if (error) return alerteErreur(error); rendu(); };
  const supprimer = async (d) => { if (!confirm('Supprimer cette demande ?')) return; await sb.from('demandes').delete().eq('id', d.id); rendu(); };
  const ligneD = (d) => { const st = STATUTS[d.statut] || STATUTS.envoyee;
    return { cellules: [dateCourte(d.cree_le), d.texte.length > 80 ? d.texte.slice(0, 80) + '…' : d.texte, d.espace ? chip(d.espace === 'veilleuse' ? 've' : d.espace) : '', el('span', { className: 'pastille ' + st[1] }, st[0]),
      el('div', { className: 'ligne', style: 'gap:4px;flex-wrap:nowrap' },
        d.statut === 'a_valider' && el('button', { className: 'btn mini', title: 'Valider', onclick: () => changer(d, 'validee') }, '✓'),
        d.statut === 'a_valider' && el('button', { className: 'btn btn-l mini', title: 'Refuser', onclick: async () => { if (await demanderMotif(d.espace, 'Demande refusée « ' + d.texte.slice(0, 120) + ' »')) changer(d, 'refusee'); } }, '✕'),
        el('button', { className: 'btn btn-l mini', title: 'Supprimer', onclick: () => supprimer(d) }, '🗑'))],
      detail: el('div', { className: 'pile', style: 'gap:6px' }, el('p', { style: 'margin:0;white-space:pre-wrap' }, d.texte), d.reponse ? el('div', { className: 'brouillon' }, avecLiens(d.reponse)) : el('p', { className: 'info', style: 'margin:0' }, 'Pas encore de réponse.')) }; };
  const L = data || [], nb = (st) => L.filter((d) => d.statut === st).length;
  return [el('main', {}, el('div', { className: 'tableau large' },
    enTete('Demander à Claude', 'Lu une fois par jour, à 8 h 37 · tout reste en brouillon'),
    el('div', { className: 'tuiles' }, [['envoyee', 'En attente'], ['en_cours', 'En cours'], ['a_valider', 'À valider'], ['repondue', 'Répondues']].map(([k, t]) => el('div', { className: 'tuile' + (k === 'a_valider' && nb(k) ? ' retard' : '') }, el('span', {}, t), el('b', {}, String(nb(k)))))),
    bloc('Nouvelle demande', null, champ, el('div', { className: 'ligne' }, espace, el('button', { className: 'btn', onclick: envoyer }, 'Envoyer à Claude'))),
    bloc('Mes demandes', 'clique une ligne pour lire la réponse', tableauNotion([['Date', '80px'], ['Demande'], ['Entité', '110px'], ['Statut', '110px'], ['', '120px']], L.map(ligneD), 'Aucune demande pour l’instant.'))))];
}

async function pageValider() {
  const [c, { data: dem }] = await Promise.all([contenuQG('valider'), sb.from('demandes').select('*').eq('statut', 'a_valider').order('cree_le')]);
  const D = c.donnees || {}, E = Object.assign({}, c.etat || {});
  const recos = D.RECOS || [], PRIO = D.PRIO || {}, ESP = D.ESP || {};
  const ESP_DEM = { festival: 'festival', brasserie: 'brasserie', agence: 'agence', veilleuse: 'veilleuse' };
  const lancer = async (r) => {
    const t = ('Proposition validée par Camille dans « À valider » : ' + r.titre + '.\nConstat : ' + (r.chiffre || '') + ' ' + (r.constat || '') + '\nObjectif : ' + (r.impact || '') + '\nÉtapes prévues : ' + (r.etapes || []).map((e, i) => (i + 1) + '. ' + e).join(' ') +
      '\nFais tout ce qui est possible avec tes outils en respectant les règles (rien d’envoyé, publié, payé ni créé dans l’agenda sans accord : prépare-le en brouillon). Dans ta réponse, donne les PREUVES : ce qui a été fait exactement, où (liens https à ouvrir pour vérifier), et ce qu’il me reste à faire.').slice(0, 3900);
    const { data, error } = await sb.from('demandes').insert({ texte: t, espace: ESP_DEM[r.esp] || null }).select('id').single();
    if (error) { alerteErreur(error); return; } E[r.id + ':d'] = data.id; };
  const choisir = async (id, v) => { if (E[id] === v) delete E[id]; else { E[id] = v; const r = recos.find((x) => x.id === id); if (v === 'validee' && r && !E[id + ':d']) await lancer(r); } await majEtatQG('valider', E); rendu(); };
  const idsDem = recos.map((r) => E[r.id + ':d']).filter(Boolean);
  const { data: suivis } = idsDem.length ? await sb.from('demandes').select('id, statut, reponse, repondu_le, cree_le').in('id', idsDem) : { data: [] };
  const suivi = (r) => (suivis || []).find((x) => x.id === E[r.id + ':d']);
  const ouvertes = recos.filter((r) => !E[r.id] || E[r.id] === 'plus_tard');
  const traitees = recos.filter((r) => E[r.id] === 'validee' || E[r.id] === 'refusee');
  const carte = (r) => { const p = PRIO[r.prio] || ['', '#F3F4F6', '#374151'], es = ESP[r.esp] || [r.esp, '#F3F4F6', '#374151'];
    return el('div', { className: 'carte' },
      el('div', { className: 'ligne' }, el('span', { className: 'pastille', style: 'background:' + p[1] + ';color:' + p[2] }, p[0]), el('span', { className: 'pastille', style: 'background:' + es[1] + ';color:' + es[2] }, es[0]), E[r.id] === 'plus_tard' && el('span', { className: 'pastille froid' }, 'Plus tard'), el('span', { className: 'info', style: 'margin-left:auto' }, r.temps || '')),
      el('b', { style: 'font-size:15.5px' }, r.titre),
      el('p', { className: 'desc', style: 'margin:0' }, el('b', {}, r.chiffre + ' '), r.constat),
      el('p', { className: 'action', style: 'margin:0' }, '→ Pour ' + r.impact),
      el('ol', { style: 'margin:0;padding-left:18px;font-size:13.5px;color:inherit' }, (r.etapes || []).map((e) => el('li', {}, e))),
      el('p', { className: 'info', style: 'margin:0' }, 'Proposé par ' + r.agent + ' · sources : ' + r.sources),
      el('div', { className: 'ligne' },
        el('button', { className: 'btn', onclick: () => choisir(r.id, 'validee') }, 'Valider'),
        el('button', { className: 'btn btn-l', onclick: () => choisir(r.id, 'plus_tard') }, 'Plus tard'),
        el('button', { className: 'btn btn-l', onclick: async () => { if (E[r.id] !== 'refusee' && !(await demanderMotif(r.esp, 'Proposition refusée « ' + r.titre + ' » (' + r.agent + ')'))) return; choisir(r.id, 'refusee'); } }, 'Refuser'))); };
  const ordre = ['urgent', 'important', 'utile'];
  const triees = ouvertes.slice().sort((x, y) => ordre.indexOf(x.prio) - ordre.indexOf(y.prio));
  const pill = (map, k) => { const v = map[k] || [k, '#F3F4F6', '#374151'], e = map === ESP && ENT[k]; return el('span', { className: 'pastille', style: 'background:' + (e ? e[1] : v[1]) + ';color:' + (e ? e[2] : v[2]) }, v[0]); };
  const actions = (r) => el('div', { className: 'ligne', style: 'gap:4px;flex-wrap:nowrap' },
    el('button', { className: 'btn mini', title: 'Valider', onclick: () => choisir(r.id, 'validee') }, '✓'),
    el('button', { className: 'btn btn-l mini', title: 'Plus tard', onclick: () => choisir(r.id, 'plus_tard') }, '⏸'),
    el('button', { className: 'btn btn-l mini', title: 'Refuser', onclick: async () => { if (E[r.id] !== 'refusee' && !(await demanderMotif(r.esp, 'Proposition refusée « ' + r.titre + ' » (' + r.agent + ')'))) return; choisir(r.id, 'refusee'); } }, '✕'));
  const detail = (r) => el('div', { className: 'pile', style: 'gap:6px' },
    el('p', { style: 'margin:0' }, el('b', {}, r.chiffre + ' '), r.constat),
    el('p', { className: 'action', style: 'margin:0' }, '→ Pour ' + r.impact),
    el('ol', { style: 'margin:0;padding-left:18px' }, (r.etapes || []).map((e) => el('li', {}, e))),
    el('p', { className: 'info', style: 'margin:0' }, 'Proposé par ' + r.agent + ' · sources : ' + r.sources));
  const prem = triees.filter((r) => r.prio === 'urgent').map((r) => ({ texte: r.titre, ent: { festival: 'oes', brasserie: 'bc', agence: 'ao' }[r.esp] || 'perso' }));
  const ESP_K = { festival: 'oes', brasserie: 'bc', agence: 'ao', veilleuse: 've' };
  const valDem = async (d, statut) => { if (statut === 'refusee' && !(await demanderMotif(d.espace, 'Réponse refusée : ' + titreCourt(d.texte, 80)))) return; await sb.from('demandes').update({ statut }).eq('id', d.id); rendu(); };
  const lireDem = (d) => { const k = ESP_K[d.espace] || 'perso', agent = (String(d.texte).match(/^Agent ([^·]+)·/) || [])[1];
    const fermer = pageCarnetDe({ cle: 'demande:' + d.id, espace: d.espace }, titreLong(d.texte), '🤖 ' + (ENT[k] || ENT.perso)[0] + (agent ? ' · ' + agent.trim() : '') + (d.repondu_le ? ' · ' + heureCourte(d.repondu_le) : ''),
      el('div', { className: 'pile', style: 'gap:12px' }, texteRiche(d.reponse || ''),
        el('details', { className: 'expl-tech' }, el('summary', {}, 'Ce qui avait été demandé'), el('div', { className: 'journal-texte' }, d.texte))),
      [el('button', { className: 'btn', onclick: () => { fermer(); valDem(d, 'validee'); } }, '✓ C’est bon'), el('button', { className: 'btn btn-l', onclick: () => { fermer(); valDem(d, 'refusee'); } }, '✕ Refuser')]); };
  const carteDem = (d) => { const k = ESP_K[d.espace] || 'perso', agent = (String(d.texte).match(/^Agent ([^·]+)·/) || [])[1];
    const aToi = (String(d.reponse || '').match(/👉\s*[^:]{0,20}:\s*([^\n]+)/) || [])[1];
    return el('article', { className: 'va-carte', style: '--c:' + vif(k) },
      el('button', { className: 'va-ouvrir', onclick: () => lireDem(d) },
        el('span', { className: 'va-sur' }, badgeEnt(k), (ENT[k] || ENT.perso)[0]),
        el('b', { className: 'va-titre' }, titreLong(d.texte)),
        aToi ? el('span', { className: 'va-signal' }, '👉 Une action pour toi') : null),
      el('div', { className: 'va-actions' },
        el('button', { className: 'va-rond ok', title: 'C’est bon', 'aria-label': 'C’est bon', onclick: () => valDem(d, 'validee') }, '✓'),
        el('button', { className: 'va-rond', title: 'Refuser', 'aria-label': 'Refuser', onclick: () => valDem(d, 'refusee') }, '✕'),
        el('button', { className: 'va-lire', onclick: () => lireDem(d) }, 'Lire →'))); };
  const lireProp = (r) => { const fermer = pageCarnetDe({ cle: 'reco:' + r.id, espace: r.esp }, r.titre, 'Proposition · ' + r.agent,
      el('div', { className: 'pile', style: 'gap:12px' },
        el('div', { className: 'q-meta' }, pill(PRIO, r.prio), pill(ESP, r.esp), r.temps ? el('span', { className: 'q-date' }, '⏱ ' + r.temps) : null),
        el('div', { className: 'q-carte' }, el('h3', {}, '📊 Constat'), el('p', {}, el('b', { className: 'va-chiffre' }, r.chiffre + ' '), r.constat)),
        el('div', { className: 'q-carte' }, el('h3', {}, '🎯 Objectif'), el('p', {}, r.impact)),
        (r.etapes || []).length ? el('div', { className: 'q-carte' }, el('h3', {}, '🪜 Étapes prévues'), el('ol', { className: 'va-etapes' }, r.etapes.map((e) => el('li', {}, e)))) : null,
        el('p', { className: 'info', style: 'margin:0' }, 'Sources : ' + r.sources)),
      [el('button', { className: 'btn', onclick: () => { fermer(); choisir(r.id, 'validee'); } }, 'Valider'), el('button', { className: 'btn btn-l', onclick: () => { fermer(); choisir(r.id, 'plus_tard'); } }, 'Plus tard'),
        el('button', { className: 'btn btn-l', onclick: async () => { fermer(); if (!(await demanderMotif(r.esp, 'Proposition refusée « ' + r.titre + ' » (' + r.agent + ')'))) return; choisir(r.id, 'refusee'); } }, 'Refuser')]); };
  const carteProp = (r) => { const k = ESP_K[r.esp] || 'perso';
    return el('article', { className: 'va-carte va-prop', style: '--c:' + vif(k) },
      el('button', { className: 'va-ouvrir', onclick: () => lireProp(r) },
        el('span', { className: 'va-sur' }, pill(PRIO, r.prio), r.temps ? el('small', {}, '⏱ ' + r.temps.replace(/gagnées?/, '').trim()) : null),
        el('b', { className: 'va-titre' }, r.titre)),
      el('div', { className: 'va-actions' },
        el('button', { className: 'va-rond ok', title: 'Valider', 'aria-label': 'Valider', onclick: () => choisir(r.id, 'validee') }, '✓'),
        el('button', { className: 'va-rond', title: 'Plus tard', 'aria-label': 'Plus tard', onclick: () => choisir(r.id, 'plus_tard') }, '⏸'),
        el('button', { className: 'va-rond', title: 'Refuser', 'aria-label': 'Refuser', onclick: async () => { if (!(await demanderMotif(r.esp, 'Proposition refusée « ' + r.titre + ' » (' + r.agent + ')'))) return; choisir(r.id, 'refusee'); } }, '✕'),
        el('button', { className: 'va-lire', onclick: () => lireProp(r) }, 'Détail →'))); };
  const parE = {}; (dem || []).forEach((d) => { const k = ESP_K[d.espace] || 'perso'; parE[k] = (parE[k] || 0) + 1; });
  triees.forEach((r) => { const k = ESP_K[r.esp] || 'perso'; parE[k] = (parE[k] || 0) + 1; });
  const total = (dem || []).length + ouvertes.length;
  return [el('main', {}, el('div', { className: 'tableau large' },
    el('div', { className: 'va-hero' }, el('h1', { className: 'bonjour' }, 'À valider'),
      el('div', { className: 'va-total' }, el('b', {}, String(total)), el('span', {}, 'décision' + (total > 1 ? 's' : '')))),
    Object.keys(parE).length ? el('div', { className: 'ent-pastilles' }, Object.entries(parE).map(([k, n]) => el('span', { className: 'ent-pastille', style: '--c:' + vif(k) }, badgeEnt(k), (ENT[k] || ENT.perso)[0], el('b', {}, String(n))))) : null,
    (dem || []).length ? el('section', { className: 'va-section' }, el('h3', {}, '🤖 Réponses des agents', el('span', { className: 'qb-nb' }, String(dem.length))),
      el('div', { className: 'va-grille' }, dem.map(carteDem))) : null,
    triees.length ? el('section', { className: 'va-section' }, el('h3', {}, '💡 Propositions', el('span', { className: 'qb-nb' }, String(triees.length))),
      el('div', { className: 'va-grille' }, triees.map(carteProp))) : null,
    traitees.length ? el('details', { className: 'bloc blanc' }, el('summary', { style: 'cursor:pointer;font-weight:600' }, 'Déjà traitées (' + traitees.length + ')'),
      tableauNotion([['Décision', '110px'], ['Proposition'], ['Ce que l’agent a fait', '230px'], ['', '90px']], traitees.map((r) => { const sv = suivi(r);
        const etatSuivi = E[r.id] !== 'validee' ? el('span', { className: 'info' }, '—')
          : !sv ? el('div', { className: 'ligne', style: 'gap:6px' }, el('span', { className: 'pastille froid' }, 'Pas encore lancée'), el('button', { className: 'btn mini', onclick: async () => { await lancer(r); await majEtatQG('valider', E); rendu(); } }, 'Lancer'))
          : sv.statut === 'envoyee' ? el('span', { className: 'pastille', style: 'background:#FFF4E3;color:#8A5A10' }, 'En file · ' + prochainPassage())
          : sv.statut === 'en_cours' ? el('span', { className: 'pastille', style: 'background:#FFF4E3;color:#8A5A10' }, 'En cours')
          : el('span', { className: 'pastille chaud' }, (sv.statut === 'a_valider' ? 'Réponse à valider' : 'Fait') + (sv.repondu_le ? ' · ' + dateCourte(sv.repondu_le.slice(0, 10)) : ''));
        return { cellules: [el('span', { className: 'pastille ' + (E[r.id] === 'validee' ? 'chaud' : 'froid') }, E[r.id] === 'validee' ? 'Validée' : 'Refusée'), r.titre, etatSuivi, el('button', { className: 'btn btn-l mini', onclick: () => choisir(r.id, E[r.id]) }, 'Annuler')], detail: sv && sv.reponse ? el('div', { className: 'pile', style: 'gap:6px' }, el('b', {}, 'Réponse de l’agent' + (sv.repondu_le ? ' · ' + new Date(sv.repondu_le).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')), el('div', { className: 'brouillon' }, avecLiens(sv.reponse))) : null }; }))) : null))];
}

async function pageCR() {
  await chargerReleves();
  const c = await contenuQG('cr');
  const D = (c.donnees && c.donnees.DATA) || {}, COLS = (c.donnees && c.donnees.COLS) || [], E = Object.assign({}, c.etat || {});
  const cles = Object.keys(D).sort((a, b) => (a === 'brasserie' ? -1 : b === 'brasserie' ? 1 : 0)); if (!cles.includes(etat.crEspace)) etat.crEspace = cles[0];
  const RYTHME = { brasserie: ['Compte rendu du lundi', 'Chaque lundi'], festival: ['Compte rendu de l’AG', 'Tous les 2 mois'] };
  const k = etat.crEspace, R = D[k] || {};
  const SUIV = { afaire: 'encours', encours: 'fait', fait: 'afaire' };
  const statut = (i, a) => E[k + ':' + i] || a[5];
  const avancer = async (i, a) => { E[k + ':' + i] = SUIV[statut(i, a)]; await majEtatQG('cr', E); rendu(); };
  const bilan = etat.releves.bilan;
  return [
    el('nav', { className: 'onglets sous' }, cles.map((x) => el('button', { className: 'onglet', 'aria-pressed': String(x === k), style: x === k ? 'background:' + (D[x].accent || '#1B1725') : '', onclick: () => { etat.crEspace = x; rendu(); } }, (D[x].lieu || x) + (RYTHME[x] ? ' · ' + RYTHME[x][1].toLowerCase() : '')))),
    el('main', {}, el('div', { className: 'tableau large' },
      enTete((RYTHME[k] || ['Compte rendu'])[0] + ' · ' + (R.lieu || ''), [(RYTHME[k] || [])[1], R.salle, R.destinataires && 'pour : ' + R.destinataires].filter(Boolean).join(' · ')),
      (() => { const A = R.actions || []; const n = (ck) => A.filter((a, i) => statut(i, a) === ck).length;
        return el('div', { className: 'tuiles' }, COLS.map(([ck, t, col]) => el('div', { className: 'tuile' }, el('span', {}, t), el('b', { style: 'color:' + col }, String(n(ck))))), el('div', { className: 'tuile', style: 'grid-column:1/-1' }, jauge(n('fait'), A.length, D[k] && D[k].accent, 'Actions terminées'))); })(),
      blocBilan(bilan, null) || (bilan && !Array.isArray(bilan) && Object.keys(bilan).length > 1 ? bloc('Bilan de la semaine', luLe({ lu: bilan.__lu }), rendreLibre(bilan)) : null),
      el('div', { className: 'deux-col' },
        el('div', { className: 'col' },
          bloc('Ordre du jour', null, el('div', { className: 'pile' }, (R.odj || []).map(([t, d], i) => el('div', { className: 'evt' }, el('span', { className: 'heure' }, (i + 1) + '.'), el('span', { style: 'flex:1' }, t), el('span', { className: 'info' }, d))))),
          bloc('Décisions à prendre', null, el('div', { className: 'pile' }, (R.decisions || []).map(([t, p]) => el('div', { className: 'ligne-info' }, el('b', {}, t), el('span', { className: 'info' }, p)))))),
        el('div', { className: 'col' },
          bloc('Présents', null, el('div', { className: 'pile' }, (R.presents || []).map(([ini, t, col]) => el('div', { className: 'ligne' }, el('span', { className: 'avatar', style: 'background:' + col }, ini), el('span', {}, t))))),
          (R.attente || []).length ? bloc('En attente', null, el('div', { className: 'pile' }, R.attente.map((t) => el('div', { className: 'ligne-info' }, t)))) : null,
          (R.reports || []).length ? bloc('Reporté', null, el('div', { className: 'pile' }, R.reports.map(([t, s]) => el('div', { className: 'ligne' }, el('span', { style: 'flex:1' }, t), el('span', { className: 'pastille froid' }, s))))) : null)),
      bloc('Actions', 'touche une action pour la faire avancer', el('div', { className: 'colonnes-cr' }, COLS.map(([ck, titre, col]) => el('div', { className: 'colonne' },
        el('h2', {}, el('span', {}, titre), el('span', {}, String((R.actions || []).filter((a, i) => statut(i, a) === ck).length))),
        ...(R.actions || []).map((a, i) => statut(i, a) === ck ? el('button', { className: 'carte', style: 'border-left:4px solid ' + col, onclick: () => avancer(i, a) },
          el('b', {}, a[0]), el('div', { className: 'ligne' }, el('span', { className: 'avatar', style: 'width:22px;height:22px;font-size:10.5px;background:' + a[3] }, a[2]), el('span', { className: 'desc' }, a[1]), el('span', { className: 'pastille froid', style: 'margin-left:auto' }, a[4]))) : null).filter(Boolean)))))))];
}

async function pageVeilleuse() {
  await chargerReleves();
  const c = await contenuQG('veilleuse');
  const S = (c.donnees && c.donnees.S) || '', G = (c.donnees && c.donnees.GROUPES) || [];
  const R = etat.releves.veilleuse;
  return [el('main', {}, el('div', { className: 'tableau large' },
    enTete('Veilleuse', 'Ton appli de lecture : les chiffres du jour et les accès rapides à l’administration.'),
    R && Object.keys(R).length > 1 ? bloc('Les chiffres', luLe({ lu: R.__lu }), rendreLibre(R)) : bloc('Les chiffres', null, el('p', { className: 'info' }, 'Pas encore de chiffres : ils arriveront quand il y aura assez de lectrices (au moins 5 par chiffre, pour que personne ne soit reconnaissable).')),
    el('div', { className: 'grille-cartes' }, G.map(([titre, liens]) => bloc(titre, null, el('div', { className: 'pile', style: 'gap:2px' }, liens.map(([t, chemin]) => el('a', { className: 'lien-menu', href: S + chemin, target: '_blank', rel: 'noopener noreferrer' }, el('span', {}, t), el('span', { className: 'info', style: 'margin-left:auto' }, '↗')))))))))];
}

async function pageAgents() {
  const bascule = el('nav', { className: 'onglets' }, [['agents', 'Les agents'], ['memoire', 'Mémoire & style']].map(([k, t]) => el('button', { className: 'onglet', 'aria-pressed': String((etat.vueAgents || 'agents') === k), style: (etat.vueAgents || 'agents') === k ? 'background:#1B1725' : '', onclick: () => { etat.vueAgents = k; rendu(); } }, t)));
  if (etat.vueAgents === 'memoire') return [bascule, ...(await pageMemoire())];
  const c = await contenuQG('agents');
  const D = c.donnees || {}, ESPA = D.ESPACES || {}, BASE = D.BASE || [];
  const filtre = etat.filtreAgents || 'tout';
  const vis = BASE.filter((a) => filtre === 'tout' || a.esp === filtre);
  return [bascule,
    el('nav', { className: 'onglets sous' }, [['tout', 'Tous', '#374151'], ...Object.entries(ESPA).map(([k, [t, col]]) => [k, t, col])].map(([k, t, col]) => el('button', { className: 'onglet', 'aria-pressed': String(filtre === k), style: filtre === k ? 'background:' + col : '', onclick: () => { etat.filtreAgents = k; rendu(); } }, t + ' · ' + (k === 'tout' ? BASE.length : BASE.filter((a) => a.esp === k).length)))),
    el('main', {}, el('div', { className: 'tableau large' },
      enTete('Ce que font les agents', 'Chaque agent ne fait qu’une chose et la prépare pour toi. Ils ne publient, n’envoient et ne paient jamais rien seuls.'),
      el('div', { className: 'grille-cartes' }, vis.map((a) => el('div', { className: 'carte' },
        el('div', { className: 'ligne' }, el('span', { className: 'avatar', style: 'background:' + (a.couleur || '#1B1725') }, a.ini || '?'), el('b', { style: 'flex:1' }, a.nom), ESPA[a.esp] && el('span', { className: 'pastille', style: 'background:#F3F4F6;color:' + ESPA[a.esp][1] }, ESPA[a.esp][0])),
        el('p', { className: 'desc', style: 'margin:0' }, a.mission),
        a.referent && el('p', { className: 'info', style: 'margin:0' }, 'Référent : ' + a.referent),
        (a.equipe || []).length ? el('div', { className: 'ligne' }, a.equipe.map((t) => el('span', { className: 'pastille froid' }, t))) : null,
        (a.memoire || []).length ? el('details', {}, el('summary', { className: 'info', style: 'cursor:pointer' }, 'Ce qu’il retient'), el('ul', { style: 'margin:6px 0 0;padding-left:18px;font-size:13px;color:inherit' }, a.memoire.map((m) => el('li', {}, m)))) : null))),
      (D.MODELES || []).length ? bloc('Agents à créer ensuite', String(D.MODELES.length), el('div', { className: 'pile' }, D.MODELES.map(([t, e, m]) => el('div', { className: 'ligne-info' }, el('b', {}, t), el('span', { className: 'desc' }, m))))) : null,
      (D.REGLES || []).length ? bloc('Les règles de tous les agents', null, el('ul', { style: 'margin:0;padding-left:18px;font-size:14px;line-height:1.6' }, D.REGLES.map((r) => el('li', {}, r)))) : null))];
}

/* ---------- mémoire des agents : style, ton, règles et retours, par entité ---------- */
const MEM_ESP = [['agence', 'Agence Origin', '#B4486E'], ['clients', 'Clients de l’agence', '#8A2F55'], ['festival', 'Ours en Scène', '#C83A61'], ['brasserie', 'Brasserie Caquot', '#B8862F'], ['veilleuse', 'Veilleuse', '#6E4B5E'], ['tous', 'Toutes les entités', '#374151']];
const RUBRIQUES = { style: ['Style visuel', 'Couleurs, typos, mise en page, photos, ambiance'], ton: ['Ton des textes', 'Tutoiement, emojis, longueur, humour…'], rythme: ['Rythme de publication', 'Combien de posts, quels formats, quand'], toujours: ['Toujours', 'Ce qui doit être dans chaque contenu'], jamais: ['Jamais', 'Ce que les agents ne doivent jamais faire'], exemple: ['Exemples que j’aime', 'Un lien ou une capture d’un post que tu aimes, et pourquoi'], retour: ['Tes retours', 'Ce que tu as dit en refusant ou en commentant un contenu'] };
const espaceMemoire = (e) => ['agence', 'clients', 'festival', 'brasserie', 'veilleuse'].includes(e) ? e : 'tous';
async function noterRetour(espace, texte) {
  const { error } = await sb.from('memoire_agents').insert({ espace: espaceMemoire(espace), rubrique: 'retour', texte: texte.slice(0, 1000) });
  if (error) alerteErreur(error);
}
async function demanderMotif(espace, quoi) {
  const m = window.prompt('Pourquoi ? (facultatif : les agents s’en souviendront pour la suite)', '');
  if (m === null) return false;
  if (m.trim()) await noterRetour(espace, quoi + ' : ' + m.trim());
  return true;
}
async function pageMemoire() {
  const esp = MEM_ESP.some(([k]) => k === etat.memEsp) ? etat.memEsp : 'agence';
  const { data, error } = await sb.from('memoire_agents').select('*').in('espace', esp === 'tous' ? ['tous'] : [esp, 'tous']).order('cree_le');
  if (error) return [el('main', {}, el('div', { className: 'tableau' }, el('p', { className: 'erreur' }, 'Mémoire illisible pour l’instant.')))];
  const lignes = data || [];
  const urls = {};
  const images = lignes.filter((m) => m.image).map((m) => m.image);
  if (images.length) { const { data: s } = await sb.storage.from('pieces').createSignedUrls(images, 3600); (s || []).forEach((x) => { if (x.signedUrl) urls[x.path] = x.signedUrl; }); }
  const basculer = async (m) => { const { error: e } = await sb.from('memoire_agents').update({ actif: !m.actif }).eq('id', m.id); if (e) return alerteErreur(e); rendu(); };
  const supprimer = async (m) => { if (!confirm('Retirer cette ligne de la mémoire ?')) return; if (m.image) await sb.storage.from('pieces').remove([m.image]); await sb.from('memoire_agents').delete().eq('id', m.id); rendu(); };
  const item = (m) => el('div', { className: 'ligne', style: 'align-items:flex-start;border-top:1px solid #F0F0F3;padding-top:8px;' + (m.actif ? '' : 'opacity:.5') },
    m.image && urls[m.image] ? el('a', { href: urls[m.image], target: '_blank', rel: 'noopener' }, el('img', { src: urls[m.image], alt: 'Exemple', style: 'width:72px;height:72px;object-fit:cover;border-radius:10px' })) : null,
    el('div', { style: 'flex:1;min-width:0' },
      el('p', { style: 'margin:0;font-size:14.5px;white-space:pre-wrap' }, m.texte),
      el('div', { className: 'ligne', style: 'gap:6px;margin-top:4px' },
        m.espace === 'tous' && esp !== 'tous' ? el('span', { className: 'pastille froid' }, 'toutes les entités') : null,
        el('span', { className: 'info' }, (m.source === 'agent' ? 'Noté par un agent · ' : '') + dateFr(m.cree_le) + (m.actif ? '' : ' · en pause')),
        m.lien && el('a', { href: m.lien, target: '_blank', rel: 'noopener noreferrer', className: 'info' }, 'Voir l’exemple'))),
    el('button', { className: 'btn btn-l', style: 'padding:5px 10px', onclick: () => basculer(m) }, m.actif ? 'Pause' : 'Réactiver'),
    el('button', { className: 'btn btn-l', style: 'padding:5px 10px', 'aria-label': 'Retirer', onclick: () => supprimer(m) }, '×'));
  // Formulaire d'ajout
  const rub = el('select', { style: 'max-width:240px' }, Object.entries(RUBRIQUES).filter(([k]) => k !== 'retour').map(([k, [t]]) => el('option', { value: k }, t)));
  const texte = el('textarea', { placeholder: 'Ex. : photos lumineuses et naturelles, beaucoup de blanc, une seule couleur forte ; textes courts, tutoiement, 2 emojis maximum.', maxLength: 1000, style: 'min-height:90px' });
  const lien = el('input', { type: 'url', placeholder: 'Lien d’un post qui t’inspire (facultatif)' });
  const fichier = el('input', { type: 'file', accept: 'image/*' });
  const err = el('p', { className: 'erreur', role: 'status' });
  const ajouter = async () => {
    const t = texte.value.trim(); if (!t) { err.textContent = 'Écris au moins une phrase.'; return; }
    const l = lien.value.trim(); if (l && !/^https:\/\//.test(l)) { err.textContent = 'Le lien doit commencer par https://'; return; }
    let image = null; const fi = fichier.files[0];
    if (fi) {
      if (fi.size > 5242880) { err.textContent = 'Image trop lourde (5 Mo maximum).'; return; }
      image = 'style/' + esp + '/' + Date.now() + '-' + fi.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
      err.textContent = 'Envoi de l’image…';
      const { error: e } = await sb.storage.from('pieces').upload(image, fi, { contentType: fi.type || 'image/jpeg', upsert: false });
      if (e) { err.textContent = 'Envoi de l’image refusé.'; return; }
    }
    const { error: e2 } = await sb.from('memoire_agents').insert({ espace: esp, rubrique: rub.value, texte: t, lien: l || null, image });
    if (e2) { err.textContent = 'Enregistrement refusé.'; return; }
    rendu();
  };
  const actifs = lignes.filter((m) => m.actif).length;
  return [
    el('nav', { className: 'onglets sous' }, MEM_ESP.map(([k, t, col]) => el('button', { className: 'onglet', 'aria-pressed': String(esp === k), style: esp === k ? 'background:' + col : '', onclick: () => { etat.memEsp = k; rendu(); } }, t))),
    el('main', {}, el('div', { className: 'tableau large' },
      enTete('Mémoire & style · ' + MEM_ESP.find(([k]) => k === esp)[1], 'Ce que les agents relisent avant de créer un contenu pour cette entité. ' + actifs + ' consigne' + (actifs > 1 ? 's' : '') + ' active' + (actifs > 1 ? 's' : '') + '. « Pause » la met de côté sans l’effacer.'),
      bloc('Apprendre quelque chose aux agents', null, el('div', { className: 'pile' }, rub, texte, el('div', { className: 'ligne' }, lien), el('label', { className: 'info' }, 'Capture d’un post que tu aimes (facultatif) ', fichier), err, el('div', { className: 'ligne' }, el('button', { className: 'btn', onclick: ajouter }, 'Ajouter à la mémoire')))),
      ...Object.entries(RUBRIQUES).map(([k, [t, aide]]) => { const l = lignes.filter((m) => m.rubrique === k);
        return bloc(t, String(l.length), el('p', { className: 'info', style: 'margin:0' }, aide), l.length ? el('div', { className: 'pile' }, l.map(item)) : el('p', { className: 'info' }, 'Rien pour l’instant.')); })))];
}

async function pageEquipes() {
  const c = await contenuQG('equipes');
  const D = c.donnees || {}, cles = Object.keys(D);
  if (!cles.includes(etat.equipeEspace)) etat.equipeEspace = cles[0];
  const k = etat.equipeEspace, E = D[k] || {};
  const personne = (p, niveau) => el('div', { className: 'pile', style: 'gap:6px;' + (niveau ? 'margin-left:18px;border-left:2px solid ' + (E.clair || '#EEE') + ';padding-left:10px' : '') },
    el('div', { className: 'ligne' }, el('span', { className: 'avatar', style: 'background:' + (niveau ? (E.clair || '#EEE') + ';color:' + (E.fonce || '#333') : (E.accent || '#1B1725')) }, (p.nom || '?').replace(/^(La |Le |Les |L’)/, '').charAt(0).toUpperCase()), el('b', { style: 'font-size:14px' }, p.nom), el('span', { className: 'info' }, p.role)),
    ...(p.equipiers || []).map((x) => personne(x, niveau + 1)));
  return [
    el('nav', { className: 'onglets sous' }, cles.map((x) => el('button', { className: 'onglet', 'aria-pressed': String(x === k), style: x === k ? 'background:' + (D[x].accent || '#1B1725') : '', onclick: () => { etat.equipeEspace = x; rendu(); } }, D[x].nom || x))),
    el('main', {}, el('div', { className: 'tableau large' },
      enTete('Équipes · ' + (E.nom || ''), E.intro),
      el('div', { className: 'grille-cartes' }, (E.equipes || []).map((q) => bloc(q.nom, null, q.note && el('p', { className: 'info', style: 'margin:0' }, q.note), el('div', { className: 'pile' }, (q.chefs || []).map((p) => personne(p, 0))))))))];
}



// ---------- petits graphiques SVG (sans bibliothèque) ----------
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, at = {}, ...enf) => { const n = document.createElementNS(SVGNS, tag); Object.entries(at).forEach(([k, v]) => v != null && n.setAttribute(k, v)); enf.flat().filter(Boolean).forEach((c) => n.append(typeof c === 'string' ? document.createTextNode(c) : c)); return n; };
const nbFr = (n, d = 0) => Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: d });
const dateCourteFr = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
// courbe pleine (une série) : points [[date, valeur]]
function grapheCourbe(points, couleur, unite = '') {
  const W = 640, H = 190, g = 34, b = 24, n = points.length; if (n < 2) return el('p', { className: 'info' }, 'Pas encore assez de jours pour une courbe.');
  const vals = points.map((p) => +p[1] || 0), mx = Math.max(1, ...vals), x = (i) => g + i * (W - g - 8) / (n - 1), y = (v) => 8 + (H - b - 8) * (1 - v / mx);
  const ligne = points.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(+p[1] || 0).toFixed(1)).join(' ');
  const s = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'graphe', role: 'img' },
    [0, 0.5, 1].map((f) => [sv('line', { x1: g, x2: W - 8, y1: y(mx * f), y2: y(mx * f), stroke: '#EEE9E3' }), sv('text', { x: g - 6, y: y(mx * f) + 4, 'text-anchor': 'end', class: 'g-t' }, nbFr(mx * f))]),
    sv('path', { d: ligne + ' L' + x(n - 1) + ' ' + (H - b) + ' L' + x(0) + ' ' + (H - b) + ' Z', fill: couleur, opacity: '.12' }),
    sv('path', { d: ligne, fill: 'none', stroke: couleur, 'stroke-width': '2.2', 'stroke-linejoin': 'round' }),
    [0, Math.floor((n - 1) / 2), n - 1].map((i) => sv('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle', class: 'g-t' }, dateCourteFr(points[i][0]))),
    points.map((p, i) => sv('circle', { cx: x(i), cy: y(+p[1] || 0), r: 6, fill: 'transparent' }, sv('title', {}, dateCourteFr(p[0]) + ' : ' + nbFr(p[1], 1) + unite))));
  return s;
}
// barres verticales (posts) avec ligne de moyenne
function grapheBarres(items, moyenne, unite = ' %') {
  const W = 640, H = 200, g = 34, b = 26, n = items.length; if (!n) return el('p', { className: 'info' }, 'Aucun post sur la période.');
  const mx = Math.max(1, ...items.map((i) => i.v), moyenne || 0) * 1.1, bw = Math.min(34, (W - g - 8) / n - 6), x = (i) => g + 4 + i * (W - g - 8) / n, y = (v) => 8 + (H - b - 8) * (1 - v / mx);
  return sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'graphe', role: 'img' },
    [0, 0.5, 1].map((f) => [sv('line', { x1: g, x2: W - 8, y1: y(mx * f), y2: y(mx * f), stroke: '#EEE9E3' }), sv('text', { x: g - 6, y: y(mx * f) + 4, 'text-anchor': 'end', class: 'g-t' }, nbFr(mx * f, 1))]),
    items.map((it, i) => sv('g', {}, sv('rect', { x: x(i), y: y(it.v), width: bw, height: Math.max(1, H - b - y(it.v)), rx: 4, fill: it.c }), sv('title', {}, it.t + ' : ' + nbFr(it.v, 1) + unite),
      i % Math.ceil(n / 8) === 0 ? sv('text', { x: x(i) + bw / 2, y: H - 8, 'text-anchor': 'middle', class: 'g-t' }, it.d) : null)),
    moyenne ? [sv('line', { x1: g, x2: W - 8, y1: y(moyenne), y2: y(moyenne), stroke: '#1B1725', 'stroke-dasharray': '5 4' }), sv('text', { x: W - 10, y: y(moyenne) - 5, 'text-anchor': 'end', class: 'g-t', fill: '#1B1725' }, 'moyenne ' + nbFr(moyenne, 1) + unite)] : null);
}
// barres horizontales (top recherches / pages)
const barresH = (items, couleur) => { const mx = Math.max(1, ...items.map((i) => i.v)); return el('div', { className: 'barres-h' }, items.map((i) => el('div', { className: 'bh-ligne', title: i.sub || '' },
  el('span', { className: 'bh-l' }, i.l), el('span', { className: 'bh-barre' }, el('span', { style: 'width:' + Math.max(2, i.v / mx * 100) + '%;background:' + couleur })), el('b', {}, nbFr(i.v))))); };
const tuile = (v, l, delta, couleur) => el('div', { className: 'tuile-kpi' }, el('span', { className: 'tk-l' }, l), el('b', { className: 'tk-v', style: couleur ? 'color:' + couleur : '' }, v),
  delta == null || !isFinite(delta) ? el('span', { className: 'tk-d' }, ' ') : el('span', { className: 'tk-d ' + (delta >= 0 ? 'haut' : 'bas') }, (delta >= 0 ? '▲ +' : '▼ ') + Math.round(delta) + ' % vs 28 j avant'));


// ---------- « Ce qui marche » : similitudes entre les posts qui performent (portée relative à la médiane du compte) ----------
const TRAITS_POSTS = [
  ['Les Reels', (m) => m.format === 'Reel'], ['Les carrousels', (m) => m.format === 'Carrousel'], ['Les photos seules', (m) => m.format === 'Photo'],
  ['Les posts avec des visages, l’équipe ou les coulisses', (m) => /coulisse|équipe|on vous présente|atelier|chef|notre (?:mariée|cliente)|portrait|bénévole/i.test(m.texte || '')],
  ['Les posts avec un partenaire identifié (@) ou un événement', (m) => /@/.test(m.texte || '') || /soirée|salon|match|défilé|partenaire|festival/i.test(m.texte || '')],
  ['Les jeux concours', (m) => /concours|à gagner/i.test(m.texte || '')],
  ['Les posts produit, cadeau ou promo', (m) => /cadeau|coffret|offert|black friday|gamme|promo|réduction|calendrier de l/i.test(m.texte || '')],
  ['Les posts avec de l’humour ou une question', (m) => /\?|bingo|quiz|😄|😂|🤣/i.test(m.texte || '')],
  ['Les conseils utiles (astuce, erreurs, liste)', (m) => /astuce|conseil|erreur|1️⃣|étape|comment /i.test(m.texte || '')],
  ['Les posts sur une fête ou la saison', (m) => /noël|halloween|automne|hiver|été|printemps|🎄|🎃|🍂|❄️/i.test(m.texte || '')],
  ['Les textes courts (moins de 100 caractères)', (m) => (m.texte || '').length < 100]];
function analyserPosts(posts) {
  const P = posts.filter((m) => m.reseau === 'Instagram' && +m.portee > 0); if (P.length < 6) return null;
  const med = {}; const parE = {}; P.forEach((m) => (parE[m.entite] = parE[m.entite] || []).push(+m.portee));
  Object.entries(parE).forEach(([e, l]) => { l.sort((a, b) => a - b); med[e] = l[Math.floor(l.length / 2)] || 1; });
  const idx = (m) => +m.portee / med[m.entite], eng = (m) => ((+m.interactions || 0) + (+m.enregistrements || 0) + (+m.partages || 0)) / m.portee * 100;
  const moyI = (l) => l.reduce((a, m) => a + idx(m), 0) / l.length, moyE = (l) => l.reduce((a, m) => a + eng(m), 0) / l.length;
  const traits = TRAITS_POSTS.map(([nom, fn]) => { const a = P.filter(fn), b = P.filter((m) => !fn(m)); return a.length >= 3 && b.length >= 3 ? { nom, n: a.length, portee: moyI(a) / moyI(b), eng: moyE(a) - moyE(b) } : null; }).filter(Boolean);
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const parJ = JOURS.map((j, k) => { const l = P.filter((m) => new Date(m.jour + 'T12:00:00').getDay() === k); return l.length >= 2 ? { j, n: l.length, p: moyI(l) } : null; }).filter(Boolean).sort((a, b) => b.p - a.p);
  const sauv = P.reduce((a, m) => a + (+m.enregistrements || 0), 0), part = P.reduce((a, m) => a + (+m.partages || 0), 0);
  return { n: P.length, traits, parJ, sauv, part };
}
function blocCeQuiMarche(A, titre) {
  if (!A) return el('div', { className: 'carte-graphe large' }, el('h4', {}, '🧠 Ce qui marche'), el('p', { className: 'info' }, 'Il faut au moins 6 posts Instagram mesurés pour trouver des similitudes : ça viendra avec les prochains relevés.'));
  const forts = A.traits.filter((t) => t.portee >= 1.15 || t.eng >= 2).sort((a, b) => b.portee - a.portee);
  const faibles = A.traits.filter((t) => t.portee <= 0.9 && t.eng <= 0).sort((a, b) => a.portee - b.portee);
  const ligne = (t, bon) => el('div', { className: 'cqm-ligne ' + (bon ? 'bon' : 'faible') }, el('span', {}, (bon ? '▲ ' : '▼ ') + t.nom),
    el('b', {}, (t.portee >= 1 ? '×' + nbFr(t.portee, 1) : '−' + Math.round((1 - t.portee) * 100) + ' %') + ' de portée'), el('small', { className: 'info' }, (t.eng >= 0 ? '+' : '') + nbFr(t.eng, 1) + ' pt d’engagement · ' + t.n + ' posts'));
  return el('div', { className: 'carte-graphe large' }, el('h4', {}, '🧠 Ce qui marche · ' + titre + ' (' + A.n + ' posts Instagram, comparés à la moyenne de leur compte)'),
    forts.length ? el('div', { className: 'pile', style: 'gap:6px' }, forts.map((t) => ligne(t, true))) : null,
    faibles.length ? el('div', { className: 'pile', style: 'gap:6px;margin-top:8px' }, faibles.map((t) => ligne(t, false))) : null,
    el('p', { className: 'info', style: 'margin:10px 0 0' }, (A.parJ.length ? '📅 Meilleur jour : ' + A.parJ[0].j + ' (portée ×' + nbFr(A.parJ[0].p, 1) + ')' + (A.parJ.length > 1 ? ' · moins bon : ' + A.parJ[A.parJ.length - 1].j : '') + '. ' : '') +
      '💾 ' + A.sauv + ' enregistrement' + (A.sauv > 1 ? 's' : '') + ' et ' + A.part + ' partage' + (A.part > 1 ? 's' : '') + ' au total' + (A.sauv + A.part < A.n ? ' : presque personne ne garde ni ne partage les posts → viser des contenus utiles (astuces, listes, bons plans) et à partager.' : '.')),
    el('p', { className: 'info', style: 'margin:6px 0 0' }, 'À lire comme des tendances : sur peu de posts, un seul post exceptionnel peut tirer une moyenne. Ça se fiabilise à chaque relevé.'));
}


// ---------- Rapport mensuel par entité : bilan du mois + stratégie du mois suivant, mise en page A4 → PDF (15/12/2026) ----------
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const moisLib = (m) => MOIS_FR[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const moisDecale = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const finMois = (m) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7), 0); return m + '-' + String(d.getDate()).padStart(2, '0'); };
function strategieAuto(A, ctx) {
  const L = [];
  if (A) {
    const forts = A.traits.filter((t) => t.portee >= 1.15 || t.eng >= 2).sort((a, b) => b.portee - a.portee).slice(0, 3);
    const faibles = A.traits.filter((t) => t.portee <= 0.9 && t.eng <= 0).sort((a, b) => a.portee - b.portee).slice(0, 2);
    if (forts.length) L.push('À garder et renforcer : ' + forts.map((t) => t.nom.toLowerCase() + ' (portée ×' + nbFr(t.portee, 1) + ')').join(' ; ') + '.');
    if (faibles.length) L.push('À réduire ou à repenser : ' + faibles.map((t) => t.nom.toLowerCase() + ' (' + Math.round((1 - t.portee) * 100) + ' % de portée en moins)').join(' ; ') + '.');
    if (A.parJ.length) L.push('Publier en priorité le ' + A.parJ[0].j + (A.parJ[1] ? ' et le ' + A.parJ[1].j : '') + ' (meilleure portée).');
    if (A.sauv + A.part < A.n) L.push('Presque aucun enregistrement ni partage : prévoir chaque semaine un contenu utile (astuce, « 3 erreurs à éviter », bon plan) qui finit par « enregistre-le » ou « envoie-le à… ».');
  }
  if (ctx.nbPosts < 8) L.push('Rythme trop faible (' + ctx.nbPosts + ' posts ce mois) : viser 3 posts par semaine, dont 1 Reel.');
  else if (!ctx.nbReels) L.push('Aucun Reel ce mois : en prévoir au moins 1 par semaine, c’est le format qui fait découvrir le compte.');
  if (ctx.topRecherche) L.push('Google : « ' + ctx.topRecherche.cle + ' » est la recherche n°1 (' + nbFr(ctx.topRecherche.clics) + ' clics). ' + (ctx.position > 8 ? 'La position moyenne (' + nbFr(ctx.position, 1) + ') reste en bas de 1re page : enrichir les pages clés du site (textes, photos, avis) et y renvoyer depuis les réseaux.' : 'Bonne position : continuer à faire vivre le site (actualités, événements).'));
  L.push('Identifier systématiquement les partenaires (collaboration Instagram) et montrer l’équipe / les coulisses dans au moins 1 post sur 3.');
  return L.map((x) => '• ' + x).join('\n');
}
async function ouvrirRapport(compte, moisInit) {
  const nomC = (STATS_ENTITES.find((e) => e[0] === compte) || [compte, compte])[1];
  let mois = moisInit;
  const voile = el('div', { className: 'voile rapport-voile' });
  const fermer = () => { voile.remove(); document.body.classList.remove('impression'); };
  const rendre = async () => {
    const debut = mois + '-01', fin = finMois(mois), mPrec = moisDecale(mois, -1), mSuiv = moisDecale(mois, 1);
    const ESP = { festival: ['festival', 'oes'], brasserie: ['brasserie', 'bc'], agence: ['agence'] }[compte];
    const [{ data: GJ }, { data: GT }, { data: MP }, { data: MP90 }, { data: ST }, { data: R0 }, { data: TF }, { data: PS }] = await Promise.all([
      sb.from('gsc_jours').select('*').eq('entite', compte).gte('jour', mPrec + '-01').lte('jour', fin).order('jour'),
      sb.from('gsc_top').select('*').eq('entite', compte).order('clics', { ascending: false }),
      sb.from('meta_posts').select('*').eq('entite', compte).gte('jour', debut).lte('jour', fin).order('jour'),
      sb.from('meta_posts').select('*').eq('entite', compte).gte('jour', moisDecale(mois, -2) + '-01').lte('jour', fin),
      sb.from('stats').select('*').eq('entite', compte).lte('le', fin).order('le'),
      sb.from('rapports').select('*').eq('entite', compte).eq('mois', mois).maybeSingle(),
      ESP ? sb.from('taches').select('texte, faite_le, espace').eq('faite', true).in('espace', ESP).gte('faite_le', debut).lte('faite_le', fin + 'T23:59:59') : Promise.resolve({ data: [] }),
      sb.from('posts').select('jour, reseau, format, sujet, espace, client').gte('jour', mSuiv + '-01').lte('jour', finMois(mSuiv)).order('jour')]);
    const jm = (GJ || []).filter((x) => x.jour >= debut), dernierJ = jm.length ? +jm[jm.length - 1].jour.slice(8, 10) : 31;
    const jp = (GJ || []).filter((x) => x.jour < debut && +x.jour.slice(8, 10) <= dernierJ); // mois en cours : on compare aux mêmes jours du mois d'avant
    const som = (l, k) => l.reduce((a, x) => a + +x[k], 0), evo = (a, b) => (b ? (a - b) / b * 100 : null);
    const clics = som(jm, 'clics'), affi = som(jm, 'affichages'), posL = jm.filter((x) => +x.position > 0), pos = posL.length ? posL.reduce((a, x) => a + +x.position, 0) / posL.length : null;
    const derV = (m) => { const l = (ST || []).filter((x) => x.mesure === m); return l.length ? l[l.length - 1].valeur : null; };
    const premV = (m) => { const l = (ST || []).filter((x) => x.mesure === m && x.le >= debut); return l.length > 1 ? l[0].valeur : null; };
    const posts = (MP || []).filter((m) => m.reseau === 'Instagram' || m.portee);
    const engP = (m) => (m.portee ? ((+m.interactions || 0) + (+m.enregistrements || 0) + (+m.partages || 0)) / m.portee * 100 : null);
    const avecE = posts.map((m) => ({ m, e: engP(m) })).filter((x) => x.e != null), moy = avecE.length ? avecE.reduce((a, x) => a + x.e, 0) / avecE.length : null;
    const tries = avecE.slice().sort((a, b) => b.e - a.e);
    const A = analyserPosts(MP90 || []);
    const topR = (GT || []).filter((x) => x.type === 'recherche'), topP = (GT || []).filter((x) => x.type === 'page');
    const ctx = { nbPosts: (MP || []).filter((m) => m.reseau === 'Instagram').length || (MP || []).length, nbReels: (MP || []).filter((m) => m.format === 'Reel').length, topRecherche: topR[0], position: pos };
    const bilanAuto = [
      jm.length ? 'Google : ' + nbFr(clics) + ' visites venues de Google (' + (evo(clics, som(jp, 'clics')) == null ? 'premier mois mesuré' : (evo(clics, som(jp, 'clics')) >= 0 ? '+' : '') + Math.round(evo(clics, som(jp, 'clics'))) + ' % vs ' + MOIS_FR[+mPrec.slice(5) - 1]) + '), ' + nbFr(affi) + ' affichages dans les résultats.' : null,
      (MP || []).length ? 'Réseaux : ' + (MP || []).length + ' publications (Instagram + Facebook)' + (moy != null ? ', engagement moyen ' + nbFr(moy, 1) + ' %' : '') + (tries[0] ? '. Meilleur post : « ' + (tries[0].m.texte || '').replace(/\s+/g, ' ').slice(0, 70) + '… » (' + nbFr(tries[0].e, 1) + ' %).' : '.') : 'Réseaux : aucune publication mesurée ce mois-ci.',
      derV('Instagram · abonnés') != null ? 'Communauté : ' + nbFr(derV('Instagram · abonnés')) + ' abonnés Instagram' + (derV('Facebook · abonnés') != null ? ', ' + nbFr(derV('Facebook · abonnés')) + ' sur Facebook' : '') + '.' : null,
      null].filter(Boolean).map((x) => '• ' + x).join('\n');
    const bilan = el('textarea', { className: 'rp-texte', rows: 7 }); bilan.value = (R0 && R0.bilan) || bilanAuto;
    const strat = el('textarea', { className: 'rp-texte', rows: 9 }); strat.value = (R0 && R0.strategie) || strategieAuto(A, ctx);
    const msg = el('span', { className: 'info' });
    const sauver = async () => { const { error } = await sb.from('rapports').upsert({ entite: compte, mois, bilan: bilan.value, strategie: strat.value, maj: new Date().toISOString(), par: etat.prenom || null }, { onConflict: 'entite,mois' }); msg.textContent = error ? 'Erreur : ' + error.message : '✓ Enregistré'; };
    const auto = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
    const claude = () => window.open('https://claude.ai/new?q=' + encodeURIComponent('Tu es stratège en communication digitale. Voici le bilan de ' + moisLib(mois) + ' pour ' + nomC + ' :\n' + bilan.value + '\n\nCe qui marche (analyse des posts) :\n' + (A ? A.traits.map((t) => '- ' + t.nom + ' : portée ×' + nbFr(t.portee, 1) + ', engagement ' + (t.eng >= 0 ? '+' : '') + nbFr(t.eng, 1) + ' pt (' + t.n + ' posts)').join('\n') : 'pas assez de posts') + '\n\nRecherches Google principales : ' + topR.slice(0, 5).map((r) => r.cle + ' (' + r.clics + ')').join(', ') + '\n\nRédige en français, de façon claire et concrète : 1) un bilan du mois en 5 lignes, 2) la stratégie de ' + moisLib(mSuiv) + ' : objectifs chiffrés, piliers de contenu, formats et rythme, 4 idées de posts précises, actions site/Google.'), '_blank', 'noopener');
    const tuileR = (v, l, d) => el('div', { className: 'rp-tuile' }, el('b', {}, v), el('span', {}, l), d == null || !isFinite(d) ? null : el('small', { className: d >= 0 ? 'haut' : 'bas' }, (d >= 0 ? '▲ +' : '▼ ') + Math.round(d) + ' %'));
    const page = el('article', { className: 'rapport' },
      el('header', { className: 'rp-couv' }, el('small', {}, 'Rapport mensuel' + (['festival', 'brasserie'].includes(compte) ? ' · Camille Aubert' : ' · Agence Origin')), el('h1', {}, nomC), el('p', {}, 'Bilan de ' + moisLib(mois) + ' & stratégie de ' + moisLib(mSuiv)), el('small', {}, 'Édité le ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }))),
      el('section', { className: 'rp-sec' }, el('h2', {}, '1. Les chiffres du mois'),
        el('div', { className: 'rp-tuiles' },
          jm.length ? tuileR(nbFr(clics), 'visites depuis Google', evo(clics, som(jp, 'clics'))) : null,
          jm.length ? tuileR(nbFr(affi), 'affichages Google', evo(affi, som(jp, 'affichages'))) : null,
          pos ? tuileR(nbFr(pos, 1), 'position moyenne Google') : null,
          derV('Instagram · abonnés') != null ? tuileR(nbFr(derV('Instagram · abonnés')), 'abonnés Instagram', premV('Instagram · abonnés') ? evo(derV('Instagram · abonnés'), premV('Instagram · abonnés')) : null) : null,
          derV('Facebook · abonnés') != null ? tuileR(nbFr(derV('Facebook · abonnés')), 'abonnés Facebook', premV('Facebook · abonnés') ? evo(derV('Facebook · abonnés'), premV('Facebook · abonnés')) : null) : null,
          tuileR(String((MP || []).length), 'publications'), moy != null ? tuileR(nbFr(moy, 1) + ' %', 'engagement moyen') : null),
        jm.length > 1 ? el('div', { className: 'rp-graphe' }, el('h3', {}, 'Visites depuis Google, jour par jour' + (dernierJ < +finMois(mois).slice(8) ? ' (du 1er au ' + dernierJ + ', comparé aux mêmes jours du mois précédent)' : '')), grapheCourbe(jm.map((x) => [x.jour, x.clics]), '#7A1A37', ' visites')) : null),
      el('section', { className: 'rp-sec' }, el('h2', {}, '2. Ce qu’on a publié et ce qui a marché'),
        avecE.length ? el('div', { className: 'rp-graphe' }, el('h3', {}, 'Engagement de chaque publication'), grapheBarres(avecE.map(({ m, e }) => ({ v: e, c: e >= (moy || 0) * 1.2 ? '#2F8F6B' : e <= (moy || 0) * 0.7 ? '#D97757' : '#C9B8A8', t: (m.texte || '').slice(0, 50), d: dateCourteFr(m.jour) })), moy)) : el('p', {}, 'Aucune publication mesurée ce mois-ci.'),
        tries.length ? el('div', { className: 'rp-deux' },
          el('div', {}, el('h3', {}, '🏆 Les plus performantes'), tries.slice(0, 3).map(({ m, e }) => el('p', { className: 'rp-post' }, el('b', {}, nbFr(e, 1) + ' % · ' + (m.format || m.reseau) + ' · ' + dateCourteFr(m.jour)), el('br'), (m.texte || '').replace(/\s+/g, ' ').slice(0, 130) + '…'))),
          el('div', {}, el('h3', {}, '🔁 Les moins performantes'), tries.slice(-2).reverse().map(({ m, e }) => el('p', { className: 'rp-post' }, el('b', {}, nbFr(e, 1) + ' % · ' + (m.format || m.reseau) + ' · ' + dateCourteFr(m.jour)), el('br'), (m.texte || '').replace(/\s+/g, ' ').slice(0, 130) + '…')))) : null,
        A ? el('div', { className: 'rp-graphe' }, blocCeQuiMarche(A, 'sur 3 mois')) : null),
      topR.length ? el('section', { className: 'rp-sec' }, el('h2', {}, '3. Le site et Google'), el('div', { className: 'rp-deux' },
        el('div', {}, el('h3', {}, 'Ce que les gens tapent sur Google'), barresH(topR.slice(0, 7).map((x) => ({ l: x.cle, v: x.clics })), '#7A1A37')),
        el('div', {}, el('h3', {}, 'Pages les plus visitées'), barresH(topP.slice(0, 6).map((x) => ({ l: x.cle.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/', v: x.clics })), '#1B1725')))) : null,
      el('section', { className: 'rp-sec rp-saut' }, el('h2', {}, (topR.length ? '4' : '3') + '. Bilan de ' + MOIS_FR[+mois.slice(5) - 1]), bilan,
        null),
      el('section', { className: 'rp-sec' }, el('h2', {}, (topR.length ? '5' : '4') + '. Stratégie de ' + moisLib(mSuiv)), strat,
        (() => { const pl = (PS || []).filter((p) => (ESP ? ESP.includes(p.espace) : (p.client || '').toLowerCase().includes(nomC.toLowerCase().split(' ').pop()))); return pl.length ? el('div', {}, el('h3', {}, 'Déjà au calendrier'), el('ul', { className: 'rp-liste' }, pl.slice(0, 14).map((p) => el('li', {}, dateCourteFr(p.jour) + ' · ' + [p.reseau, p.format].filter(Boolean).join(' · ') + ' — ' + (p.sujet || ''))))) : null; })()),
      el('footer', { className: 'rp-pied' }, 'Camille Aubert'));
    const choixM = el('select', { onchange: async (e) => { await sauver(); mois = e.target.value; rendre(); } }, [...Array(12)].map((_, i) => moisDecale(aujourdhui().slice(0, 7), -i)).map((m) => el('option', { value: m, selected: m === mois }, moisLib(m))));
    voile.replaceChildren(el('div', { className: 'rp-cadre' },
      el('div', { className: 'rp-barre' }, el('b', {}, '📄 Rapport · ' + nomC), choixM,
        el('button', { className: 'btn btn-l mini', onclick: claude }, '✍️ Aide à la rédaction'),
        el('button', { className: 'btn btn-l mini', onclick: sauver }, 'Enregistrer'), msg,
        el('button', { className: 'btn mini', onclick: async () => { await sauver(); document.body.classList.add('impression'); const t0 = document.title; document.title = 'Rapport ' + nomC + ' - ' + moisLib(mois); setTimeout(() => { window.print(); document.title = t0; document.body.classList.remove('impression'); }, 300); } }, '⬇️ Télécharger en PDF'),
        el('button', { className: 'btn btn-l mini', style: 'margin-left:auto', onclick: fermer }, 'Fermer')),
      page));
    [bilan, strat].forEach((t) => { t.oninput = () => auto(t); setTimeout(() => auto(t), 50); });
  };
  document.body.append(voile);
  voile.append(el('p', { className: 'info', style: 'margin:auto' }, 'Préparation du rapport…'));
  await rendre();
}

// ---------- Analytique (15/12/2026) ----------
// 1. Mon travail : calculé tout seul depuis les tâches (faite_le, échéances, qui).
// 2. Mes chiffres : réseaux, ventes, billetterie, clients de l'agence — saisis à chaque relevé (tâches récurrentes) et gardés dans la table « stats ».
const STATS_ENTITES = [['festival', 'Ours en Scène'], ['brasserie', 'Brasserie Caquot'], ['Un brin de Cosette', 'Un brin de Cosette'], ['La Banche', 'La Banche'], ['Charcutier du Nivolet', 'Charcutier du Nivolet'], ['Grési Paysage', 'Grési Paysage'], ['Pharmacie des Grands Moulins', 'Pharmacie des Grands Moulins'], ['GI-Photo', 'GI-Photo'], ['Chez Pejo', 'Chez Pejo'], ['2JPRO Carrelage', '2JPRO Carrelage'], ['L\'OURS', 'L\'Ours'], ['Place aux Possibles', 'Place aux Possibles'], ['agence', 'Agence Origin']];
const STATS_MESURES = ['Instagram · abonnés', 'Instagram · portée 30 j', 'Instagram · interactions 30 j', 'Facebook · abonnés', 'Facebook · portée 30 j', 'Facebook · interactions 30 j', 'LinkedIn · abonnés', 'Billets vendus (cumul)', 'Billetterie · recette (€)', 'Ventes magasin (€)', 'Privatisations (nb)', 'Privatisations (€)', 'Site · visites 30 j', 'Posts publiés (mois)'];
async function pageAnalytique() {
  const auj = aujourdhui(), eq = vueEquipe();
  const T0 = await toutLire(() => sb.from('taches').select('id, texte, echeance, espace, faite, faite_le, faite_par, qui, attente').order('id'));
  const T = (T0 || []).filter((t) => !/^🗑/.test(t.texte || '') && (!eq || ['festival', 'oes', 'brasserie', 'bc'].includes(t.espace)));
  const CAN = { festival: 'oes', oes: 'oes', brasserie: 'bc', bc: 'bc', agence: 'ao', clients: 'ao', ao: 'ao', veilleuse: 've', ve: 've' };
  const ce = (e) => CAN[e] || 'perso';
  const lundi = (d) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString('sv-SE'); };
  const semaines = [...Array(8)].map((_, i) => { const x = new Date(lundi(auj) + 'T12:00:00'); x.setDate(x.getDate() - 7 * (7 - i)); return x.toLocaleDateString('sv-SE'); });
  const faites = T.filter((t) => t.faite && t.faite_le);
  const parSem = semaines.map((s0) => { const f = faites.filter((t) => lundi(new Date(t.faite_le).toLocaleDateString('sv-SE')) === s0); const o = {}; f.forEach((t) => { o[ce(t.espace)] = (o[ce(t.espace)] || 0) + 1; }); return { s0, n: f.length, o }; });
  const mx = Math.max(1, ...parSem.map((x) => x.n));
  const cetteSem = parSem[7].n, semPrec = parSem[6].n;
  const enRetard = T.filter((t) => !t.faite && !t.attente && t.echeance && t.echeance < auj).length;
  const enAttente = T.filter((t) => !t.faite && t.attente).length;
  const aLHeure = faites.filter((t) => t.echeance), ponct = aLHeure.length ? Math.round(aLHeure.filter((t) => new Date(t.faite_le).toLocaleDateString('sv-SE') <= t.echeance).length / aLHeure.length * 100) : null;
  const dimanche = (() => { const x = new Date(lundi(auj) + 'T12:00:00'); x.setDate(x.getDate() + 6); return x.toLocaleDateString('sv-SE'); })();
  const minutesT = (t) => { const m = String(t || '').match(/^(?:(\d+) h(?: (\d+))?|(\d+) min) · /); return m ? (m[3] ? +m[3] : +m[1] * 60 + (+m[2] || 0)) : 0; };
  const resteSem = T.filter((t) => !t.faite && t.echeance && t.echeance <= dimanche).reduce((a, t) => a + minutesT(t.texte), 0);
  const parMeline = faites.filter((t) => t.faite_par === 'Méline' && lundi(new Date(t.faite_le).toLocaleDateString('sv-SE')) === semaines[7]).length;
  const kpi = (v, l, c) => el('div', { className: 'kpi' }, el('b', { style: c ? 'color:' + c : '' }, String(v)), el('span', {}, l));
  const heures = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '') : m + ' min');
  const blocTravail = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '📈 Mon travail'), el('p', { className: 'sous-maquette' }, 'Calculé tout seul à partir des tâches cochées dans le QG.'),
    el('div', { className: 'kpis' }, kpi(cetteSem, 'faites cette semaine' + (semPrec ? ' (' + (cetteSem >= semPrec ? '+' : '') + (cetteSem - semPrec) + ' vs sem. dernière)' : '')), kpi(enRetard, 'en retard', enRetard ? '#B42318' : ''), kpi(enAttente, 'en attente de quelqu’un'), kpi(resteSem ? heures(resteSem) : '—', 'prévues d’ici dimanche'), kpi(ponct == null ? '—' : ponct + ' %', 'faites à temps'), kpi(parMeline, 'faites par Méline cette semaine', '#2F8F6B')),
    el('div', { className: 'barres-sem' }, parSem.map((x) => el('div', { className: 'barre-sem', title: x.n + ' tâche(s) faite(s)' },
      el('div', { className: 'pile-sem', style: 'height:' + Math.round(x.n / mx * 120) + 'px' }, ['oes', 'bc', 'ao', 've', 'perso'].filter((k) => x.o[k]).map((k) => el('span', { style: 'flex:' + x.o[k] + ';background:' + vif(k), title: (ENT[k] || ENT.perso)[0] + ' : ' + x.o[k] }))),
      el('small', {}, String(x.n)), el('small', { className: 'info' }, new Date(x.s0 + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))))),
    el('div', { className: 'ligne', style: 'gap:10px;flex-wrap:wrap;margin-top:6px' }, ['oes', 'bc', 'ao', 've', 'perso'].map((k) => el('span', { className: 'info' }, el('span', { style: 'display:inline-block;width:10px;height:10px;border-radius:3px;background:' + vif(k) + ';margin-right:4px' }), (ENT[k] || ENT.perso)[0]))));
  // --- mes chiffres ---
  const { data: S0 } = await sb.from('stats').select('*').order('le', { ascending: true });
  const S = S0 || [];
  const entites = eq ? STATS_ENTITES.filter(([k]) => ['festival', 'brasserie'].includes(k)) : STATS_ENTITES;
  const selE = el('select', {}, entites.map(([k, l]) => el('option', { value: k }, l)));
  const selM = el('input', { list: 'liste-mesures', placeholder: 'Ex. Instagram · abonnés' });
  const dl = el('datalist', { id: 'liste-mesures' }, STATS_MESURES.map((m) => el('option', { value: m })));
  const val = el('input', { type: 'number', step: 'any', placeholder: 'Valeur', style: 'max-width:130px' });
  const dte = el('input', { type: 'date', value: auj, style: 'max-width:160px' });
  const err = el('p', { className: 'info', style: 'margin:0' });
  const ajouter = async () => { if (!selM.value.trim() || val.value === '') { err.textContent = 'Il manque la mesure ou la valeur.'; return; }
    const { error } = await sb.from('stats').insert({ entite: selE.value, mesure: selM.value.trim().slice(0, 80), valeur: Number(val.value), le: dte.value || auj }); if (error) return alerteErreur(error); rendu(); };
  const groupes = {}; S.forEach((x) => { const k = x.entite + '||' + x.mesure; (groupes[k] = groupes[k] || []).push(x); });
  const nomE = (k) => (STATS_ENTITES.find((e) => e[0] === k) || [k, k])[1];
  const fmt = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const spark = (l) => { const v = l.slice(-12).map((x) => +x.valeur), mn = Math.min(...v), mx2 = Math.max(...v), w = 90, h = 26; if (v.length < 2) return null;
    const pts = v.map((y, i) => (i * w / (v.length - 1)).toFixed(1) + ',' + (h - (mx2 === mn ? h / 2 : (y - mn) / (mx2 - mn) * h)).toFixed(1)).join(' ');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', w); svg.setAttribute('height', h + 2); svg.setAttribute('viewBox', '0 -1 ' + w + ' ' + (h + 2));
    const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', '#1B1725'); pl.setAttribute('stroke-width', '2'); svg.append(pl); return svg; };
  const parEnt = {}; Object.entries(groupes).forEach(([k, l]) => { const [e] = k.split('||'); (parEnt[e] = parEnt[e] || []).push([k.split('||')[1], l]); });
  const blocChiffres = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '🔢 Mes chiffres'),
    el('p', { className: 'sous-maquette' }, 'Réseaux, ventes, billetterie, clients : note les chiffres à chaque relevé (tâches « Stats » du lundi et du début de mois), le QG garde l’historique et la courbe.'),
    el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap;align-items:center' }, selE, selM, dl, val, dte, el('button', { className: 'btn', type: 'button', onclick: ajouter }, 'Ajouter')), err,
    Object.keys(parEnt).length ? el('div', { className: 'stats-grille' }, Object.entries(parEnt).map(([e, ms]) => el('div', { className: 'stats-carte' }, el('b', {}, nomE(e)),
      ms.map(([m, l]) => { const d = l[l.length - 1], p = l[l.length - 2], dif = p ? d.valeur - p.valeur : null;
        return el('div', { className: 'stats-ligne' }, el('span', { className: 'stats-m' }, m), spark(l), el('b', {}, fmt(d.valeur)),
          dif == null ? el('small', { className: 'info' }, '1er relevé') : el('small', { style: 'color:' + (dif > 0 ? '#2F8F6B' : dif < 0 ? '#B42318' : '#6B7280') }, (dif > 0 ? '▲ +' : dif < 0 ? '▼ ' : '= ') + (dif ? fmt(dif) : '') + (p.valeur ? ' (' + (dif >= 0 ? '+' : '') + Math.round(dif / p.valeur * 100) + ' %)' : '')),
          el('small', { className: 'info' }, new Date(d.le + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))); })))) : el('p', { className: 'info' }, 'Aucun chiffre pour l’instant : le premier relevé est prévu lundi 4 janvier.'));

  // --- 3. retour sur chaque contenu publié : chiffres, verdict, leçon → la stratégie se revoit ---
  let { data: P0 } = await sb.from('posts').select('id, jour, espace, client, reseau, format, sujet, publie, bilan, verdict, verdict_auto, lecon, bilan_le').lte('jour', auj).order('jour', { ascending: false }).limit(300);
  P0 = (P0 || []).filter((p) => !eq || ['festival', 'brasserie'].includes(p.espace));
  const nomP = (p) => [p.client || nomEntite(p.espace), p.reseau, p.format].filter(Boolean).join(' · ');
  const aAnalyser = P0.filter((p) => !p.verdict && p.jour <= ajouterJours(-2));
  const analyses = P0.filter((p) => p.verdict);
  const eng = (p) => { const b = p.bilan || {}; return b.portee ? (+(b.interactions || 0) + +(b.enregistrements || 0) + +(b.partages || 0)) / b.portee * 100 : null; };
  const VERD = { ok: ['✅', 'A marché'], moyen: ['😐', 'Moyen'], repenser: ['🔁', 'À repenser'] };
  const formBilan = (p) => { const f = {}; const champ = (k, l) => (f[k] = el('input', { type: 'number', min: 0, placeholder: l, value: (p.bilan || {})[k] ?? '', style: 'max-width:120px' }));
    const lecon = el('input', { placeholder: 'Ce qu’on retient (ex. les vidéos de l’équipe marchent mieux le jeudi)', value: p.lecon || '', style: 'flex:1;min-width:220px' });
    const sauver = async (v) => { const b = {}; Object.entries(f).forEach(([k, i]) => { if (i.value !== '') b[k] = Number(i.value); });
      const { error } = await sb.from('posts').update({ bilan: b, verdict: v, lecon: lecon.value.trim() || null, bilan_le: new Date().toISOString() }).eq('id', p.id); if (error) return alerteErreur(error); rendu(); };
    return el('div', { className: 'bilan-post' }, el('div', {}, el('b', {}, p.sujet || '(sans sujet)'), el('small', { className: 'info' }, ' · ' + nomP(p) + ' · ' + new Date(p.jour + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))),
      el('div', { className: 'ligne', style: 'gap:6px;flex-wrap:wrap' }, champ('portee', 'Portée'), champ('vues', 'Vues'), champ('interactions', 'J’aime + comm.'), champ('enregistrements', 'Enregistr.'), champ('partages', 'Partages'), champ('clics', 'Clics / visites site')),
      el('div', { className: 'ligne', style: 'gap:6px;flex-wrap:wrap' }, lecon, ...Object.entries(VERD).map(([k, [e, l]]) => el('button', { className: 'btn btn-l mini', onclick: () => sauver(k) }, e + ' ' + l)))); };
  // synthèse par réseau / format / entité, sur les 90 derniers jours
  const recents = analyses.filter((p) => p.jour >= ajouterJours(-90));
  const synth = (cle) => { const o = {}; recents.forEach((p) => { const k = cle(p) || '—'; (o[k] = o[k] || []).push(p); });
    return Object.entries(o).map(([k, l]) => { const e = l.map(eng).filter((x) => x != null); return { k, n: l.length, ok: l.filter((p) => p.verdict === 'ok').length, rep: l.filter((p) => p.verdict === 'repenser').length, eng: e.length ? e.reduce((a, b) => a + b, 0) / e.length : null }; }).sort((a, b) => (b.eng || 0) - (a.eng || 0)); };
  const tableSynth = (titre, l) => el('div', { className: 'stats-carte' }, el('b', {}, titre), l.map((r) => el('div', { className: 'stats-ligne' }, el('span', { className: 'stats-m' }, r.k), el('b', {}, r.eng == null ? '—' : r.eng.toFixed(1) + ' %'), el('small', { className: 'info' }, r.n + ' contenu' + (r.n > 1 ? 's' : '') + ' · ✅ ' + r.ok + ' · 🔁 ' + r.rep))));
  const alertes = [...synth((p) => p.client || nomEntite(p.espace)), ...synth((p) => p.format)].filter((r) => r.n >= 3 && r.rep / r.n >= 0.5);
  const blocContenus = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '🧪 Retour sur chaque contenu'),
    el('p', { className: 'sous-maquette' }, 'Chaque post publié a son bilan (2 à 7 jours après) : les chiffres de Meta Business Suite / Instagram, un verdict et la leçon à retenir. Le taux d’engagement = (j’aime + commentaires + enregistrements + partages) ÷ portée.'),
    alertes.length ? el('div', { className: 'bandeau-limite' }, alertes.map((r) => el('div', { className: 'limite rouge' }, '🔁 Stratégie à repenser : ' + r.k, el('b', {}, r.rep + ' contenus sur ' + r.n + ' à repenser (90 j)')))) : null,
    aAnalyser.length ? el('details', { className: 'groupe-retard', open: true }, el('summary', {}, '📝 À analyser (' + aAnalyser.length + ')'), el('div', { className: 'pile', style: 'gap:10px' }, aAnalyser.slice(0, 8).map(formBilan)), aAnalyser.length > 8 ? el('p', { className: 'info' }, '+ ' + (aAnalyser.length - 8) + ' autres plus anciens') : null)
      : el('p', { className: 'info' }, '✓ Tous les contenus publiés ont leur bilan.'),
    recents.length ? el('div', { className: 'stats-grille' }, tableSynth('Par réseau', synth((p) => p.reseau)), tableSynth('Par format', synth((p) => p.format)), tableSynth('Par compte', synth((p) => p.client || nomEntite(p.espace)))) : null,
    analyses.length ? el('details', {}, el('summary', {}, '🏆 Les contenus analysés, du meilleur au moins bon (' + analyses.length + ')'),
      el('div', { className: 'pile', style: 'gap:4px' }, analyses.slice().sort((a, b) => (eng(b) || -1) - (eng(a) || -1)).slice(0, 40).map((p) => el('div', { className: 'stats-ligne' }, el('span', {}, VERD[p.verdict] ? VERD[p.verdict][0] : '•'), el('span', { className: 'stats-m' }, (p.sujet || '') + ' · ' + nomP(p) + (p.verdict_auto ? ' · auto' : '')), el('b', {}, eng(p) == null ? '—' : eng(p).toFixed(1) + ' %'), p.lecon ? el('small', { className: 'info' }, '💡 ' + p.lecon) : null)))) : null);


  // --- 0. vue d'ensemble façon Meta Business Suite : un compte, ses chiffres clés et ses courbes ---
  const [{ data: GJ }, { data: GT }, { data: MP }] = await Promise.all([sb.from('gsc_jours').select('*').order('jour'), sb.from('gsc_top').select('*').order('clics', { ascending: false }), sb.from('meta_posts').select('*').gte('jour', ajouterJours(-60)).order('jour')]);
  const dispo = [...new Set([...(GJ || []).map((x) => x.entite), ...(MP || []).map((x) => x.entite), ...S.map((x) => x.entite)])];
  const ordreE = STATS_ENTITES.map((e) => e[0]).filter((k) => dispo.includes(k)).concat(dispo.filter((k) => !STATS_ENTITES.some((e) => e[0] === k)));
  const compte = ordreE.includes(etat.anaCompte) ? etat.anaCompte : ordreE[0];
  let blocVue = null;
  if (compte) {
    const jours = (GJ || []).filter((x) => x.entite === compte), j28 = jours.slice(-28), j56 = jours.slice(-56, -28);
    const somme = (l, k) => l.reduce((a, x) => a + +x[k], 0), evo = (a, b) => (b ? (a - b) / b * 100 : null);
    const clics = somme(j28, 'clics'), affi = somme(j28, 'affichages'), clicsAv = somme(j56, 'clics'), affiAv = somme(j56, 'affichages');
    const posL = j28.filter((x) => +x.position > 0), pos = posL.length ? posL.reduce((a, x) => a + +x.position, 0) / posL.length : null;
    const der2 = (m) => { const l = groupes[compte + '||' + m] || []; return l.length ? l[l.length - 1].valeur : null; };
    const posts = (MP || []).filter((x) => x.entite === compte), engP = (m) => (m.portee ? ((+m.interactions || 0) + (+m.enregistrements || 0) + (+m.partages || 0)) / m.portee * 100 : null);
    const avecE = posts.map((m) => ({ m, e: engP(m) })).filter((x) => x.e != null), moy = avecE.length ? avecE.reduce((a, x) => a + x.e, 0) / avecE.length : null;
    const porteePosts = posts.reduce((a, m) => a + (+m.portee || 0), 0);
    const top = (GT || []).filter((x) => x.entite === compte);
    const coul = vif({ festival: 'oes', brasserie: 'bc', agence: 'ao' }[compte] || 'ao');
    const meilleurs = avecE.slice().sort((a, b) => b.e - a.e).slice(0, 3);
    blocVue = el('section', { className: 'bloc blanc carte-maquette vue-ana' },
      el('div', { className: 'ligne', style: 'gap:6px;flex-wrap:wrap;margin-bottom:12px' }, ordreE.map((k) => el('button', { className: 'filtre' + (k === compte ? ' actif' : ''), onclick: () => { etat.anaCompte = k; rendu(); } }, nomE(k)))),
      el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap;margin:-4px 0 14px' }, el('button', { className: 'btn', onclick: () => { const d = new Date(); ouvrirRapport(compte, d.getDate() <= 10 ? moisDecale(aujourdhui().slice(0, 7), -1) : aujourdhui().slice(0, 7)); } }, '📄 Rapport mensuel de ' + nomE(compte) + ' (bilan + stratégie, PDF)')),
      el('div', { className: 'tuiles-kpi' },
        jours.length ? tuile(nbFr(clics), 'Clics depuis Google (28 j)', evo(clics, clicsAv), '#1A73E8') : null,
        jours.length ? tuile(nbFr(affi), 'Affichages dans Google', evo(affi, affiAv)) : null,
        jours.length && affi ? tuile(nbFr(clics / affi * 100, 1) + ' %', 'Taux de clic Google') : null,
        pos ? tuile(nbFr(pos, 1), 'Position moyenne Google') : null,
        der2('Instagram · abonnés') != null ? tuile(nbFr(der2('Instagram · abonnés')), 'Abonnés Instagram', null, '#C13584') : null,
        der2('Facebook · abonnés') != null ? tuile(nbFr(der2('Facebook · abonnés')), 'Abonnés Facebook', null, '#1877F2') : null,
        der2('Instagram · portée 28 j') != null ? tuile(nbFr(der2('Instagram · portée 28 j')), 'Portée Instagram (28 j)') : null,
        posts.length ? tuile(String(posts.length), 'Posts publiés (60 j)') : null,
        moy != null ? tuile(nbFr(moy, 1) + ' %', 'Engagement moyen des posts', null, '#2F8F6B') : null),
      el('div', { className: 'graphes-ana' },
        jours.length ? el('div', { className: 'carte-graphe' }, el('h4', {}, 'Clics depuis Google, jour par jour'), grapheCourbe(jours.slice(-90).map((x) => [x.jour, x.clics]), '#1A73E8', ' clics')) : null,
        jours.length ? el('div', { className: 'carte-graphe' }, el('h4', {}, 'Affichages dans les résultats Google'), grapheCourbe(jours.slice(-90).map((x) => [x.jour, x.affichages]), '#1B1725', ' affichages')) : null,
        avecE.length ? el('div', { className: 'carte-graphe large' }, el('h4', {}, 'Engagement de chaque post (60 j) · vert = au-dessus de la moyenne'),
          grapheBarres(avecE.map(({ m, e }) => ({ v: e, c: e >= (moy || 0) * 1.2 ? '#2F8F6B' : e <= (moy || 0) * 0.7 ? '#D97757' : '#C9B8A8', t: m.reseau + ' · ' + dateCourteFr(m.jour) + ' · ' + (m.texte || '').slice(0, 60), d: dateCourteFr(m.jour) })), moy),
          meilleurs.length ? el('div', { className: 'top-posts' }, el('b', {}, '🏆 Meilleurs posts'), meilleurs.map(({ m, e }) => el('a', { href: m.lien, target: '_blank', rel: 'noopener', className: 'top-post' }, el('span', {}, (m.reseau === 'Instagram' ? '📸 ' : '📘 ') + dateCourteFr(m.jour) + ' · ' + (m.format || '')), el('span', { className: 'tp-t' }, (m.texte || '(sans texte)').slice(0, 90)), el('b', {}, nbFr(e, 1) + ' %'), el('small', { className: 'info' }, nbFr(m.portee) + ' personnes touchées')))) : null) : null,
        (() => { const A1 = analyserPosts(posts); return A1 ? blocCeQuiMarche(A1, nomE(compte)) : blocCeQuiMarche(analyserPosts(MP || []), 'tous les comptes'); })(),
        top.some((x) => x.type === 'recherche') ? el('div', { className: 'carte-graphe' }, el('h4', {}, '🔎 Ce que les gens tapent sur Google'), barresH(top.filter((x) => x.type === 'recherche').slice(0, 8).map((x) => ({ l: x.cle, v: x.clics, sub: nbFr(x.affichages) + ' affichages · position ' + nbFr(x.position, 1) })), '#1A73E8')) : null,
        top.some((x) => x.type === 'page') ? el('div', { className: 'carte-graphe' }, el('h4', {}, '📄 Pages les plus visitées depuis Google'), barresH(top.filter((x) => x.type === 'page').slice(0, 8).map((x) => ({ l: x.cle.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/', v: x.clics })), '#1B1725')) : null),
      !jours.length && !posts.length ? el('p', { className: 'info' }, 'Pas encore de données pour ce compte : elles arrivent au prochain relevé.') : null);
  }
  // --- relevé automatique Meta (fonction « releve-meta », chaque nuit à 6 h 17) ---
  let blocMeta = null;
  if (proprio() && !etat.apercu) {
    const [{ data: cleLe }, { data: R }, { data: C }] = await Promise.all([sb.rpc('cle_meta_presente'), sb.from('meta_releves').select('le, journal').order('id', { ascending: false }).limit(1), sb.from('meta_comptes').select('*').order('nom')]);
    const dernier = (R || [])[0];
    const cle = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Colle ici la clé Meta (elle ne sera plus jamais affichée)', style: 'flex:1;min-width:260px' });
    const msg = el('p', { className: 'info', style: 'margin:0' });
    const relancer = async (e) => { e.target.disabled = true; msg.textContent = '⏳ Relevé en cours (environ 30 secondes)…'; const { error } = await sb.rpc('lancer_releve_meta'); if (error) { msg.textContent = 'Erreur : ' + error.message; e.target.disabled = false; return; } setTimeout(rendu, 35000); };
    blocMeta = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '🔌 Relevé automatique Instagram + Facebook'),
      el('p', { className: 'sous-maquette' }, 'Chaque nuit à 6 h 17, le QG lit les chiffres de chaque page (abonnés, portée, interactions) et de chaque post des 60 derniers jours, remplit le bilan des posts du calendrier et donne un verdict auto (comparé à la moyenne du compte). Un verdict posé à la main n’est jamais remplacé.'),
      el('p', { style: 'margin:0' }, cleLe ? '🔑 Clé Meta enregistrée le ' + new Date(cleLe).toLocaleDateString('fr-FR') : '🔑 Pas encore de clé Meta : le relevé attend la clé (étapes ci-dessous).'),
      dernier ? el('div', { className: 'q-carte', style: 'margin:0' }, el('b', {}, 'Dernier relevé · ' + new Date(dernier.le).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })), el('ul', { style: 'margin:6px 0 0;padding-left:18px' }, (dernier.journal || []).map((l) => el('li', {}, l)))) : null,
      el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' }, cle, el('button', { className: 'btn', onclick: async () => { if (!cle.value.trim()) return; const { error } = await sb.rpc('enregistrer_cle_meta', { cle: cle.value.trim() }); cle.value = ''; if (error) { msg.textContent = 'Clé refusée : ' + error.message; return; } msg.textContent = '✓ Clé enregistrée. Lancement du premier relevé…'; await sb.rpc('lancer_releve_meta'); setTimeout(rendu, 35000); } }, 'Enregistrer la clé'),
        el('button', { className: 'btn btn-l', onclick: relancer }, '↻ Relever maintenant')), msg,
      (C || []).length ? el('details', {}, el('summary', {}, 'Pages Meta trouvées (' + C.length + ') : lesquelles suivre ?'), el('div', { className: 'pile', style: 'gap:6px;margin-top:6px' }, C.map((c) => { const sel = el('select', { onchange: async () => { await sb.from('meta_comptes').update({ entite: sel.value || null, actif: !!sel.value }).eq('page_id', c.page_id); rendu(); } }, el('option', { value: '' }, '— ne pas suivre —'), STATS_ENTITES.map(([k, l]) => el('option', { value: k, selected: c.actif && c.entite === k }, l)));
        return el('div', { className: 'stats-ligne' }, el('span', { className: 'stats-m' }, c.nom), sel); }))) : null,
      el('details', {}, el('summary', {}, 'Créer la clé Meta (une seule fois, gratuit, environ 15 minutes)'),
        el('ol', { style: 'line-height:1.6' },
          el('li', {}, 'Va sur developers.facebook.com › Mes apps › Créer une app › type « Entreprise ». Nom : « QG Relevé ». Relie-la à ton portefeuille d’entreprise.'),
          el('li', {}, 'Dans business.facebook.com › Paramètres › Utilisateurs › Utilisateurs système : crée « QG relevé » (rôle Administrateur).'),
          el('li', {}, 'Sur cet utilisateur système : « Attribuer des éléments » → coche les Pages (Brasserie Caquot, Ours en Scène et les clients) et leurs comptes Instagram, en lecture (« Afficher les performances »).'),
          el('li', {}, '« Générer un jeton » → choisis l’app « QG Relevé », expiration « Jamais », et coche : pages_show_list, pages_read_engagement, read_insights, instagram_basic, instagram_manage_insights, business_management.'),
          el('li', {}, 'Copie le jeton et colle-le dans le champ ci-dessus, puis « Enregistrer la clé ». Le premier relevé part tout de suite.')),
        el('p', { className: 'info' }, 'L’app peut rester en mode « développement » : elle ne lit que tes propres pages. Pour les pages des clients, il faut qu’elles soient dans ton portefeuille (accès partenaire), comme dans Meta Business Suite. Un compte Instagram non relié à sa page Facebook (ex. La Banche) ne remontera pas : il faudra le relier.')));
  }

  // --- Google Search Console (fonction « releve-gsc », chaque nuit à 6 h 27) ---
  let blocGsc = null;
  {
    const [{ data: E }, { data: G }] = await Promise.all([proprio() && !etat.apercu ? sb.rpc('gsc_etat') : Promise.resolve({ data: null }), sb.from('gsc_top').select('*').order('clics', { ascending: false })]);
    const parSite = {}; (G || []).forEach((x) => { (parSite[x.entite] = parSite[x.entite] || { site: x.site, recherche: [], page: [] })[x.type].push(x); });
    const der = (e, m) => { const l = (groupes[e + '||' + m] || []); return l.length ? l[l.length - 1].valeur : null; };
    const msgG = el('p', { className: 'info', style: 'margin:0' });
    const secret = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Colle ici le code secret du client Google (GOCSPX-…)', style: 'flex:1;min-width:260px' });
    blocGsc = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '🔍 Sites internet · Google'),
      el('p', { className: 'sous-maquette' }, 'Chaque nuit à 6 h 27, le QG lit Google Search Console : clics et affichages venus de Google, taux de clic, position moyenne, et les recherches et pages qui amènent du monde (28 derniers jours).'),
      E ? el('div', { className: 'pile', style: 'gap:8px' },
        el('p', { style: 'margin:0' }, (E.secret ? '🔑 Code secret Google enregistré' : '🔑 Il manque le code secret Google') + ' · ' + ((E.comptes || []).length ? 'Comptes connectés : ' + E.comptes.join(', ') : 'aucun compte Google connecté')),
        !E.secret ? el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' }, secret, el('button', { className: 'btn', onclick: async () => { if (!secret.value.trim()) return; const { error } = await sb.rpc('enregistrer_cle_google', { cle: secret.value.trim() }); secret.value = ''; if (error) { msgG.textContent = 'Refusé : ' + error.message; return; } rendu(); } }, 'Enregistrer')) : null,
        E.secret ? el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' },
          el('button', { className: 'btn', onclick: async () => { const { data: u, error } = await sb.rpc('gsc_url_connexion'); if (error) { msgG.textContent = error.message; return; } window.open(u, '_blank'); msgG.textContent = 'Autorise la lecture dans l’onglet Google qui s’ouvre, puis reviens ici et clique « Relever maintenant ».'; } }, (E.comptes || []).length ? '+ Connecter un autre compte Google' : 'Connecter Google'),
          el('button', { className: 'btn btn-l', onclick: async (e) => { e.target.disabled = true; msgG.textContent = '⏳ Relevé Google en cours (environ 30 secondes)…'; await sb.rpc('lancer_releve_gsc'); setTimeout(rendu, 35000); } }, '↻ Relever maintenant')) : null, msgG) : null,
      false && Object.keys(parSite).length ? el('div', { className: 'stats-grille' }, Object.entries(parSite).map(([e, x]) => el('div', { className: 'stats-carte' },
        el('b', {}, nomE(e) + ' · ' + x.site),
        el('div', { className: 'ligne', style: 'gap:14px;flex-wrap:wrap' }, ...[['Google · clics 28 j', 'clics'], ['Google · affichages 28 j', 'affichages'], ['Google · taux de clic 28 j (%)', '% de clic'], ['Google · position moyenne', 'position']].map(([m, l]) => { const v = der(e, m); return v == null ? null : el('span', {}, el('b', {}, fmt(v)), ' ' + l); })),
        el('small', { className: 'info' }, 'Ce que les gens tapent sur Google :'),
        ...x.recherche.slice(0, 6).map((r) => el('div', { className: 'stats-ligne' }, el('span', { className: 'stats-m' }, '« ' + r.cle + ' »'), el('b', {}, fmt(r.clics) + ' clics'), el('small', { className: 'info' }, fmt(r.affichages) + ' affich. · pos. ' + fmt(r.position)))),
        el('small', { className: 'info' }, 'Pages les plus visitées depuis Google :'),
        ...x.page.slice(0, 5).map((r) => el('div', { className: 'stats-ligne' }, el('span', { className: 'stats-m' }, r.cle.replace(/^https?:\/\/(www\.)?/, '')), el('b', {}, fmt(r.clics) + ' clics')))))) : null);
  }
  const blocSite = el('section', { className: 'bloc blanc carte-maquette' }, el('h3', { className: 'titre-maquette' }, '🌐 Sites internet'),
    el('p', { className: 'sous-maquette' }, 'Visites, pages vues et provenance (réseaux, Google…) : à noter dans « Mes chiffres » avec les mesures « Site · … » à chaque relevé mensuel. Le relevé automatique demande de brancher Google Analytics ou Search Console (gratuits) — à faire ensemble.'));
  return [el('main', {}, el('div', { className: 'tableau large' }, el('h1', { className: 'bonjour' }, '📊 Analytique'), blocVue, blocContenus, blocTravail, blocChiffres,
    (blocMeta || blocGsc) ? el('details', { className: 'plus-details' }, el('summary', {}, '⚙️ Connexions Meta et Google (clés, comptes, journal des relevés)'), blocMeta, blocGsc) : null))];
}

async function pageAlertes() {
  await chargerReleves();
  const R = etat.releves.alertes;
  const vide = !R || Object.keys(R).length <= 1;
  return [el('main', {}, el('div', { className: 'tableau large' },
    enTete('Alertes', 'Envoyées sur ton téléphone à 8 h 13, 13 h 13 et 18 h 13 quand quelque chose demande ton attention.'),
    vide ? el('p', { className: 'vide' }, 'Aucune alerte copiée ici pour l’instant. Elles arriveront avec la prochaine copie du matin.') : bloc('Dernières alertes', luLe({ lu: R.__lu }), rendreLibre(R))))];
}

/* ---------- open space et réglages des alertes ---------- */
async function pageOpenSpace() {
  const [ca, cv, { data: dem }] = await Promise.all([contenuQG('agents'), contenuQG('valider'), sb.from('demandes').select('statut').in('statut', ['envoyee', 'en_cours', 'a_valider'])]);
  const ESPA = (ca.donnees && ca.donnees.ESPACES) || {}, BASE = (ca.donnees && ca.donnees.BASE) || [];
  const recos = ((cv.donnees && cv.donnees.RECOS) || []).filter((r) => { const e = (cv.etat || {})[r.id]; return !e || e === 'plus_tard'; });
  const nb = (s) => (dem || []).filter((d) => d.statut === s).length;
  const statut = (a) => {
    const r = recos.find((x) => (x.agent || '').toLowerCase().includes((a.nom || '').toLowerCase()) || (a.nom || '').toLowerCase().includes((x.agent || '').split('·')[0].trim().toLowerCase()));
    if (r) return ['attend', 'Attend ta validation : ' + r.titre];
    return ['travaille', 'Prépare : ' + ((a.equipe || [])[0] || 'sa veille') .toLowerCase()];
  };
  const bureau = (a) => { const [s, t] = statut(a);
    return el('div', { className: 'bureau' + (s === 'attend' ? ' attend' : '') },
      el('div', { className: 'ligne', style: 'flex-wrap:nowrap' }, el('span', { className: 'avatar', style: 'width:34px;height:34px;background:' + (a.couleur || '#1B1725') }, a.ini || '?'),
        el('div', { style: 'min-width:0' }, el('b', { style: 'font-size:14px;display:block' }, a.nom), el('span', { className: 'info' }, a.referent ? 'avec ' + a.referent : ''))),
      el('div', { className: 'ligne', style: 'flex-wrap:nowrap;align-items:flex-start' }, el('span', { className: 'voyant ' + s, 'aria-hidden': 'true' }), el('span', { className: 'desc', style: 'font-size:12.5px' }, t))); };
  return [el('main', {}, el('div', { className: 'tableau large' },
    enTete('Open space', 'Qui fait quoi en ce moment. Un voyant orange : l’agent attend ta décision dans « À valider ».'),
    el('div', { className: 'tuiles' },
      el('button', { className: 'tuile', onclick: () => { etat.page = 'valider'; rendu(); } }, el('span', {}, 'Propositions à valider'), el('b', {}, String(recos.length))),
      el('button', { className: 'tuile', onclick: () => { etat.page = 'claude'; rendu(); } }, el('span', {}, 'Demandes en attente de Claude'), el('b', {}, String(nb('envoyee') + nb('en_cours')))),
      el('button', { className: 'tuile' + (nb('a_valider') ? ' retard' : ''), onclick: () => { etat.page = 'claude'; rendu(); } }, el('span', {}, 'Réponses de Claude à valider'), el('b', {}, String(nb('a_valider')))),
      el('div', { className: 'tuile' }, el('span', {}, 'Agents au travail'), el('b', {}, String(BASE.length)))),
    ...Object.entries(ESPA).map(([k, [t, col]]) => { const l = BASE.filter((a) => a.esp === k); return l.length ? el('section', { className: 'piece', style: 'border-top:5px solid ' + col },
      el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('h3', { style: 'margin:0;font-size:15px' }, t), el('span', { className: 'info' }, l.length + ' agent' + (l.length > 1 ? 's' : ''))),
      el('div', { className: 'bureaux' }, l.map(bureau))) : null; })))];
}

const CHOIX_ALERTES = [
  ['avis', 'Nouvel avis Google', 'Agence, Charcutier du Nivolet, Chez Pejo'],
  ['devis', 'Devis qui expire', 'dans les 7 jours, une seule fois par devis'],
  ['abonnes', 'Chute d’abonnés ou de vues', 'sur les comptes suivis'],
  ['reconnexion', 'Reconnexion nécessaire', 'quand un service ne répond plus'],
  ['demandes', 'Réponses de Claude', 'quand une demande de l’appli est traitée'],
  ['bilan', 'Bilan du lundi', 'lundi vers 7 h 45']
];
async function pageReglages() {
  const { data } = await sb.from('reglages').select('donnees').eq('cle', 'alertes').maybeSingle();
  const D = Object.assign({ creneaux: { 8: true, 13: true, 18: true }, weekend: true }, (data && data.donnees) || {});
  CHOIX_ALERTES.forEach(([k]) => { if (D[k] === undefined) D[k] = true; });
  const enregistrer = async () => { const { error } = await sb.from('reglages').upsert({ cle: 'alertes', donnees: D, maj_le: new Date().toISOString() }); if (error) return alerteErreur(error); rendu(); };
  const interrupteur = (on, basculer, etiquette) => el('button', { className: 'interrupteur' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), 'aria-label': etiquette, onclick: basculer }, el('span', {}));
  const ligne = (titre, detail, on, basculer) => el('div', { className: 'ligne reglage' }, el('div', { style: 'flex:1;min-width:0' }, el('b', { style: 'display:block;font-size:14.5px' }, titre), el('span', { className: 'info' }, detail)), interrupteur(on, basculer, titre));
  const actives = CHOIX_ALERTES.filter(([k]) => D[k]).length;
  return [el('main', {}, el('div', { className: 'tableau', style: 'max-width:720px' },
    enTete('Réglages des alertes', 'Tu choisis ce qui sonne sur ton téléphone. Le reste attend dans l’appli.'),
    bloc('Ce qui m’alerte', actives + ' sur ' + CHOIX_ALERTES.length, ...CHOIX_ALERTES.map(([k, t, d]) => ligne(t, d, D[k], () => { D[k] = !D[k]; enregistrer(); }))),
    bloc('Quand', null,
      ...[['8', 'Le matin', 'vers 8 h 15'], ['13', 'Le midi', 'vers 13 h 15'], ['18', 'Le soir', 'vers 18 h 15']].map(([h, t, d]) => ligne(t, d, D.creneaux[h], () => { D.creneaux[h] = !D.creneaux[h]; enregistrer(); })),
      ligne('Week-end tranquille', 'rien le samedi et le dimanche, sauf urgence et semaines de festival', D.weekend, () => { D.weekend = !D.weekend; enregistrer(); })),
    el('p', { className: 'info' }, 'Les alertes arrivent par l’app Claude sur ton téléphone. Tes choix sont pris en compte au prochain passage.')))];
}

/* ---------- sauvegarde et export ---------- */
function telecharger(nom, contenu, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = el('a', { href: url, download: nom, style: 'display:none' }); document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
function classeurExcel(feuilles) {
  const x = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const cellule = (v) => typeof v === 'number' && isFinite(v) ? '<Cell><Data ss:Type="Number">' + v + '</Data></Cell>' : '<Cell><Data ss:Type="String">' + x(v) + '</Data></Cell>';
  return '<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
    '<Styles><Style ss:ID="t"><Font ss:Bold="1"/><Interior ss:Color="#F2EBE6" ss:Pattern="Solid"/></Style></Styles>\n' +
    feuilles.map(([nom, entetes, lignes]) => '<Worksheet ss:Name="' + x(nom).slice(0, 31) + '"><Table>\n<Row>' + entetes.map((h) => '<Cell ss:StyleID="t"><Data ss:Type="String">' + x(h) + '</Data></Cell>').join('') + '</Row>\n' +
      lignes.map((l) => '<Row>' + l.map(cellule).join('') + '</Row>').join('\n') + '\n</Table></Worksheet>').join('\n') + '\n</Workbook>';
}
async function toutCharger() {
  const lire = (table, ordre) => toutLire(() => { const q = sb.from(table).select('*').order(ordre || 'id'); return table === 'taches' ? q.order('id') : q; });
  const [fiches, coord, notes, rappels, taches, personnes, posts, demandes, memoire] = await Promise.all([
    lire('fiches_vue', 'nom'), lire('coordonnees', 'fiche_id'), lire('notes', 'cree_le'), lire('rappels', 'echeance'), lire('taches', 'cree_le'), lire('personnes', 'ordre'), lire('posts', 'jour'), lire('demandes', 'cree_le'), lire('memoire_agents', 'cree_le')]);
  return { fiches, coordonnees: coord, echanges: notes, rappels, taches, personnes, posts, demandes, memoire_agents: memoire };
}
async function pageSauvegarde() {
  const etatTexte = el('p', { className: 'info', role: 'status' });
  const jour = aujourdhui();
  const exporter = async (format) => {
    etatTexte.textContent = 'Préparation du fichier…';
    try {
      const D = await toutCharger();
      if (format === 'json') { telecharger('mon-qg-sauvegarde-' + jour + '.json', JSON.stringify({ exporte_le: new Date().toISOString(), ...D }, null, 2), 'application/json'); etatTexte.textContent = 'Sauvegarde téléchargée.'; return; }
      const nomFiche = Object.fromEntries(D.fiches.map((f) => [f.id, f.nom]));
      const co = Object.fromEntries(D.coordonnees.map((c) => [c.fiche_id, c]));
      const esp = (k) => (ESPACES[k] && ESPACES[k].nom) || k;
      const feuilles = [
        ['Clients et partenaires', ['Espace', 'Nom', 'Description', 'Étape', 'Température', 'Prochaine action', 'Échéance', 'Source', 'Montant (€)', 'E-mail', 'Téléphone', 'Adresse', 'Archivée'],
          D.fiches.map((f) => [esp(f.espace), f.nom, f.description, (ESPACES[f.espace] && ESPACES[f.espace].etapes[f.etape]) || f.etape, CHALEUR[f.chaleur] || f.chaleur, f.prochaine_action, f.echeance, f.source, f.montant == null ? '' : Number(f.montant), (co[f.id] || {}).email, (co[f.id] || {}).telephone, (co[f.id] || {}).adresse, f.archivee ? 'oui' : ''])],
        ['Échanges', ['Fiche', 'Date', 'Type', 'Texte', 'Privé'], D.echanges.map((n) => [nomFiche[n.fiche_id] || '', n.date_echange || (n.cree_le || '').slice(0, 10), n.type, n.texte, n.privee ? 'oui' : ''])],
        ['Rappels', ['Fiche', 'Échéance', 'Rappel', 'Fait'], D.rappels.map((r) => [nomFiche[r.fiche_id] || '', r.echeance, r.texte, r.fait ? 'oui' : ''])],
        ['Tâches', ['Tâche', 'Échéance', 'Espace', 'Faite'], D.taches.map((t) => [t.texte, t.echeance, t.espace, t.faite ? 'oui' : ''])],
        ['Qui est qui', ['Section', 'Groupe', 'Nom', 'Rôle', 'Sujet', 'À savoir', 'Contact', 'Fonction', 'Téléphone', 'E-mail'],
          D.personnes.flatMap((p) => { const cs = Array.isArray(p.contacts) && p.contacts.length ? p.contacts : [{}]; return cs.map((c) => [p.section, p.groupe, p.nom, p.role, p.sujet, p.savoir, c.p, c.f, c.tel, c.mail]); })],
        ['Posts', ['Jour', 'Espace', 'Client', 'Réseau', 'Format', 'Sujet', 'Texte', 'Note', 'Publié'], D.posts.map((p) => [p.jour, p.espace, p.client, p.reseau, p.format, p.sujet, p.texte, p.note, p.publie ? 'oui' : ''])],
        ['Demandes à Claude', ['Date', 'Espace', 'Demande', 'Statut', 'Réponse'], D.demandes.map((d) => [(d.cree_le || '').slice(0, 10), d.espace, d.texte, (STATUTS[d.statut] || [d.statut])[0], d.reponse])],
        ['Mémoire des agents', ['Date', 'Entité', 'Rubrique', 'Consigne', 'Lien', 'Active'], D.memoire_agents.map((m) => [(m.cree_le || '').slice(0, 10), (MEM_ESP.find(([k]) => k === m.espace) || [0, m.espace])[1], (RUBRIQUES[m.rubrique] || [m.rubrique])[0], m.texte, m.lien, m.actif ? 'oui' : 'non'])]];
      telecharger('mon-qg-' + jour + '.xls', classeurExcel(feuilles), 'application/vnd.ms-excel');
      etatTexte.textContent = 'Tableur téléchargé : ' + feuilles.map(([n, , l]) => n + ' (' + l.length + ')').join(', ') + '.';
    } catch (e) { console.error(e); etatTexte.textContent = 'L’export a échoué. Réessaie dans un instant.'; }
  };
  return [el('main', {}, el('div', { className: 'tableau', style: 'max-width:720px' },
    enTete('Sauvegarde et export', 'Tout ton QG dans un fichier, en un clic.'),
    bloc('Tableur', null, el('p', { className: 'desc', style: 'margin:0' }, 'Un classeur avec un onglet par sujet : clients et partenaires (avec coordonnées et montants), échanges, rappels, tâches, qui est qui, posts et demandes à Claude. Il s’ouvre dans Excel, Numbers ou Google Sheets.'),
      el('div', {}, el('button', { className: 'btn', onclick: () => exporter('xls') }, 'Télécharger le tableur'))),
    bloc('Sauvegarde complète', null, el('p', { className: 'desc', style: 'margin:0' }, 'Un fichier technique (JSON) avec toutes les données, pour garder une copie de secours ou les recharger un jour.'),
      el('div', {}, el('button', { className: 'btn btn-l', onclick: () => exporter('json') }, 'Télécharger la sauvegarde'))),
    etatTexte,
    el('p', { className: 'info' }, 'Ces fichiers contiennent des coordonnées et des montants : range-les dans un dossier privé et ne les envoie pas. Les pièces jointes restent dans l’appli (ouvre-les depuis chaque fiche).')))];
}

/* ---------- Fichiers : drive partagé, un dossier par client, sous-dossiers libres ---------- */
// Stockage privé « fichiers » (règles d'accès dans la base) : chemin = entité/dossier/id-nom.
const FICH_MAX = 52428800, STOCK_MAX = 1073741824, PHOTO_MAX_PX = 2560;
const tailleLisible = (o) => o == null ? '' : o < 1048576 ? Math.max(1, Math.round(o / 1024)) + ' Ko' : o < 1073741824 ? (o / 1048576).toFixed(o < 10485760 ? 1 : 0).replace('.', ',') + ' Mo' : (o / 1073741824).toFixed(2).replace('.', ',') + ' Go';
const genreFichier = (t, nom) => /^image\//.test(t || '') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(nom || '') ? 'image' : /^video\//.test(t || '') || /\.(mp4|mov|m4v|webm)$/i.test(nom || '') ? 'video' : 'doc';
const extFichier = (nom) => ((String(nom).split('.').pop() || '').slice(0, 5) || 'fich').toUpperCase();
const nomSur = (n) => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-80) || 'fichier';
const ENT_FICH = { agence: ['Agence Origin', '#B4486E'], festival: ['Ours en Scène', '#E2552F'], brasserie: ['Brasserie Caquot', '#C98A0E'] };
const couleurEnt = (e) => (ENT_FICH[e] || ['', '#1B1725'])[1];

async function imageDepuis(blob) { try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { return null; } }
function versJpeg(img, max, q) {
  const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r));
  const ctx = c.getContext('2d'); ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
}
async function imageVideo(file) { // vignette tirée d'une image de la vidéo
  const url = URL.createObjectURL(file), v = document.createElement('video');
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise((ok, ko) => { v.onloadeddata = ok; v.onerror = ko; setTimeout(ko, 8000); });
    v.currentTime = Math.min(1, (v.duration || 2) / 3);
    await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 3000); });
    return await versJpeg(v.videoWidth ? Object.assign(v, { width: v.videoWidth, height: v.videoHeight }) : v, 480, 0.75);
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}
// Prépare un fichier : photo réduite (sauf « qualité d'origine »), vignette pour l'affichage en grille.
async function preparerFichier(file, origine) {
  const genre = genreFichier(file.type, file.name);
  let corps = file, type = file.type || 'application/octet-stream', nom = file.name, mini = null;
  if (genre === 'image') {
    const img = await imageDepuis(file);
    if (img) {
      const photo = /jpe?g|heic|heif|webp/i.test(type + nom) && !/gif/i.test(type);
      if (photo && !origine && (Math.max(img.width, img.height) > PHOTO_MAX_PX || file.size > 1500000 || /heic|heif/i.test(type + nom))) {
        const b = await versJpeg(img, PHOTO_MAX_PX, 0.85);
        if (b && b.size < file.size) { corps = b; type = 'image/jpeg'; nom = nom.replace(/\.(heic|heif|webp|jpe?g)$/i, '') + '.jpg'; }
      }
      mini = await versJpeg(img, 480, 0.75);
    }
  } else if (genre === 'video') mini = await imageVideo(file);
  return { corps, type, nom, mini, genre };
}

async function urlsSignees(chemins, duree = 3600) {
  const l = [...new Set(chemins.filter(Boolean))], m = {};
  for (let i = 0; i < l.length; i += 100) {
    const { data } = await sb.storage.from('fichiers').createSignedUrls(l.slice(i, i + 100), duree);
    (data || []).forEach((x) => { if (x.signedUrl) m[x.path] = x.signedUrl; });
  }
  return m;
}

function demanderTexte(titre, valeur = '', aide = '', type = 'text') {
  return new Promise((ok) => {
    const champ = el('input', { type, value: valeur, maxLength: type === 'url' ? 1000 : 120, placeholder: aide });
    const fin = (v) => { voile.remove(); ok(v); };
    const form = el('form', { className: 'panneau recadre', onsubmit: (e) => { e.preventDefault(); fin(champ.value.trim()); } },
      el('h2', {}, titre), champ,
      el('div', { className: 'ligne', style: 'gap:8px;justify-content:flex-end' }, el('button', { type: 'button', className: 'btn btn-l', onclick: () => fin(null) }, 'Annuler'), el('button', { className: 'btn' }, 'Valider')));
    const voile = el('div', { className: 'voile voile-haut', onclick: (e) => { if (e.target === voile) fin(null); } }, form);
    document.body.append(voile); champ.focus(); champ.select();
  });
}

async function nouveauDossierClient() {
  const { data: fi } = await sb.from('fiches').select('id, nom, espace, archivee').eq('archivee', false).order('nom');
  const ents = proprio() ? Object.keys(ENT_FICH) : ['agence'];
  const err = el('p', { className: 'erreur', role: 'alert' });
  const ent = el('select', {}, ents.map((k) => el('option', { value: k, selected: k === (etat.filtreFich && etat.filtreFich !== 'tout' ? etat.filtreFich : 'agence') }, ENT_FICH[k][0])));
  const fiche = el('select', {}), nom = el('input', { maxLength: 120, placeholder: 'Ex. Un brin de Cosette', required: true });
  const lien = el('input', { type: 'url', maxLength: 1000, placeholder: 'https://www.icloud.com/iclouddrive/…' });
  const remplirFiches = () => fiche.replaceChildren(el('option', { value: '' }, '— Aucune —'), ...(fi || []).filter((f) => f.espace === ent.value).map((f) => el('option', { value: f.id }, f.nom)));
  remplirFiches(); ent.onchange = remplirFiches;
  fiche.onchange = () => { const f = (fi || []).find((x) => x.id === fiche.value); if (f && !nom.value.trim()) nom.value = String(f.nom).split('·')[0].trim(); };
  const form = el('form', { className: 'panneau recadre', style: 'width:min(460px,94vw)', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (lien.value && !/^https:\/\//i.test(lien.value.trim())) { err.textContent = 'Le lien doit commencer par https://'; return; }
    const { data, error } = await sb.from('dossiers').insert({ nom: nom.value.trim(), espace: ent.value, fiche_id: fiche.value || null, lien_externe: lien.value.trim() || null }).select('id').single();
    if (error) { err.textContent = 'Création refusée.'; console.error(error); return; }
    voile.remove(); etat.dossier = data.id; rendu();
  } },
    el('h2', {}, 'Nouveau dossier client'),
    ents.length > 1 ? el('label', {}, 'Activité', ent) : null,
    el('label', {}, 'Fiche client liée (facultatif)', fiche),
    el('label', {}, 'Nom du dossier', nom),
    el('label', {}, 'Lien du dossier iCloud des originaux (facultatif)', lien),
    err,
    el('div', { className: 'ligne', style: 'gap:8px;justify-content:flex-end' }, el('button', { type: 'button', className: 'btn btn-l', onclick: () => voile.remove() }, 'Annuler'), el('button', { className: 'btn' }, 'Créer')));
  const voile = el('div', { className: 'voile voile-haut', onclick: (e) => { if (e.target === voile) voile.remove(); } }, form);
  document.body.append(voile); nom.focus();
}

// Ouvre (ou crée) le dossier d'une fiche client, depuis la fiche.
async function ouvrirDossierFiche(f) {
  let { data } = await sb.from('dossiers').select('id').eq('fiche_id', f.id).is('parent_id', null).limit(1).maybeSingle();
  if (!data) ({ data } = await sb.from('dossiers').insert({ nom: String(f.nom).split('·')[0].trim() || f.nom, espace: f.espace, fiche_id: f.id }).select('id').single());
  if (!data) return alerteErreur('dossier');
  document.querySelectorAll('.voile').forEach((v) => v.remove());
  etat.page = 'fichiers'; etat.dossier = data.id; rendu(); window.scrollTo(0, 0);
}

async function envoyerFichiers(liste, dossier, zoneSuivi, origine) {
  const fichiers = [...liste]; if (!fichiers.length) return;
  let utilise = (await sb.rpc('stockage_utilise')).data || 0, ok = 0;
  const lignes = fichiers.map((f) => { const etatL = el('span', { className: 'info' }, 'En attente'); zoneSuivi.append(el('div', { className: 'envoi-ligne' }, el('span', { className: 'envoi-nom' }, f.name), etatL)); return etatL; });
  for (let i = 0; i < fichiers.length; i++) {
    const f = fichiers[i], L = lignes[i];
    try {
      L.textContent = 'Préparation…';
      const p = await preparerFichier(f, origine);
      if (p.corps.size > FICH_MAX) { L.textContent = 'Trop lourd (' + tailleLisible(p.corps.size) + ', 50 Mo max) : garde-le sur iCloud'; L.className = 'erreur'; continue; }
      if (utilise + p.corps.size + (p.mini ? p.mini.size : 0) > STOCK_MAX) { L.textContent = 'Espace plein (1 Go) : fais de la place ou garde-le sur iCloud'; L.className = 'erreur'; continue; }
      const id = crypto.randomUUID(), base = dossier.espace + '/' + dossier.id + '/' + id;
      const chemin = base + '-' + nomSur(p.nom), apercu = p.mini ? base + '-mini.jpg' : null;
      L.textContent = 'Envoi (' + tailleLisible(p.corps.size) + ')…';
      const { error: e1 } = await sb.storage.from('fichiers').upload(chemin, p.corps, { contentType: p.type, upsert: false });
      if (e1) throw e1;
      if (apercu) { const { error: e2 } = await sb.storage.from('fichiers').upload(apercu, p.mini, { contentType: 'image/jpeg', upsert: false }); if (e2) console.error(e2); }
      const { error: e3 } = await sb.from('fichiers').insert({ id, dossier_id: dossier.id, espace: dossier.espace, nom: p.nom, chemin, apercu, type: p.type, taille: p.corps.size + (p.mini ? p.mini.size : 0) });
      if (e3) { await sb.storage.from('fichiers').remove([chemin, apercu].filter(Boolean)); throw e3; }
      utilise += p.corps.size + (p.mini ? p.mini.size : 0); ok++;
      L.textContent = '✓ ' + tailleLisible(p.corps.size) + (p.corps !== f ? ' (réduite, avant ' + tailleLisible(f.size) + ')' : ''); L.className = 'ok-envoi';
    } catch (e) { console.error(e); L.textContent = 'Refusé, réessaie'; L.className = 'erreur'; }
  }
  if (ok) setTimeout(() => rendu(), 900);
}

function visionneuse(liste, index, urls, apres) {
  let i = index;
  const zone = el('div', { className: 'visio-media' }), titre = el('h2', { className: 'visio-titre' }), sous = el('p', { className: 'info', style: 'margin:0' });
  const actions = el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' });
  const fermer = () => { voile.remove(); document.removeEventListener('keydown', clavier); };
  const aller = (d) => { if (liste.length > 1) { i = (i + d + liste.length) % liste.length; dessiner(); } };
  const clavier = (e) => { if (e.key === 'Escape') fermer(); else if (e.key === 'ArrowRight') aller(1); else if (e.key === 'ArrowLeft') aller(-1); };
  async function dessiner() {
    const f = liste[i], g = genreFichier(f.type, f.nom);
    titre.textContent = f.nom; sous.textContent = tailleLisible(f.taille) + ' · ajouté le ' + dateFr(f.cree_le) + (liste.length > 1 ? ' · ' + (i + 1) + ' / ' + liste.length : '');
    zone.replaceChildren(el('p', { className: 'info' }, 'Chargement…'));
    const { data } = await sb.storage.from('fichiers').createSignedUrl(f.chemin, 3600);
    const url = data && data.signedUrl;
    if (!url) { zone.replaceChildren(el('p', { className: 'erreur' }, 'Fichier illisible.')); return; }
    zone.replaceChildren(g === 'image' ? el('img', { src: url, alt: f.nom }) : g === 'video' ? el('video', { src: url, controls: true, playsInline: true, poster: urls[f.apercu] || '' }) :
      el('div', { className: 'visio-doc' }, el('span', { className: 'fich-ext' }, extFichier(f.nom)), el('a', { className: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir ↗')));
    const { data: d2 } = await sb.storage.from('fichiers').createSignedUrl(f.chemin, 600, { download: f.nom });
    actions.replaceChildren(
      d2 && d2.signedUrl ? el('a', { className: 'btn btn-l', href: d2.signedUrl, rel: 'noopener noreferrer' }, '⬇︎ Télécharger') : null,
      el('button', { type: 'button', className: 'btn btn-l', onclick: async () => { const n = await demanderTexte('Renommer le fichier', f.nom); if (!n || n === f.nom) return; const { error } = await sb.from('fichiers').update({ nom: n }).eq('id', f.id); if (error) return alerteErreur(error); f.nom = n; dessiner(); apres(); } }, 'Renommer'),
      el('button', { type: 'button', className: 'btn btn-danger', onclick: async () => {
        if (!window.confirm('Supprimer « ' + f.nom + ' » du QG ? (L’original sur iCloud n’est pas touché.)')) return;
        const { error } = await sb.from('fichiers').delete().eq('id', f.id); if (error) return alerteErreur(error);
        await sb.storage.from('fichiers').remove([f.chemin, f.apercu].filter(Boolean));
        liste.splice(i, 1); if (!liste.length) { fermer(); apres(); return; } i = Math.min(i, liste.length - 1); dessiner(); apres(); } }, 'Supprimer'));
  }
  const panneau = el('div', { className: 'visio' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;gap:10px;align-items:flex-start' }, el('div', { style: 'min-width:0' }, titre, sous), el('button', { type: 'button', className: 'btn btn-l', onclick: fermer }, 'Fermer')),
    el('div', { className: 'visio-corps' },
      liste.length > 1 ? el('button', { type: 'button', className: 'visio-fl', 'aria-label': 'Précédent', onclick: () => aller(-1) }, '‹') : null, zone,
      liste.length > 1 ? el('button', { type: 'button', className: 'visio-fl', 'aria-label': 'Suivant', onclick: () => aller(1) }, '›') : null),
    actions);
  const voile = el('div', { className: 'voile voile-haut', onclick: (e) => { if (e.target === voile) fermer(); } }, panneau);
  document.body.append(voile); document.addEventListener('keydown', clavier); dessiner();
}

async function supprimerDossier(d, tous) {
  const ids = [d.id]; for (let k = 0; k < ids.length; k++) tous.filter((x) => x.parent_id === ids[k]).forEach((x) => ids.push(x.id));
  const { data: F } = await sb.from('fichiers').select('chemin, apercu').in('dossier_id', ids);
  const n = (F || []).length;
  if (!window.confirm('Supprimer le dossier « ' + d.nom + ' »' + (ids.length > 1 ? ', ses ' + (ids.length - 1) + ' sous-dossier(s)' : '') + (n ? ' et ses ' + n + ' fichier(s)' : '') + ' du QG ? C’est définitif. (Les originaux sur iCloud ne sont pas touchés.)')) return;
  const chemins = (F || []).flatMap((x) => [x.chemin, x.apercu]).filter(Boolean);
  for (let k = 0; k < chemins.length; k += 100) { const { error } = await sb.storage.from('fichiers').remove(chemins.slice(k, k + 100)); if (error) return alerteErreur(error); }
  const { error } = await sb.from('dossiers').delete().eq('id', d.id); if (error) return alerteErreur(error);
  etat.dossier = d.parent_id || null; rendu();
}

function tuileDossier(d, info, couverture, onclick) {
  return el('button', { type: 'button', className: 'dos-tuile', style: '--c:' + couleurEnt(d.espace), onclick },
    el('span', { className: 'dos-couv' }, couverture ? el('img', { src: couverture, alt: '', loading: 'lazy' }) : icone('folder', couleurEnt(d.espace), 34)),
    el('span', { className: 'dos-nom' }, d.nom), el('span', { className: 'info' }, info));
}

async function pageFichiers() {
  const [{ data: D0 }, { data: util }] = await Promise.all([sb.from('dossiers').select('*').order('nom'), sb.rpc('stockage_utilise')]);
  const D = D0 || [], parId = Object.fromEntries(D.map((d) => [d.id, d]));
  if (etat.dossier && !parId[etat.dossier]) etat.dossier = null;
  const courant = etat.dossier ? parId[etat.dossier] : null;
  const racine = (d) => { while (d && d.parent_id && parId[d.parent_id]) d = parId[d.parent_id]; return d; };
  const pct = Math.min(100, Math.round(100 * (util || 0) / STOCK_MAX));
  const jauge = el('div', { className: 'jauge-fich', title: 'Espace gratuit utilisé (toutes les photos et pièces du QG)' },
    el('div', { className: 'jauge-barre' }, el('i', { style: 'width:' + Math.max(1, pct) + '%;background:' + (pct > 85 ? '#B42318' : pct > 65 ? '#C98A0E' : '#1B1725') })),
    el('span', { className: 'info' }, tailleLisible(util || 0) + ' utilisés sur 1 Go gratuit'));
  const ouvrir = (id) => { etat.dossier = id; rendu(); window.scrollTo(0, 0); };

  if (!courant) { // accueil : un dossier par client
    const racines = D.filter((d) => !d.parent_id);
    const { data: F } = await sb.from('fichiers').select('dossier_id, apercu, taille, type, cree_le').order('cree_le', { ascending: false });
    const stats = {}; (F || []).forEach((f) => { const r = racine(parId[f.dossier_id]); if (!r) return; const s = stats[r.id] || (stats[r.id] = { n: 0, o: 0, couv: null }); s.n++; s.o += f.taille || 0; if (!s.couv && f.apercu) s.couv = f.apercu; });
    const urls = await urlsSignees(Object.values(stats).map((s) => s.couv));
    const ents = [...new Set(racines.map((d) => d.espace))];
    const filtre = etat.filtreFich && etat.filtreFich !== 'tout' ? etat.filtreFich : null;
    const visibles = racines.filter((d) => !filtre || d.espace === filtre);
    return [el('main', {}, el('div', { className: 'tableau large' },
      el('div', { className: 'fich-tete' }, enTete('Fichiers', 'Les photos, vidéos et documents de tes clients, un dossier par client.'), jauge),
      el('div', { className: 'ligne fich-barre' },
        proprio() && ents.length > 1 ? el('div', { className: 'ent-pastilles' }, [['tout', 'Tout', '#1B1725'], ...ents.map((k) => [k, ENT_FICH[k][0], couleurEnt(k)])].map(([k, n, c]) =>
          el('button', { className: 'ent-pastille' + ((etat.filtreFich || 'tout') === k ? ' actif' : ''), style: '--c:' + c, onclick: () => { etat.filtreFich = k; rendu(); } }, el('i'), n))) : el('span'),
        el('button', { className: 'btn', onclick: nouveauDossierClient }, '+ Dossier client')),
      visibles.length ? el('div', { className: 'dos-grille' }, visibles.map((d) => { const s = stats[d.id] || { n: 0, o: 0 }; return tuileDossier(d, s.n ? s.n + ' fichier' + (s.n > 1 ? 's' : '') + ' · ' + tailleLisible(s.o) : 'Vide', urls[s.couv], () => ouvrir(d.id)); }))
        : el('div', { className: 'vide fich-vide' }, icone('folder', '#B4486E', 40), el('p', {}, 'Aucun dossier pour l’instant.'), el('p', { className: 'info' }, 'Crée un dossier par client, puis glisse-y tes photos. Tu peux aussi l’ouvrir depuis la fiche d’un client.'))))];
  }

  // intérieur d'un dossier
  const sous = D.filter((d) => d.parent_id === courant.id);
  const { data: F0 } = await sb.from('fichiers').select('*').eq('dossier_id', courant.id).order('cree_le', { ascending: false });
  const F = F0 || [];
  const idsSous = Object.fromEntries(sous.map((d) => [d.id, d])); const descend = (id) => { const l = [id]; for (let k = 0; k < l.length; k++) D.filter((x) => x.parent_id === l[k]).forEach((x) => l.push(x.id)); return l; };
  const { data: FS } = sous.length ? await sb.from('fichiers').select('dossier_id, apercu, taille').in('dossier_id', sous.flatMap((d) => descend(d.id))) : { data: [] };
  const statsSous = {}; (FS || []).forEach((f) => { let d = parId[f.dossier_id]; while (d && !idsSous[d.id]) d = parId[d.parent_id]; if (!d) return; const s = statsSous[d.id] || (statsSous[d.id] = { n: 0, o: 0, couv: null }); s.n++; s.o += f.taille || 0; if (!s.couv && f.apercu) s.couv = f.apercu; });
  const urls = await urlsSignees([...F.map((f) => f.apercu), ...Object.values(statsSous).map((s) => s.couv)]);
  const chemin = []; for (let d = courant; d; d = d.parent_id ? parId[d.parent_id] : null) chemin.unshift(d);
  const r = chemin[0];
  const suivi = el('div', { className: 'envoi-suivi' });
  const origine = el('input', { type: 'checkbox', style: 'width:auto' });
  const entree = el('input', { type: 'file', multiple: true, style: 'display:none', onchange: (e) => { envoyerFichiers(e.target.files, courant, suivi, origine.checked); e.target.value = ''; } });
  const peutSuppr = proprio() || courant.cree_par === (etat.session && etat.session.user && etat.session.user.id);
  const menu = el('details', { className: 'fich-menu' }, el('summary', { className: 'btn btn-l' }, '⋯'),
    el('div', { className: 'fich-menu-liste' },
      el('button', { type: 'button', onclick: async () => { const n = await demanderTexte('Renommer le dossier', courant.nom); if (!n || n === courant.nom) return; const { error } = await sb.from('dossiers').update({ nom: n }).eq('id', courant.id); if (error) return alerteErreur(error); rendu(); } }, 'Renommer'),
      el('button', { type: 'button', onclick: async () => { const n = await demanderTexte('Lien du dossier iCloud (originaux)', courant.lien_externe || '', 'https://www.icloud.com/iclouddrive/…', 'url'); if (n == null) return; if (n && !/^https:\/\//i.test(n)) return window.alert('Le lien doit commencer par https://'); const { error } = await sb.from('dossiers').update({ lien_externe: n || null }).eq('id', courant.id); if (error) return alerteErreur(error); rendu(); } }, courant.lien_externe ? 'Changer le lien iCloud' : 'Ajouter le lien iCloud'),
      peutSuppr ? el('button', { type: 'button', className: 'danger', onclick: () => supprimerDossier(courant, D) }, 'Supprimer le dossier') : null));
  const zone = el('div', { className: 'tableau large fich-zone' },
    el('nav', { className: 'fil-ariane', 'aria-label': 'Emplacement' },
      el('button', { type: 'button', onclick: () => ouvrir(null) }, 'Fichiers'),
      chemin.map((d, k) => [el('span', { className: 'info' }, '›'), k === chemin.length - 1 ? el('b', {}, d.nom) : el('button', { type: 'button', onclick: () => ouvrir(d.id) }, d.nom)]).flat()),
    el('div', { className: 'fich-tete' },
      el('div', {}, el('h1', { className: 'bonjour', style: 'display:flex;align-items:center;gap:10px' }, icone('folder', couleurEnt(courant.espace), 26), courant.nom),
        el('p', { className: 'info', style: 'margin:4px 0 0' }, (ENT_FICH[courant.espace] || [''])[0] + ' · ' + F.length + ' fichier' + (F.length > 1 ? 's' : '') + (sous.length ? ' · ' + sous.length + ' sous-dossier' + (sous.length > 1 ? 's' : '') : ''))),
      jauge),
    el('div', { className: 'ligne fich-barre' },
      el('div', { className: 'ligne', style: 'gap:8px;flex-wrap:wrap' },
        el('button', { className: 'btn', onclick: () => entree.click() }, '⬆︎ Ajouter des fichiers'), entree,
        el('button', { className: 'btn btn-l', onclick: async () => { const n = await demanderTexte('Nouveau sous-dossier', '', 'Ex. Shooting décembre, Logos, Vidéos…'); if (!n) return; const { error } = await sb.from('dossiers').insert({ nom: n, parent_id: courant.id, espace: courant.espace }); if (error) return alerteErreur(error); rendu(); } }, '+ Sous-dossier'),
        (courant.lien_externe || r.lien_externe) ? el('a', { className: 'btn btn-l btn-icloud', href: courant.lien_externe || r.lien_externe, target: '_blank', rel: 'noopener noreferrer' }, '☁︎ Originaux sur iCloud ↗') : null,
        menu),
      el('label', { className: 'origine', title: 'Par défaut, les photos sont réduites (2560 px, qualité 85 %) pour tenir dans le 1 Go gratuit.' }, origine, 'Garder la qualité d’origine')),
    suivi,
    sous.length ? el('div', { className: 'dos-grille petite' }, sous.map((d) => { const s = statsSous[d.id] || { n: 0, o: 0 }; return tuileDossier(d, s.n ? s.n + ' fichier' + (s.n > 1 ? 's' : '') : 'Vide', urls[s.couv], () => ouvrir(d.id)); })) : null,
    F.length ? el('div', { className: 'fich-grille' }, F.map((f, k) => { const g = genreFichier(f.type, f.nom);
      return el('button', { type: 'button', className: 'fich-tuile', title: f.nom, onclick: () => visionneuse(F.slice(), k, urls, () => rendu()) },
        el('span', { className: 'fich-vig' }, urls[f.apercu] ? el('img', { src: urls[f.apercu], alt: '', loading: 'lazy' }) : el('span', { className: 'fich-ext' }, extFichier(f.nom)), g === 'video' ? el('span', { className: 'fich-play' }, '▶') : null),
        el('span', { className: 'fich-nom' }, f.nom), el('span', { className: 'info' }, tailleLisible(f.taille))); }))
      : el('div', { className: 'vide fich-depot' }, el('p', {}, 'Glisse tes photos, vidéos ou documents ici'), el('p', { className: 'info' }, 'ou clique sur « Ajouter des fichiers ». 50 Mo maximum par fichier : les grosses vidéos restent sur iCloud.')));
  // glisser-déposer depuis le Finder
  zone.addEventListener('dragover', (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); zone.classList.add('survol'); } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('survol'); });
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('survol'); if (e.dataTransfer.files.length) envoyerFichiers(e.dataTransfer.files, courant, suivi, origine.checked); });
  return [el('main', {}, zone)];
}

/* ---------- squelette commun : même menu que le QG ---------- */
const ICO = { croix: 'M6 6l12 12 M18 6L6 18', plus: 'M12 5v14 M5 12h14', play: 'M8 5.5v13l10.5-6.5z', dots: 'M5 12h.01 M12 12h.01 M19 12h.01', tel: 'M6.5 3.5h3l1.6 4.2-2 1.6a12 12 0 0 0 5.6 5.6l1.6-2 4.2 1.6v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.500 5.700a2 2 0 0 1 2-2.200z', mail: 'M3.500 6h17v12.500h-17z M4 6.700l8 6.300 8-6.300', chart: 'M4 20V11 M10 20V5 M16 20v-8 M21 20H3', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2', download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14', office: 'M3 20h18 M5 20V9l7-5 7 5v11 M10 20v-5h4v5', sliders: 'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M18 18h2 M14 4v4 M8 10v4 M16 16v4', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', check: 'M20 6 9 17l-5-5', note: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 13h7 M9 17h5', flame: 'M12 3c-3 4-5 7-5 10a5 5 0 0 0 10 0c0-3-2-6-5-10z', grid: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z', team: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M17 11a3 3 0 1 0 0-6 M3 20c0-3 3-5 6-5s6 2 6 5 M15 15c3 0 6 2 6 5', bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4 M12 17h.01',
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', cal: 'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5', globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4', micro: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M5 11a7 7 0 0 0 14 0 M12 18v3', beer: 'M6 7h10v13H6z M16 10h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-2 M6 7a3 3 0 0 1 5-2 3 3 0 0 1 5 2',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5', users: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 4-6 8-6s8 2 8 6',
  menu: 'M4 7h16 M4 12h16 M4 17h16', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', sortir: 'M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10' };
const ACC = { accueil: '#1B1725', festival: '#CF3F66', brasserie: '#C48605', agence: '#6A1838', veilleuse: '#6A55E0' };
const NAV = [['', [['accueil', 'Aujourd’hui', 'home', true], ['planning', 'Planning', 'cal', true], ['retro', 'Rétro\u00adplanning', 'chart', true], ['memoire', 'Mémoire', 'book', true], ['crm', 'Contacts', 'users', false], ['posts', 'Publications', 'camera', false]]],
  ['Mes activités', [['festival', 'Festival', 'micro', true], ['brasserie', 'Brasserie', 'beer', true], ['agence', 'Agence', 'office', true]]],
  ['', [['plus', 'Plus', 'dots', true]]]];
const DANS_PLUS = ['valider', 'questions', 'analytique', 'cr', 'nouveautes', 'claude', 'reseaux', 'veilleuse', 'equipes', 'openspace', 'agents', 'importer', 'alertes', 'reglages', 'sauvegarde', 'recherche', 'fichiers', 'journal', 'plus'];
function icone(nom, couleur, taille = 17) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
  [['width', taille], ['height', taille], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']].forEach(([k, v]) => s.setAttribute(k, String(v)));
  const pth = document.createElementNS(ns, 'path'); pth.setAttribute('d', ICO[nom]); s.appendChild(pth);
  if (couleur) s.style.color = couleur;
  return s;
}
const lienActif = (id) => id === 'plus' ? DANS_PLUS.includes(etat.page) : ['festival', 'brasserie', 'agence'].includes(id) ? etat.page === 'espaces' && (etat.espacePage || 'festival') === id : etat.page === id;
function aller(id) {
  if (['festival', 'brasserie', 'agence'].includes(id)) { etat.page = 'espaces'; etat.espacePage = id; } else etat.page = id;
  if (id === 'fichiers') etat.dossier = null;
  etat.menuOuvert = false; rendu(); window.scrollTo(0, 0);
}
const CLES_HIST = ['page', 'espacePage', 'espace', 'filtreEnt', 'filtreEntFil', 'ongletContacts', 'vue', 'dossier', 'filtreFich'];
function noterHistorique() {
  if (etat.depuisHistorique) { etat.depuisHistorique = false; return; }
  const snap = {}; CLES_HIST.forEach((k) => { snap[k] = etat[k] == null ? null : etat[k]; });
  const cle = JSON.stringify(snap), cour = history.state && history.state.qg;
  if (!cour) history.replaceState({ qg: cle }, ''); else if (cour !== cle) history.pushState({ qg: cle }, '');
}
window.addEventListener('popstate', async (e) => {
  const v = document.querySelector('.voile'); if (v && v.fermer) { v.fermer(true); return; }
  if (!e.state || !e.state.qg) return;
  const snap = JSON.parse(e.state.qg); if (CLES_HIST.every((k) => (etat[k] == null ? null : etat[k]) === snap[k])) return;
  CLES_HIST.forEach((k) => { etat[k] = snap[k]; });
  etat.depuisHistorique = true; if (etat.page === 'crm' && typeof chargerFiches === 'function') await chargerFiches(); rendu(); window.scrollTo(0, 0);
});
// Recherche intelligente en haut de chaque page : contacts (personnes, entreprises) et tâches, deux rendus bien distincts.
const ouvrirTacheGlobale = (t) => ouvrirTache(t);
// Présence en direct (Supabase Realtime, sans table) : qui a le QG ouvert et sur quoi il travaille.
const MON_ONGLET = Math.random().toString(36).slice(2);
let canalPresence = null;
function quoiJeFais() {
  if (etat.page === 'carnet' && etat.carnetDef) return 'travaille sur « ' + String(etat.carnetDef.titre || '').replace(/^\d+ (?:h(?: \d+)?|min) · /, '').slice(0, 70) + ' »';
  const n = NAV.flatMap(([, l]) => l).find(([id]) => id === (etat.page === 'espaces' ? etat.espacePage : etat.page));
  return 'regarde ' + (n ? '« ' + n[1] + ' »' : 'le QG');
}
function bandeauPresence() {
  const zone = document.getElementById('presence'); if (!zone || !canalPresence) return;
  const autres = Object.entries(canalPresence.presenceState()).filter(([k]) => k !== MON_ONGLET).map(([, m]) => m[m.length - 1]).filter(Boolean);
  zone.style.display = autres.length ? '' : 'none';
  zone.replaceChildren(...autres.map((a) => el('span', { className: 'presence-qui' }, el('i', { className: 'presence-point' }),
    el('b', {}, a.prenom === (etat.prenom || 'Camille') ? 'Toi (autre appareil)' : a.prenom), ' ', el('span', { className: 'info' }, '(' + (a.quoi || 'connectée') + ')'))));
}
async function suivrePresence() {
  try {
    if (!canalPresence) {
      canalPresence = sb.channel('qg-presence', { config: { presence: { key: MON_ONGLET } } });
      canalPresence.on('presence', { event: 'sync' }, bandeauPresence)
        .subscribe((st) => { if (st === 'SUBSCRIBED') canalPresence.track({ prenom: etat.prenom || 'Camille', quoi: quoiJeFais() }); });
    } else canalPresence.track({ prenom: etat.prenom || 'Camille', quoi: quoiJeFais() });
  } catch (e) { /* la présence est un plus : jamais bloquant */ }
}
async function rendu() {
  noterHistorique();
  if (vueEquipe()) { if (!['accueil', 'carnet', 'planning', 'retro', 'memoire', 'plus', 'crm', 'posts', 'fichiers', 'recherche', 'analytique'].includes(etat.page)) etat.page = 'accueil'; }
  else if (!proprio() && !['crm', 'posts', 'recherche', 'fichiers'].includes(etat.page)) etat.page = 'crm';
  const actifId = etat.page === 'espaces' ? (etat.espacePage || 'festival') : etat.page;
  
  const groupes = NAV.map(([titre, liens]) => [titre, liens.filter(([id, , , p]) => vueEquipe() ? ['accueil', 'planning', 'retro', 'memoire', 'crm', 'posts', 'plus'].includes(id) : proprio() || !p)]).filter(([, l]) => l.length);
  const lien = (id, nom, ic) => el('button', { className: 'nv' + (lienActif(id) ? ' on' : ''), 'data-n': id, 'aria-current': lienActif(id) ? 'page' : 'false', onclick: () => aller(id) }, icone(ic, null, 22), el('span', {}, nom));
  const haut = el('nav', { className: 'rail', 'aria-label': 'Menu' },
    el('button', { className: 'nv-note', onclick: () => noter(), title: 'Noter (touche N)' }, icone('plus', null, 22), el('span', {}, 'Noter')),
    el('button', { className: 'nv nv-ch', onclick: ouvrirRecherche, title: 'Chercher (⌘K)' }, icone('search', null, 22), el('span', {}, 'Chercher')),
    groupes.map(([titre, liens], i) => [i ? el('hr') : null, ...liens.map(([id, nom, ic]) => lien(id, nom, ic))]).flat().filter(Boolean));
  let corps;
  try {
    const P = { planning: pagePlanning, retro: pageRetro, memoire: pageCerveau, plus: pagePlus, importer: pageImporter, nouveautes: pageNouveautes, fichiers: pageFichiers, journal: pageJournal, questions: pageQuestions, carnet: pageCarnet, rdv: pageRdv, sauvegarde: pageSauvegarde, openspace: pageOpenSpace, reglages: pageReglages, claude: pageClaude, valider: pageValider, cr: pageCR, veilleuse: pageVeilleuse, agents: pageAgents, equipes: pageEquipes, alertes: pageAlertes, analytique: pageAnalytique };
    corps = P[etat.page] ? await P[etat.page]() : etat.page === 'crm' ? await pageCrm() : etat.page === 'espaces' ? await pageEspaces() : etat.page === 'recherche' ? await pageRecherche() : etat.page === 'annuaire' ? (etat.page = 'crm', await pageCrm()) : etat.page === 'posts' ? await pagePosts() : etat.page === 'reseaux' ? await pageReseaux() : await pageAccueil();
  } catch (e) { console.error(e); corps = [el('p', { className: 'vide' }, 'Cette page n’a pas pu se charger. Recharge la page.')]; }
  const focus = document.activeElement && document.activeElement.type === 'search' ? document.activeElement.selectionStart : null;
  app.className = 'cq';
  const bandeauApercu = etat.apercu ? el('div', { className: 'presence', style: 'background:#FFF4E3;border-color:#F5D9A8' }, el('b', {}, '👁 Aperçu : voici ce que voit Méline'), el('span', { className: 'info' }, '(Festival et Brasserie seulement : notes et contexte des tâches partagés ; pas tes mails, ton Drive, ton agenda ni l’Agence)'),
    el('button', { className: 'btn btn-l mini', style: 'margin-left:auto', onclick: () => { etat.apercu = false; etat.page = 'accueil'; history.replaceState(null, '', location.pathname); rendu(); } }, 'Quitter l’aperçu')) : null;
  app.replaceChildren(haut, el('div', { className: 'zone' }, bandeauApercu, el('div', { id: 'presence', className: 'presence', style: 'display:none' }), ...corps.filter(Boolean)));
  bandeauPresence(); suivrePresence();
  if (focus != null) { const r = app.querySelector('input[type=search]'); if (r) { r.focus(); r.setSelectionRange(focus, focus); } }
}

/* ---------- fiche : lecture, modification, notes ---------- */
/* ---------- espace client : rendez-vous + tableau du service (à gauche de la fiche) ---------- */
const SERVICES = {
  cm: { nom: 'Community management', ic: '📱', mots: /community|r[ée]seaux|instagram|facebook|posts?\b|cm\b/i },
  site: { nom: 'Site internet', ic: '🌐', mots: /site|web|refonte|wordpress|r[ée]f[ée]rencement|seo/i },
  pub: { nom: 'Publicité', ic: '🎯', mots: /pub|ads|campagne|sea|google ads|meta ads/i },
  audit: { nom: 'Audit', ic: '🔎', mots: /audit/i },
  identite: { nom: 'Identité visuelle', ic: '🎨', mots: /logo|identit[ée]|charte|marque/i },
  photo: { nom: 'Shooting photo', ic: '📷', mots: /shooting|photo/i } };
const COLS_KANBAN = [['a_faire', 'À faire'], ['en_cours', 'En cours'], ['a_programmer', 'À programmer'], ['fini', 'Fini']];
const COLS_SIMPLE = [['a_faire', 'À faire'], ['en_cours', 'En cours'], ['fini', 'Fini']];
const AUDIT_MODELE = [['Site internet', ['Vitesse de chargement', 'Affichage sur mobile', 'Titres et descriptions des pages', 'Mentions légales et RGPD', 'Formulaire de contact testé']],
  ['Référencement', ['Fiche Google Business à jour', 'Avis Google (nombre, note, réponses)', 'Mots-clés visés', 'Pages indexées (Search Console)']],
  ['Réseaux sociaux', ['Comptes et accès récupérés', 'Bio et liens', 'Rythme de publication', 'Statistiques des 3 derniers mois', 'Concurrents observés']],
  ['Synthèse', ['Points forts', 'Points à corriger', 'Recommandations chiffrées', 'Présentation au client']]];
const QUI = [['moi', 'Moi'], ['associee', 'Associée'], ['client', 'Client']];
function servicesDevines(f) { const t = [f.nom, f.description, f.prochaine_action].join(' '); return Object.keys(SERVICES).filter((k) => SERVICES[k].mots.test(t)).slice(0, 3); }

async function espaceClient(zone, f) {
  const [{ data: esp }, { data: taches }] = await Promise.all([
    sb.from('client_espace').select('*').eq('fiche_id', f.id).maybeSingle(),
    sb.from('client_taches').select('*').eq('fiche_id', f.id).order('ordre')]);
  let services = (esp && esp.services && esp.services.length) ? esp.services : servicesDevines(f);
  if (!services.length) services = ['cm'];
  const T = taches || [];
  const onglet = zone.dataset.onglet || 'rdv';
  const avancement = (sv) => { const l = T.filter((t) => t.service === sv); return l.length ? Math.round(100 * l.filter((t) => t.colonne === 'fini').length / l.length) : null; };
  const recharger = (o) => { if (o) zone.dataset.onglet = o; espaceClient(zone, f); };
  const sauverServices = async (liste) => { await sb.from('client_espace').upsert({ fiche_id: f.id, services: liste, maj_le: new Date().toISOString() }); recharger(); };
  const choix = el('div', { className: 'svc-choix' }, Object.entries(SERVICES).map(([k, sv]) => el('button', { type: 'button', className: 'svc-puce' + (services.includes(k) ? ' on' : ''), onclick: () => sauverServices(services.includes(k) ? services.filter((x) => x !== k) : [...services, k]) }, sv.ic + ' ' + sv.nom)));
  const onglets = el('nav', { className: 'esp-onglets' },
    el('button', { type: 'button', className: 'esp-onglet' + (onglet === 'rdv' ? ' on' : ''), onclick: () => recharger('rdv') }, '📝 Rendez-vous'),
    services.map((k) => { const a = avancement(k); return el('button', { type: 'button', className: 'esp-onglet' + (onglet === k ? ' on' : ''), onclick: () => recharger(k) }, SERVICES[k].ic + ' ' + SERVICES[k].nom, a != null ? el('span', { className: 'esp-pct' }, a + ' %') : null); }),
    el('button', { type: 'button', className: 'esp-onglet esp-outil', title: 'Photos, vidéos et documents de ce client', onclick: () => ouvrirDossierFiche(f) }, '📁 Fichiers'),
    el('button', { type: 'button', className: 'esp-onglet esp-outil', title: 'Notes, photos et vidéos libres sur ce client', onclick: () => pageCarnetDe({ cle: 'fiche:' + f.id, espace: f.espace }, f.nom, '📓 Carnet', [], []) }, '📓 Carnet'));
  let contenu;
  if (onglet === 'rdv' || !services.includes(onglet)) contenu = await vueRdv(f, T, recharger);
  else if (onglet === 'site') contenu = vuePlanning(f, T.filter((t) => t.service === 'site'), recharger);
  else if (onglet === 'pub') contenu = vuePub(f, T.filter((t) => t.service === 'pub'), recharger);
  else if (onglet === 'audit') contenu = await vueAudit(f, T.filter((t) => t.service === 'audit'), recharger);
  else contenu = vueKanban(f, onglet, T.filter((t) => t.service === onglet), onglet === 'cm' ? COLS_KANBAN : COLS_SIMPLE, recharger);
  zone.replaceChildren(
    el('div', { className: 'esp-tete' }, el('div', {}, el('span', { className: 'esp-sur' }, 'Espace client'), el('h2', {}, f.nom)),
      el('details', { className: 'svc-details' }, el('summary', {}, 'Services ▾'), choix)),
    onglets, contenu);
}
const nouvelleTache = (f, service, val) => sb.from('client_taches').insert({ fiche_id: f.id, service, colonne: 'a_faire', ordre: Date.now() / 1000, ...val });
const majTache = (id, val) => sb.from('client_taches').update({ ...val, maj_le: new Date().toISOString() }).eq('id', id);
const pastQui = (q) => q ? el('span', { className: 'qui qui-' + q }, (QUI.find(([k]) => k === q) || [0, q])[1]) : null;

// Rendez-vous : on écrit, on touche « Envoyer », la note arrive dans le fil en dessous (le brouillon est gardé sur l'appareil)
async function vueRdv(f, T, recharger) {
  const { data: notes } = await sb.from('notes').select('id, texte, date_echange, cree_le, type').eq('fiche_id', f.id).eq('type', 'rdv').order('date_echange', { ascending: false }).order('cree_le', { ascending: false }).limit(40);
  const auj = aujourdhui(); const cle = 'qg_brouillon_rdv_' + f.id;
  const lire = () => { try { return localStorage.getItem(cle) || ''; } catch (e) { return ''; } };
  const garder = (t) => { try { if (t) localStorage.setItem(cle, t); else localStorage.removeItem(cle); } catch (e) { /* stockage indisponible */ } };
  const etatSauv = el('span', { className: 'info' }, lire() ? 'Brouillon gardé' : '');
  const zoneTexte = el('textarea', { riche: true, className: 'rdv-notes', placeholder: 'Sujets évoqués, idées, décisions, ce que le client veut…\n\nAstuce : une ligne qui commence par « [] » devient une tâche.', value: lire() });
  let minut = null;
  zoneTexte.addEventListener('input', () => { clearTimeout(minut); minut = setTimeout(() => { garder(zoneTexte.value.trim() ? zoneTexte.value : ''); etatSauv.textContent = zoneTexte.value.trim() ? 'Brouillon gardé' : ''; }, 600); });
  const btnEnvoyer = el('button', { type: 'button', className: 'btn', onclick: () => envoyer() }, '➤ Envoyer');
  const envoyer = async () => {
    const t = zoneTexte.value.trim(); if (!t) { zoneTexte.focus(); return; }
    btnEnvoyer.disabled = true; etatSauv.textContent = 'Envoi…';
    const { error } = await sb.from('notes').insert({ fiche_id: f.id, texte: t, type: 'rdv', date_echange: auj, privee: false });
    btnEnvoyer.disabled = false;
    if (error) { etatSauv.textContent = 'Envoi impossible, ton texte est gardé.'; console.error(error); return; }
    garder(''); recharger('rdv');
  };
  zoneTexte.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); envoyer(); } });
  const versTaches = async () => {
    const lignes = zoneTexte.value.split('\n').filter((l) => /^\s*\[\s*\]/.test(l)).map((l) => l.replace(/^\s*\[\s*\]\s*/, '').trim()).filter(Boolean);
    if (!lignes.length) { window.alert('Aucune ligne qui commence par [] dans tes notes.'); return; }
    const svc = (await sb.from('client_espace').select('services').eq('fiche_id', f.id).maybeSingle()).data; const s0 = (svc && svc.services && svc.services[0]) || servicesDevines(f)[0] || 'cm';
    for (const l of lignes) await nouvelleTache(f, s0, { titre: l, qui: 'moi' });
    zoneTexte.value = zoneTexte.value.replace(/^(\s*)\[\s*\]/gm, '$1[✓]'); garder(zoneTexte.value);
    window.alert(lignes.length + ' tâche(s) ajoutée(s) dans « ' + SERVICES[s0].nom + ' ».');
  };
  const heure = (n) => n.cree_le ? new Date(n.cree_le).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  const fil = (notes || []);
  return el('div', { className: 'esp-corps' },
    el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:baseline' }, el('h3', { style: 'margin:0' }, 'Nouvelle note · ' + dateFr(auj)), etatSauv),
    zoneTexte,
    el('div', { className: 'ligne', style: 'gap:8px;justify-content:space-between' },
      el('button', { type: 'button', className: 'btn btn-l', onclick: versTaches }, '☑ Lignes [] → tâches'),
      el('span', { className: 'ligne', style: 'gap:8px;align-items:center' }, el('span', { className: 'info' }, '⌘ + Entrée'), btnEnvoyer)),
    fil.length ? el('div', { className: 'pile rdv-fil' }, el('h3', { style: 'margin:8px 0 0' }, 'Fil des rendez-vous · ' + fil.length),
      fil.map((n, i) => el('details', { className: 'rdv-ancien', open: i < 3 || n.date_echange === auj },
        el('summary', {}, el('b', {}, n.date_echange === auj ? 'Aujourd’hui' : dateFr(n.date_echange)), heure(n) ? ' · ' + heure(n) : '', ' · ', titreCourt(n.texte, 70)),
        el('div', { className: 'journal-texte' }, avecLiens(n.texte))))) : null);
}

// Kanban (community management, identité, shooting…) : glisser une carte d'une colonne à l'autre
function vueKanban(f, service, T, cols, recharger) {
  const ajout = (col) => { const champ = el('input', { placeholder: '+ Ajouter une tâche', className: 'kb-ajout' });
    champ.addEventListener('keydown', async (e) => { if (e.key === 'Enter' && champ.value.trim()) { e.preventDefault(); await nouvelleTache(f, service, { titre: champ.value.trim(), colonne: col, qui: 'moi' }); recharger(service); } }); return champ; };
  const carteK = (t) => { const D = t.donnees || {}, ck = D.checklist || [];
    const couv = D.couverture ? el('div', { className: 'kb-couv' }) : null;
    if (couv) sb.storage.from('pieces').createSignedUrl(D.couverture, 3600).then(({ data }) => { if (data) couv.append(el('img', { src: data.signedUrl, alt: '', loading: 'lazy' })); });
    const c = el('div', { className: 'kb-carte', draggable: 'true' }, couv,
      el('b', {}, t.titre), el('div', { className: 'ligne', style: 'gap:6px;margin-top:6px;align-items:center;flex-wrap:wrap' }, pastQui(t.qui),
        ck.length ? el('span', { className: 'kb-mini' + (ck.every((x) => x.ok) ? ' ok' : '') }, '☑ ' + ck.filter((x) => x.ok).length + '/' + ck.length) : null,
        D.nbFichiers ? el('span', { className: 'kb-mini' }, '📎 ' + D.nbFichiers) : null, (D.liens || []).length ? el('span', { className: 'kb-mini' }, '🔗 ' + D.liens.length) : null,
        t.echeance ? el('span', { className: 'pastille ' + (t.echeance < aujourdhui() && t.colonne !== 'fini' ? 'retard' : 'froid') }, dateCourte(t.echeance)) : null));
    c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', t.id); c.classList.add('glisse'); });
    c.addEventListener('dragend', () => c.classList.remove('glisse'));
    c.addEventListener('click', () => editerTache(t, service, recharger, cols)); return c; };
  return el('div', { className: 'kb' }, cols.map(([col, nom]) => { const l = T.filter((t) => t.colonne === col);
    const colEl = el('div', { className: 'kb-col kb-' + col }, el('div', { className: 'kb-tete' }, el('b', {}, nom), el('span', { className: 'kb-n' }, String(l.length))), l.map(carteK), ajout(col));
    colEl.addEventListener('dragover', (e) => { e.preventDefault(); colEl.classList.add('survol'); });
    colEl.addEventListener('dragleave', () => colEl.classList.remove('survol'));
    colEl.addEventListener('drop', async (e) => { e.preventDefault(); colEl.classList.remove('survol'); const id = e.dataTransfer.getData('text/plain'); if (id) { await majTache(id, { colonne: col }); recharger(service); } });
    return colEl; }));
}
// Page d'une tâche, façon Notion : description, liste de contrôle, liens, photos, vidéos et fichiers
const estImage = (n) => /\.(jpe?g|png|gif|webp|heic|avif)$/i.test(n || ''), estVid = (n) => /\.(mp4|mov|m4v|webm)$/i.test(n || '');
async function fichiersTache(id) {
  const { data } = await sb.storage.from('pieces').list('taches/' + id, { limit: 50, sortBy: { column: 'name', order: 'asc' } });
  const f = (data || []).filter((x) => x.name && x.id); if (!f.length) return [];
  const { data: u } = await sb.storage.from('pieces').createSignedUrls(f.map((x) => 'taches/' + id + '/' + x.name), 3600);
  return f.map((x, i) => ({ nom: x.name.replace(/^\d+-/, ''), chemin: 'taches/' + id + '/' + x.name, url: u && u[i] && u[i].signedUrl }));
}
function editerTache(t, service, recharger, cols) {
  const D = Object.assign({ checklist: [], liens: [] }, t.donnees || {});
  const titre = el('input', { value: t.titre, className: 'page-titre' }), details = el('textarea', { riche: true, value: t.details || '', placeholder: 'Écris ici : idées, texte du post, consignes… (comme une page Notion)', className: 'page-texte' });
  const ech = el('input', { type: 'date', value: t.echeance || '' }), deb = el('input', { type: 'date', value: t.debut || '' });
  const qui = el('select', {}, QUI.map(([k, n]) => el('option', { value: k, selected: t.qui === k }, n)));
  const col = el('select', {}, (cols || COLS_KANBAN).map(([k, n]) => el('option', { value: k, selected: t.colonne === k }, n)));
  // liste de contrôle
  const zoneCheck = el('div', { className: 'pile', style: 'gap:2px' });
  const dessinerCheck = () => zoneCheck.replaceChildren(...D.checklist.map((c, i) => el('label', { className: 'tache' + (c.ok ? ' faite' : '') },
    el('input', { type: 'checkbox', checked: !!c.ok, style: 'width:auto', onchange: (e) => { c.ok = e.target.checked; dessinerCheck(); } }), el('span', { style: 'flex:1' }, c.t),
    el('button', { type: 'button', className: 'mini-x', onclick: () => { D.checklist.splice(i, 1); dessinerCheck(); } }, '✕'))),
    (() => { const i = el('input', { placeholder: '+ Ajouter un point' }); i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && i.value.trim()) { e.preventDefault(); D.checklist.push({ t: i.value.trim(), ok: false }); dessinerCheck(); zoneCheck.querySelector('input:last-child') && zoneCheck.lastChild.focus(); } }); return i; })());
  dessinerCheck();
  // liens
  const zoneLiens = el('div', { className: 'pile', style: 'gap:4px' });
  const dessinerLiens = () => zoneLiens.replaceChildren(...D.liens.map((l, i) => el('div', { className: 'ligne', style: 'gap:8px;align-items:center' },
    el('a', { href: l.url, target: '_blank', rel: 'noopener', className: 'lien-doc', style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, '🔗 ' + (l.t || l.url.replace(/^https?:\/\//, ''))),
    el('button', { type: 'button', className: 'mini-x', onclick: () => { D.liens.splice(i, 1); dessinerLiens(); } }, '✕'))),
    (() => { const i = el('input', { placeholder: '+ Coller un lien (Canva, Drive, Instagram…) puis Entrée' }); i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && i.value.trim()) { e.preventDefault(); let u = i.value.trim(); if (!/^https?:\/\//.test(u)) u = 'https://' + u; D.liens.push({ url: u }); dessinerLiens(); } }); return i; })());
  dessinerLiens();
  // fichiers (photos, vidéos, documents)
  const zoneFichiers = el('div', { className: 'page-fichiers' }, el('span', { className: 'info' }, 'Chargement…'));
  const dessinerFichiers = async () => { const l = await fichiersTache(t.id); D.nbFichiers = l.length; const img = l.find((x) => estImage(x.nom)); D.couverture = img ? img.chemin : null;
    zoneFichiers.replaceChildren(...l.map((x) => el('div', { className: 'page-fichier' },
      estImage(x.nom) ? el('a', { href: x.url, target: '_blank', rel: 'noopener' }, el('img', { src: x.url, alt: x.nom, loading: 'lazy' }))
        : estVid(x.nom) ? el('video', { src: x.url, controls: true, preload: 'metadata' })
        : el('a', { href: x.url, target: '_blank', rel: 'noopener', className: 'page-doc' }, '📄 ' + x.nom),
      el('button', { type: 'button', className: 'mini-x page-fichier-x', title: 'Retirer', onclick: async () => { if (!window.confirm('Retirer « ' + x.nom + ' » ?')) return; await sb.storage.from('pieces').remove([x.chemin]); dessinerFichiers(); } }, '✕'))),
      el('label', { className: 'page-ajout-fichier' }, '＋ Photo, vidéo ou fichier', el('input', { type: 'file', multiple: true, accept: 'image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip', style: 'display:none', onchange: async (e) => {
        const fs = [...e.target.files]; zoneFichiers.querySelector('.page-ajout-fichier').firstChild.textContent = 'Envoi de ' + fs.length + ' fichier(s)…';
        for (const fi of fs) { const nom = Date.now() + '-' + fi.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]/g, '_'); await sb.storage.from('pieces').upload('taches/' + t.id + '/' + nom, fi, { contentType: fi.type || undefined, upsert: false }); }
        dessinerFichiers(); } })));
  };
  dessinerFichiers();
  const fermer = () => boite.remove();
  const enregistrer = async (e) => { if (e) e.preventDefault(); await majTache(t.id, { titre: titre.value.trim() || t.titre, details: details.value.trim() || null, echeance: ech.value || null, debut: deb.value || null, qui: qui.value, colonne: col.value, donnees: D }); fermer(); recharger(service); };
  const boite = el('div', { className: 'voile voile-haut', style: 'z-index:70', onclick: (e) => { if (e.target === boite) enregistrer(); } },
    el('form', { className: 'panneau page-tache', onsubmit: enregistrer },
      el('div', { className: 'ligne', style: 'justify-content:space-between;align-items:center' }, el('span', { className: 'esp-sur' }, SERVICES[service] ? SERVICES[service].ic + ' ' + SERVICES[service].nom : 'Tâche'),
        el('button', { type: 'button', className: 'btn btn-l', onclick: () => enregistrer() }, 'Fermer')),
      titre,
      el('div', { className: 'page-props' }, el('label', {}, 'Statut', col), el('label', {}, 'Qui', qui), el('label', {}, 'Début', deb), el('label', {}, 'Échéance', ech)),
      details,
      el('h3', {}, '☑ Liste de contrôle'), zoneCheck,
      el('h3', {}, '🔗 Liens'), zoneLiens,
      el('h3', {}, '🖼 Photos, vidéos et fichiers'), zoneFichiers,
      el('div', { className: 'actions pied' }, el('button', { className: 'btn', type: 'submit' }, 'Enregistrer'),
        el('button', { type: 'button', className: 'btn btn-danger', onclick: async () => { if (!window.confirm('Supprimer cette tâche ?')) return; const l = await fichiersTache(t.id); if (l.length) await sb.storage.from('pieces').remove(l.map((x) => x.chemin)); await sb.from('client_taches').delete().eq('id', t.id); fermer(); recharger(service); } }, 'Supprimer'))));
  document.body.append(boite); titre.focus();
}

// Site internet : rétroplanning (barres sur un calendrier de semaines) + liste
function vuePlanning(f, T, recharger) {
  const titre = el('input', { placeholder: 'Étape (ex. Maquette page d’accueil)' }), deb = el('input', { type: 'date', value: aujourdhui() }), fin = el('input', { type: 'date', value: ajouterJours(7) });
  const qui = el('select', {}, QUI.map(([k, n]) => el('option', { value: k }, n)));
  const ajouter = async (e) => { e.preventDefault(); if (!titre.value.trim()) return; await nouvelleTache(f, 'site', { titre: titre.value.trim(), debut: deb.value || null, echeance: fin.value || null, qui: qui.value }); recharger('site'); };
  const datees = T.filter((t) => t.debut || t.echeance).sort((a, b) => String(a.debut || a.echeance).localeCompare(String(b.debut || b.echeance)));
  let gantt = null;
  if (datees.length) {
    const j = (d) => new Date(d + 'T12:00:00').getTime() / 86400000;
    const d0 = Math.min(...datees.map((t) => j(t.debut || t.echeance))) - 2, d1 = Math.max(...datees.map((t) => j(t.echeance || t.debut))) + 2, span = Math.max(7, d1 - d0);
    const pct = (d) => (100 * (j(d) - d0) / span).toFixed(2) + '%', auj = aujourdhui();
    const semaines = []; for (let x = Math.ceil(d0 / 7) * 7; x < d1; x += 7) semaines.push(x);
    gantt = el('div', { className: 'gantt' },
      el('div', { className: 'gantt-echelle' }, semaines.map((x) => el('span', { style: 'left:' + (100 * (x - d0) / span).toFixed(2) + '%' }, new Date(x * 86400000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })))),
      j(auj) > d0 && j(auj) < d1 ? el('i', { className: 'gantt-auj', style: 'left:' + pct(auj) }) : null,
      datees.map((t) => { const a = t.debut || t.echeance, b = t.echeance || t.debut, w = Math.max(1.2, 100 * (j(b) - j(a) + 1) / span);
        return el('div', { className: 'gantt-ligne', onclick: () => editerTache(t, 'site', recharger, COLS_SIMPLE) }, el('span', { className: 'gantt-nom' }, (t.colonne === 'fini' ? '✓ ' : '') + t.titre),
          el('div', { className: 'gantt-piste' }, el('i', { className: 'gantt-barre ' + t.colonne + (t.echeance && t.echeance < auj && t.colonne !== 'fini' ? ' retard' : ''), style: 'left:' + pct(a) + ';width:' + w.toFixed(2) + '%' }))); }));
  }
  const a = T.length ? Math.round(100 * T.filter((t) => t.colonne === 'fini').length / T.length) : 0;
  return el('div', { className: 'esp-corps' },
    el('div', { className: 'avance' }, el('div', { className: 'avance-barre' }, el('i', { style: 'width:' + a + '%' })), el('b', {}, a + ' % fait')),
    gantt || el('p', { className: 'info' }, 'Ajoute les étapes du site avec leurs dates : le rétroplanning se dessine tout seul.'),
    el('form', { className: 'ligne plan-ajout', onsubmit: ajouter }, titre, deb, fin, qui, el('button', { className: 'btn', type: 'submit' }, 'Ajouter')),
    T.length ? el('div', { className: 'liste-jour' }, T.map((t) => el('label', { className: 'tache' + (t.colonne === 'fini' ? ' faite' : '') },
      el('input', { type: 'checkbox', checked: t.colonne === 'fini', style: 'width:auto', onchange: async (e) => { await majTache(t.id, { colonne: e.target.checked ? 'fini' : 'a_faire' }); recharger('site'); } }),
      el('span', { style: 'flex:1', onclick: (e) => { e.preventDefault(); editerTache(t, 'site', recharger, COLS_SIMPLE); } }, t.titre), pastQui(t.qui), t.echeance ? el('span', { className: 'info' }, dateCourte(t.echeance)) : null))) : null);
}

// Publicité : suivi des mots-clés (CPC, clics, impressions, conversions)
function vuePub(f, T, recharger) {
  const n = (x) => Number(x) || 0, eur = (x) => x.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
  const tot = T.reduce((a, t) => { const d = t.donnees || {}; a.cout += n(d.cout); a.clics += n(d.clics); a.impr += n(d.impressions); a.conv += n(d.conversions); return a; }, { cout: 0, clics: 0, impr: 0, conv: 0 });
  const champ = (t, cle) => { const i = el('input', { type: 'number', step: 'any', value: (t.donnees || {})[cle] ?? '', className: 'pub-champ' });
    i.addEventListener('change', async () => { await majTache(t.id, { donnees: { ...(t.donnees || {}), [cle]: i.value === '' ? null : Number(i.value) } }); recharger('pub'); }); return i; };
  const mot = el('input', { placeholder: '+ Ajouter un mot-clé (Entrée)' });
  mot.addEventListener('keydown', async (e) => { if (e.key === 'Enter' && mot.value.trim()) { e.preventDefault(); await nouvelleTache(f, 'pub', { titre: mot.value.trim(), colonne: 'en_cours', donnees: {} }); recharger('pub'); } });
  const tuileP = (t, v) => el('div', { className: 'tuile' }, el('span', {}, t), el('b', {}, v));
  return el('div', { className: 'esp-corps' },
    el('div', { className: 'tuiles' }, tuileP('Dépensé', eur(tot.cout)), tuileP('Clics', String(tot.clics)), tuileP('CPC moyen', tot.clics ? eur(tot.cout / tot.clics) : '–'), tuileP('Conversions', String(tot.conv)), tuileP('Coût / conversion', tot.conv ? eur(tot.cout / tot.conv) : '–')),
    el('table', { className: 'pub-table' }, el('thead', {}, el('tr', {}, ['Mot-clé', 'Statut', 'CPC (€)', 'Clics', 'Impr.', 'CTR', 'Conv.', 'Coût (€)', 'Coût/conv.'].map((h) => el('th', {}, h)))),
      el('tbody', {}, T.map((t) => { const d = t.donnees || {}, ctr = n(d.impressions) ? (100 * n(d.clics) / n(d.impressions)).toFixed(1) + ' %' : '–';
        const st = el('select', { onchange: async (e) => { await majTache(t.id, { colonne: e.target.value }); recharger('pub'); } }, [['en_cours', 'Actif'], ['a_faire', 'À lancer'], ['fini', 'En pause']].map(([k, l]) => el('option', { value: k, selected: t.colonne === k }, l)));
        return el('tr', {}, el('td', {}, el('b', { style: 'cursor:pointer', onclick: () => editerTache(t, 'pub', recharger, COLS_SIMPLE) }, t.titre)), el('td', {}, st), el('td', {}, champ(t, 'cpc')), el('td', {}, champ(t, 'clics')), el('td', {}, champ(t, 'impressions')), el('td', {}, ctr), el('td', {}, champ(t, 'conversions')), el('td', {}, champ(t, 'cout')), el('td', {}, n(d.conversions) ? eur(n(d.cout) / n(d.conversions)) : '–')); }))),
    mot, el('p', { className: 'info', style: 'margin:0' }, 'Les chiffres se tapent à la main depuis Google Ads ou Meta. On pourra les relier automatiquement plus tard.'));
}

// Audit : liste de contrôle par rubrique, avec avancement
async function vueAudit(f, T, recharger) {
  if (!T.length) { let o = 0; for (const [rub, items] of AUDIT_MODELE) for (const it of items) await nouvelleTache(f, 'audit', { titre: it, donnees: { rubrique: rub }, ordre: o++ }); recharger('audit'); return el('p', { className: 'info' }, 'Préparation de la liste…'); }
  const rubs = [...new Set(T.map((t) => (t.donnees || {}).rubrique || 'Autre'))];
  const a = Math.round(100 * T.filter((t) => t.colonne === 'fini').length / T.length);
  return el('div', { className: 'esp-corps' },
    el('div', { className: 'avance' }, el('div', { className: 'avance-barre' }, el('i', { style: 'width:' + a + '%' })), el('b', {}, a + ' % de l’audit fait')),
    el('div', { className: 'audit-grille' }, rubs.map((r) => { const l = T.filter((t) => ((t.donnees || {}).rubrique || 'Autre') === r), ok = l.filter((t) => t.colonne === 'fini').length;
      const plus = el('input', { placeholder: '+ point à vérifier' });
      plus.addEventListener('keydown', async (e) => { if (e.key === 'Enter' && plus.value.trim()) { e.preventDefault(); await nouvelleTache(f, 'audit', { titre: plus.value.trim(), donnees: { rubrique: r } }); recharger('audit'); } });
      return el('div', { className: 'bloc blanc audit-rub' }, el('div', { className: 'ligne', style: 'justify-content:space-between' }, el('b', {}, r), el('span', { className: 'info' }, ok + '/' + l.length)),
        l.map((t) => el('label', { className: 'tache' + (t.colonne === 'fini' ? ' faite' : '') }, el('input', { type: 'checkbox', checked: t.colonne === 'fini', style: 'width:auto', onchange: async (e) => { await majTache(t.id, { colonne: e.target.checked ? 'fini' : 'a_faire' }); recharger('audit'); } }),
          el('span', { style: 'flex:1' }, t.titre), pastQui(t.qui))), plus); })));
}

async function ouvrirFiche(f) {
  const E = ESPACES[etat.espace];
  const nouveau = !f;
  const v = f || { espace: etat.espace, nom: '', description: '', etape: 0, chaleur: 'tiede', source: '', prochaine_action: '', echeance: null, montant: null, archivee: false };
  const champ = (nom, type = 'text', extra = {}) => el('input', { name: nom, type, value: v[nom] ?? '', ...extra });
  const champs = {
    nom: champ('nom', 'text', { required: true, maxLength: 200 }),
    description: el('textarea', { name: 'description', maxLength: 1000, value: v.description || '' }),
    etape: el('select', { name: 'etape' }, E.etapes.map((t, i) => el('option', { value: String(i), selected: v.etape === i }, t))),
    chaleur: el('select', { name: 'chaleur' }, Object.entries(CHALEUR).map(([k, t]) => el('option', { value: k, selected: v.chaleur === k }, t))),
    source: champ('source', 'text', { maxLength: 300 }),
    prochaine_action: champ('prochaine_action', 'text', { maxLength: 300 }),
    echeance: champ('echeance', 'date'),
    montant: proprio() ? champ('montant', 'number', { step: '0.01', min: '0' }) : null,
    archivee: el('input', { type: 'checkbox', checked: !!v.archivee, style: 'width:auto' })
  };
  const err = el('p', { className: 'erreur', role: 'alert' });
  let ancPhoto = null, nouvPhoto = null;
  const coord = proprio() ? { societe: el('input', { maxLength: 300, placeholder: 'Nom de la société, de l’association…' }), email: el('input', { type: 'email', maxLength: 200 }), telephone: el('input', { type: 'tel', maxLength: 100 }), adresse: el('input', { maxLength: 300 }), inter: [], infos: [] } : null;
  if (coord && !nouveau) {
    const { data } = await sb.from('coordonnees').select('email, telephone, adresse, photo, societe, interlocuteurs, infos').eq('fiche_id', f.id).maybeSingle();
    if (data) { for (const k of ['email', 'telephone', 'adresse', 'societe']) coord[k].value = data[k] || ''; ancPhoto = data.photo || null; coord.inter = Array.isArray(data.interlocuteurs) ? data.interlocuteurs : []; coord.infos = Array.isArray(data.infos) ? data.infos : []; }
    // première ouverture : on reprend les personnes déjà connues pour ce client
    if (coord && !coord.inter.length) { const k = normNom(String(v.nom || '').split('·')[0]); if (k.length > 3) { const { data: pe } = await sb.from('personnes').select('prenom, nom, role, societe, telephone, email');
      (pe || []).filter((x) => x.prenom && normNom([x.prenom, x.nom, x.societe].join(' ')).includes(k)).forEach((x) => { if (!coord.inter.some((y) => normNom(y.prenom + y.nom) === normNom(x.prenom + x.nom))) coord.inter.push({ prenom: x.prenom || '', nom: x.nom || '', fonction: x.role || '', telephone: x.telephone || '', email: x.email || '' }); });
      if (!coord.societe.value) { const s0 = (pe || []).find((x) => x.societe && normNom([x.prenom, x.nom, x.societe].join(' ')).includes(k)); if (s0) coord.societe.value = s0.societe; } } }
  }
  // interlocuteurs (plusieurs dirigeants possibles) et informations libres
  const zoneInter = el('div', { className: 'pile', style: 'gap:8px' }), zoneInfos = el('div', { className: 'pile', style: 'gap:8px' });
  const dessinerInter = () => { if (!coord) return; zoneInter.replaceChildren(...coord.inter.map((x, i) => { const ch = (cle, ph, type) => el('input', { value: x[cle] || '', placeholder: ph, type: type || 'text', oninput: (e) => { x[cle] = e.target.value; } });
      return el('div', { className: 'inter-ligne' }, ch('prenom', 'Prénom'), ch('nom', 'Nom'), ch('fonction', 'Fonction (gérant, associé…)'), ch('telephone', 'Téléphone', 'tel'), ch('email', 'E-mail', 'email'),
        el('button', { type: 'button', className: 'mini-x', title: 'Retirer', onclick: () => { coord.inter.splice(i, 1); dessinerInter(); } }, '✕')); }),
      el('button', { type: 'button', className: 'btn btn-l', style: 'align-self:flex-start', onclick: () => { coord.inter.push({ prenom: '', nom: '', fonction: '', telephone: '', email: '' }); dessinerInter(); zoneInter.querySelector('.inter-ligne:last-of-type input').focus(); } }, '+ Ajouter une personne')); };
  const dessinerInfos = () => { if (!coord) return; zoneInfos.replaceChildren(...coord.infos.map((x, i) => el('div', { className: 'info-ligne' },
      el('input', { value: x.titre || '', placeholder: 'Intitulé (SIRET, horaires, accès, code Wi-Fi…)', oninput: (e) => { x.titre = e.target.value; } }),
      el('textarea', { value: x.valeur || '', placeholder: 'Ce que tu veux noter', rows: 1, oninput: (e) => { x.valeur = e.target.value; } }),
      el('button', { type: 'button', className: 'mini-x', title: 'Retirer', onclick: () => { coord.infos.splice(i, 1); dessinerInfos(); } }, '✕'))),
      el('button', { type: 'button', className: 'btn btn-l', style: 'align-self:flex-start', onclick: () => { coord.infos.push({ titre: '', valeur: '' }); dessinerInfos(); zoneInfos.querySelector('.info-ligne:last-of-type input').focus(); } }, '+ Ajouter une information')); };
  dessinerInter(); dessinerInfos();
  const zonePhoto = proprio() ? champPhoto({ nom: v.nom || '?', url: f && (etat.photosFiches || {})[f.id], chemin: ancPhoto, taille: 96, err: () => err, change: (fi) => { nouvPhoto = fi; } }) : null;


  const enregistrer = async (e) => {
    e.preventDefault(); err.textContent = '';
    const val = {
      espace: v.espace, nom: champs.nom.value.trim(), description: champs.description.value.trim() || null,
      etape: Number(champs.etape.value), chaleur: champs.chaleur.value, source: champs.source.value.trim() || null,
      prochaine_action: champs.prochaine_action.value.trim() || null, echeance: champs.echeance.value || null, archivee: champs.archivee.checked
    };
    const montant = champs.montant && champs.montant.value !== '' ? Number(champs.montant.value) : null;
    if (!val.nom) { err.textContent = 'Le nom est obligatoire.'; return; }
    let id = f && f.id;
    if (nouveau) {
      id = crypto.randomUUID();
      const { error } = await sb.from('fiches').insert({ id, ...val });
      if (error) { err.textContent = 'Enregistrement refusé.'; console.error(error); return; }
    } else {
      const { error } = await sb.from('fiches').update(val).eq('id', id);
      if (error) { err.textContent = 'Enregistrement refusé.'; console.error(error); return; }
    }
    if (champs.montant) {
      const { error } = montant == null ? await sb.from('montants').delete().eq('fiche_id', id) : await sb.from('montants').upsert({ fiche_id: id, montant });
      if (error) { err.textContent = 'Montant non enregistré.'; console.error(error); return; }
    }
    if (coord) {
      const c = { fiche_id: id, societe: coord.societe.value.trim() || null, email: coord.email.value.trim() || null, telephone: coord.telephone.value.trim() || null, adresse: coord.adresse.value.trim() || null,
        interlocuteurs: coord.inter.filter((x) => Object.values(x).some((y) => String(y || '').trim())), infos: coord.infos.filter((x) => (x.titre || '').trim() || (x.valeur || '').trim()) };
      const { error } = await sb.from('coordonnees').upsert(c);
      if (error) { err.textContent = 'Coordonnées non enregistrées.'; console.error(error); return; }
      if (nouvPhoto) {
        err.textContent = 'Envoi de la photo…';
        const chemin = 'photos/fiche-' + id + '-' + Date.now() + '.' + (((nouvPhoto.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')) || 'jpg');
        const { error: eu } = await sb.storage.from('pieces').upload(chemin, nouvPhoto, { contentType: nouvPhoto.type || 'image/jpeg', upsert: false });
        if (eu) { err.textContent = 'Fiche enregistrée, mais la photo a été refusée.'; console.error(eu); return; }
        await sb.from('coordonnees').update({ photo: chemin }).eq('fiche_id', id);
        if (ancPhoto) await sb.storage.from('pieces').remove([ancPhoto]);
      }
    }
    fermer(); await chargerFiches(); rendu();
  };
  const supprimer = async () => {
    if (!window.confirm('Supprimer définitivement « ' + v.nom + ' » et ses notes ? Cette action ne peut pas être annulée. (Pour la garder de côté, coche plutôt « Archivée ».)')) return;
    const { error } = await sb.from('fiches').delete().eq('id', f.id);
    if (error) { err.textContent = 'Suppression refusée.'; return; }
    fermer(); await chargerFiches(); rendu();
  };

  const normal = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const blocAbby = !nouveau && v.espace === 'agence' ? await blocDevisFactures(v.nom, v.description) : null;
  const TYPES = { note: ['📝', 'Note'], appel: ['📞', 'Appel'], email: ['✉️', 'E-mail'], rdv: ['🤝', 'Rendez-vous'], message: ['💬', 'Message'], devis: ['📄', 'Devis'] };
  const blocNotes = el('div', { className: 'bloc' }, el('h3', {}, 'Historique des échanges'));
  let blocRappels = null, blocPieces = null;
  if (!nouveau) {
    const zone = el('textarea', { riche: true, placeholder: 'Ce qui s’est dit, ce qui a été décidé…', maxLength: 4000 });
    const type = el('select', { style: 'max-width:170px' }, Object.entries(TYPES).map(([k, [ic, t]]) => el('option', { value: k }, ic + ' ' + t)));
    const quand = el('input', { type: 'date', value: aujourdhui(), style: 'max-width:170px' });
    const privee = proprio() ? el('input', { type: 'checkbox', style: 'width:auto' }) : null;
    const liste = el('div', { className: 'pile', style: 'gap:0' });
    const chargerNotes = async () => {
      const { data } = await sb.from('notes').select('id, texte, privee, cree_le, type, date_echange').eq('fiche_id', f.id).order('date_echange', { ascending: false }).order('cree_le', { ascending: false });
      liste.replaceChildren(...(data || []).map((n) => { const t = TYPES[n.type] || TYPES.note;
        return el('div', { className: 'echange' }, el('span', { className: 'echange-ic', 'aria-hidden': 'true' }, t[0]),
          el('div', { style: 'flex:1;min-width:0' }, el('div', { className: 'ligne' }, el('b', { style: 'font-size:13.5px' }, t[1]), el('span', { className: 'info' }, dateFr(n.date_echange || n.cree_le) + (n.privee ? ' · privée' : ''))),
            el('p', { style: 'margin:2px 0 0;white-space:pre-wrap;font-size:14px' }, n.texte))); }));
      if (!data || !data.length) liste.replaceChildren(el('p', { className: 'info' }, 'Aucun échange pour l’instant.'));
    };
    blocNotes.append(el('div', { className: 'ligne' }, type, quand), zone,
      el('div', { className: 'ligne' },
        el('button', { type: 'button', className: 'btn', onclick: async () => {
          const t = zone.value.trim(); if (!t) return;
          const { error } = await sb.from('notes').insert({ fiche_id: f.id, texte: t, type: type.value, date_echange: quand.value || aujourdhui(), privee: privee ? privee.checked : false });
          if (error) { err.textContent = 'Échange refusé.'; console.error(error); return; }
          zone.value = ''; chargerNotes();
        } }, 'Ajouter'),
        privee && el('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, privee, 'Privé (toi seule)')),
      liste);
    chargerNotes();

    if (proprio()) {
      // Rappels datés : ils remontent aussi sur l'accueil.
      blocRappels = el('div', { className: 'bloc' }, el('h3', {}, 'Rappels'));
      const rTexte = el('input', { placeholder: 'Relancer, envoyer le devis, rappeler…', maxLength: 500 });
      const rDate = el('input', { type: 'date', value: ajouterJours(7), style: 'max-width:170px' });
      const rListe = el('div', { className: 'pile', style: 'gap:0' });
      const chargerRappels = async () => {
        const { data } = await sb.from('rappels').select('*').eq('fiche_id', f.id).order('fait').order('echeance');
        rListe.replaceChildren(...(data || []).map((r) => el('label', { className: 'tache' + (r.fait ? ' faite' : '') },
          el('input', { type: 'checkbox', checked: r.fait, style: 'width:auto', onchange: async (e) => { await sb.from('rappels').update({ fait: e.target.checked }).eq('id', r.id); chargerRappels(); } }),
          el('span', { style: 'flex:1' }, r.texte), el('span', { className: 'pastille ' + (!r.fait && r.echeance < aujourdhui() ? 'retard' : 'froid') }, dateFr(r.echeance)),
          el('button', { type: 'button', className: 'btn btn-l', style: 'padding:4px 8px', 'aria-label': 'Supprimer le rappel', onclick: async (e) => { e.preventDefault(); await sb.from('rappels').delete().eq('id', r.id); chargerRappels(); } }, '×'))));
        if (!data || !data.length) rListe.replaceChildren(el('p', { className: 'info' }, 'Aucun rappel.'));
      };
      blocRappels.append(el('div', { className: 'ligne ajout-tache' }, rTexte, rDate, el('button', { type: 'button', className: 'btn', onclick: async () => {
        const t = rTexte.value.trim(); if (!t || !rDate.value) return;
        const { error } = await sb.from('rappels').insert({ fiche_id: f.id, texte: t, echeance: rDate.value });
        if (error) { err.textContent = 'Rappel refusé.'; return; } rTexte.value = ''; chargerRappels();
      } }, 'Ajouter')), rListe);
      chargerRappels();

      // Pièces jointes : stockage privé « pieces », un dossier par fiche.
      blocPieces = el('div', { className: 'bloc' }, el('h3', {}, 'Pièces jointes'), el('p', { className: 'info', style: 'margin:0' }, 'Devis, contrats, briefs, visuels… 10 Mo maximum par fichier. Visibles par toi seule.'));
      const pListe = el('div', { className: 'pile', style: 'gap:0' });
      const choix = el('input', { type: 'file', multiple: true, style: 'border:0;padding:6px 0' });
      const etatEnvoi = el('span', { className: 'info' });
      const chargerPieces = async () => {
        const { data, error } = await sb.storage.from('pieces').list(f.id, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
        if (error) { pListe.replaceChildren(el('p', { className: 'erreur' }, 'Pièces jointes indisponibles.')); return; }
        const fichiers = (data || []).filter((x) => x.name && x.id);
        pListe.replaceChildren(...fichiers.map((x) => el('div', { className: 'ligne', style: 'border-top:1px solid #F0F0F3;padding:8px 0' },
          el('span', { 'aria-hidden': 'true' }, '📎'), el('span', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, x.name.replace(/^\d+-/, '')),
          el('span', { className: 'info' }, Math.max(1, Math.round(((x.metadata && x.metadata.size) || 0) / 1024)) + ' Ko'),
          el('button', { type: 'button', className: 'btn btn-l', style: 'padding:5px 10px', onclick: async () => {
            const { data: u, error: e2 } = await sb.storage.from('pieces').createSignedUrl(f.id + '/' + x.name, 120);
            if (e2 || !u) { err.textContent = 'Ouverture impossible.'; return; } window.open(u.signedUrl, '_blank', 'noopener');
          } }, 'Ouvrir'),
          el('button', { type: 'button', className: 'btn btn-l', style: 'padding:5px 10px', 'aria-label': 'Supprimer la pièce jointe', onclick: async () => {
            if (!confirm('Supprimer « ' + x.name.replace(/^\d+-/, '') + ' » ?')) return;
            await sb.storage.from('pieces').remove([f.id + '/' + x.name]); chargerPieces();
          } }, '×'))));
        if (!fichiers.length) pListe.replaceChildren(el('p', { className: 'info' }, 'Aucune pièce jointe.'));
      };
      choix.addEventListener('change', async () => {
        const liste = [...choix.files];
        for (const fi of liste) {
          if (fi.size > 10485760) { etatEnvoi.textContent = '« ' + fi.name + ' » dépasse 10 Mo.'; continue; }
          etatEnvoi.textContent = 'Envoi de « ' + fi.name + ' »…';
          const nom = Date.now() + '-' + fi.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
          const { error } = await sb.storage.from('pieces').upload(f.id + '/' + nom, fi, { contentType: fi.type || 'application/octet-stream', upsert: false });
          if (error) { etatEnvoi.textContent = 'Envoi refusé pour « ' + fi.name + ' ».'; console.error(error); continue; }
        }
        if (!etatEnvoi.textContent.includes('refusé') && !etatEnvoi.textContent.includes('dépasse')) etatEnvoi.textContent = '';
        choix.value = ''; chargerPieces();
      });
      blocPieces.append(el('div', { className: 'ligne' }, choix, etatEnvoi), pListe);
      chargerPieces();
    }
  } else blocNotes.append(el('p', { className: 'info' }, 'Enregistre la fiche pour ajouter des échanges, des rappels et des pièces jointes.'));

  const form = el('form', { className: 'panneau', onsubmit: enregistrer, role: 'dialog', 'aria-label': nouveau ? E.ajout : v.nom },
    el('div', { className: 'actions entete' }, el('h2', {}, nouveau ? E.ajout : v.nom), !nouveau ? el('button', { type: 'button', className: 'btn btn-l', title: 'Photos, vidéos et documents de ce client', onclick: () => { fermer(true); ouvrirDossierFiche(f); } }, '📁 Fichiers') : null, !nouveau ? el('button', { type: 'button', className: 'btn btn-l', title: 'Notes, photos et vidéos libres sur ce client', onclick: () => { fermer(true); pageCarnetDe({ cle: 'fiche:' + f.id, espace: f.espace }, v.nom, '📓 Carnet · ' + (E.nom || ''), [], []); } }, '📓 Carnet') : null, el('button', { type: 'button', className: 'btn btn-l', onclick: () => fermer() }, 'Fermer')),
    zonePhoto,
    el('div', { className: 'grille' },
      el('label', { className: 'large' }, 'Nom', champs.nom),
      el('label', { className: 'large' }, 'Description', champs.description),
      el('label', {}, 'Étape', champs.etape), el('label', {}, 'Température', champs.chaleur),
      el('label', { className: 'large' }, 'Prochaine action', champs.prochaine_action),
      el('label', {}, 'Échéance', champs.echeance), el('label', {}, 'Source', champs.source),
      champs.montant && el('label', {}, 'Montant (€)', champs.montant),
      el('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, champs.archivee, 'Archivée')),
    coord && el('div', { className: 'bloc' }, el('h3', {}, 'Coordonnées · visibles par toi seule'),
      el('label', {}, 'Société', coord.societe), el('label', {}, 'E-mail', coord.email), el('label', {}, 'Téléphone', coord.telephone), el('label', {}, 'Adresse', coord.adresse)),
    coord && el('div', { className: 'bloc' }, el('h3', {}, 'Interlocuteurs'), el('p', { className: 'info' }, 'Dirigeants, associés, contacts : ajoute-en autant que tu veux.'), zoneInter),
    coord && el('div', { className: 'bloc' }, el('h3', {}, 'Autres informations'), el('p', { className: 'info' }, 'Tout ce qui ne rentre pas ailleurs, avec l’intitulé de ton choix.'), zoneInfos),
    err,
    el('div', { className: 'actions pied' }, el('button', { className: 'btn', type: 'submit', style: 'background:' + E.couleur }, 'Enregistrer'),
      !nouveau && proprio() && el('button', { type: 'button', className: 'btn btn-danger', onclick: supprimer }, 'Supprimer')),
    blocAbby, blocRappels, blocNotes, blocPieces);
  const avecEspace = !nouveau && v.espace === 'agence' && !estMobile();
  const gauche = avecEspace ? el('section', { className: 'espace-client' }, el('p', { className: 'info' }, 'Chargement…')) : null;
  const voile = el('div', { className: 'voile' + (avecEspace ? ' avec-espace' : ''), onclick: (e) => { if (e.target === voile) fermer(); } }, gauche, form);
  const fermer = (depuisRetour) => { if (!voile.isConnected) return; voile.remove(); document.removeEventListener('keydown', echap); if (!depuisRetour && history.state && history.state.fiche) history.back(); };
  voile.fermer = fermer;
  const echap = (e) => { if (e.key === 'Escape') fermer(); };
  document.addEventListener('keydown', echap);
  document.body.append(voile);
  history.pushState({ qg: history.state && history.state.qg, fiche: v.id || 'nouvelle' }, '');
  if (avecEspace) espaceClient(gauche, v); else champs.nom.focus();
}

/* ---------- démarrage ---------- */
async function entrer(session) {
  if (connexionExpiree()) { await deconnexion('Par sécurité, reconnecte-toi : la connexion dure ' + (JOURS_CONNEXION || 30) + ' jours.'); return; }
  etat.session = session;
  const r = await chargerRole();
  if (r === 'reseau') { etat.session = null; app.className = ''; app.replaceChildren(el('div', { className: 'connexion' }, el('form', {}, el('h1', {}, 'Pas de connexion internet'), el('p', {}, 'Le QG réessaie tout seul dès que le réseau revient. Tu restes connectée.')))); setTimeout(async () => { const { data } = await sb.auth.getSession(); if (data.session) entrer(data.session); }, 10000); return; }
  if (!r) { await deconnexion('Ce compte n’a pas accès au CRM.'); return; }
  reArmer();
  await chargerReleves();
  await chargerFiches(); rendu();
}
sb.auth.onAuthStateChange((evt, session) => {
  if (evt === 'SIGNED_IN' && session && !etat.session) entrer(session);
  if (evt === 'SIGNED_OUT') etat.session = null;
});
let dernierMobile = estMobile();
window.addEventListener('resize', () => { if (etat.session && estMobile() !== dernierMobile) { dernierMobile = estMobile(); rendu(); } });
// Rafraîchit seulement si on revient après plus de 10 minutes d'absence, sans perdre l'endroit où l'on était.
let quitteLe = Date.now();
window.addEventListener('blur', () => { quitteLe = Date.now(); });
window.addEventListener('focus', async () => { if (!etat.session || document.querySelector('.voile') || Date.now() - quitteLe < 10 * 60000) return;
  const y = window.scrollY; await chargerFiches(); await rendu(); window.scrollTo(0, y); });

if (URL_SUPABASE.includes('A-REMPLACER') || CLE_PUBLIQUE.includes('A-REMPLACER')) {
  app.className = ''; app.replaceChildren(el('div', { className: 'connexion' }, el('form', {}, el('h1', {}, 'Réglage à faire'), el('p', {}, 'Renseigne l’adresse et la clé publique de ton projet Supabase dans config.js.'))));
} else {
  const { data } = await sb.auth.getSession();
  if (data.session) entrer(data.session); else ecranConnexion();
}
