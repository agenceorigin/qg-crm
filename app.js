// QG · CRM de Camille — appli web sans installation (modules du navigateur).
// Sécurité : toutes les règles d'accès sont dans la base (supabase/schema.sql). Cette page n'affiche que ce que la base autorise.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { URL_SUPABASE, CLE_PUBLIQUE, MINUTES_INACTIVITE } from './config.js';

const sb = createClient(URL_SUPABASE, CLE_PUBLIQUE, { auth: { persistSession: true, autoRefreshToken: true } });

const ESPACES = {
  agence: { nom: 'Agence Origin', couleur: '#B4486E', ajout: 'Nouveau client',
    etapes: ['Prospect', 'Contacté', 'Proposition', 'Négociation', 'Client actif', 'Ancien client'] },
  festival: { nom: 'Ours en Scène', couleur: '#B5573A', ajout: 'Nouveau partenaire',
    etapes: ['À démarcher', 'Contacté', 'Proposition', 'Contrat envoyé', 'Signé & encaissé'] },
  brasserie: { nom: 'Brasserie Caquot', couleur: '#B8862F', ajout: 'Nouvelle demande',
    etapes: ['Demande reçue', 'Devis envoyé', 'Relancé', 'Confirmé', 'Facturé'] }
};
const CHALEUR = { chaud: 'Chaud', tiede: 'Tiède', froid: 'Froid' };

const etat = { session: null, role: null, prenom: '', espace: 'agence', vue: 'tableau', recherche: '', fiches: [], ouverte: null, archives: false, etapeMobile: null };
const app = document.getElementById('app');

/* ---------- petits outils (le texte est toujours inséré comme texte, jamais comme HTML) ---------- */
function el(tag, attrs = {}, ...enfants) {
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
const dateFr = (d) => d ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d)) : '';
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const proprio = () => etat.role === 'proprietaire';
const espacesVisibles = () => proprio() ? Object.keys(ESPACES) : ['agence'];

/* ---------- inactivité : déconnexion automatique ---------- */
let minuteur;
function reArmer() { clearTimeout(minuteur); if (etat.session) minuteur = setTimeout(() => deconnexion('Déconnectée après ' + MINUTES_INACTIVITE + ' minutes sans activité.'), MINUTES_INACTIVITE * 60000); }
['click', 'keydown', 'touchstart'].forEach((e) => window.addEventListener(e, reArmer, { passive: true }));

/* ---------- connexion par code reçu par e-mail ---------- */
function ecranConnexion(message = '') {
  let email = '';
  const err = el('p', { className: 'erreur', role: 'alert' }, message);
  const champ = el('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'ton@adresse.fr' });
  const bouton = el('button', { className: 'btn', type: 'submit' }, 'Recevoir mon lien');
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
    el('p', {}, 'Entre ton adresse e-mail : tu reçois un lien de connexion. Pas de mot de passe à retenir.'),
    el('label', {}, 'Adresse e-mail', champ), bouton, err);
  app.replaceChildren(el('div', { className: 'connexion' }, form));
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
    el('p', {}, 'Un e-mail a été envoyé à ' + email + '. Ouvre-le sur cet appareil et touche « Log In » : tu arrives directement dans ton CRM. Si l’e-mail contient un code à 6 chiffres, tu peux aussi l’entrer ci-dessous.'),
    el('label', {}, 'Code', champ), bouton, err,
    el('button', { type: 'button', className: 'btn btn-l', onclick: () => ecranConnexion() }, 'Changer d’adresse'));
  app.replaceChildren(el('div', { className: 'connexion' }, form));
  champ.focus();
}

async function deconnexion(message) {
  await sb.auth.signOut();
  Object.assign(etat, { session: null, role: null, fiches: [], ouverte: null });
  ecranConnexion(message || '');
}

/* ---------- données ---------- */
async function chargerRole() {
  const { data, error } = await sb.from('membres').select('role, prenom').maybeSingle();
  if (error || !data) return false;
  etat.role = data.role; etat.prenom = data.prenom || '';
  if (!espacesVisibles().includes(etat.espace)) etat.espace = 'agence';
  return true;
}
async function chargerFiches() {
  let q = sb.from('fiches_vue').select('*').eq('espace', etat.espace).order('maj_le', { ascending: false });
  if (!etat.archives) q = q.eq('archivee', false);
  const { data, error } = await q;
  if (error) { alerteErreur(error); etat.fiches = []; } else etat.fiches = data;
}
function alerteErreur(error) {
  console.error(error);
  const b = el('p', { className: 'erreur', role: 'alert', style: 'padding:0 18px' }, 'Une action a été refusée ou a échoué. Réessaie ; si ça continue, reconnecte-toi.');
  app.prepend(b); setTimeout(() => b.remove(), 6000);
}

/* ---------- écran principal ---------- */
function filtrees() {
  const r = etat.recherche.trim().toLowerCase();
  return r ? etat.fiches.filter((f) => [f.nom, f.description, f.source, f.prochaine_action].join(' ').toLowerCase().includes(r)) : etat.fiches;
}
function pastilles(f) {
  const enRetard = f.echeance && f.echeance < aujourdhui();
  return el('div', { className: 'ligne' },
    el('span', { className: 'pastille ' + f.chaleur }, CHALEUR[f.chaleur] || f.chaleur),
    f.echeance && el('span', { className: 'pastille ' + (enRetard ? 'retard' : 'froid') }, (enRetard ? 'En retard · ' : '') + dateFr(f.echeance)),
    f.montant != null && el('span', { className: 'pastille froid' }, Number(f.montant).toLocaleString('fr-FR') + ' €'),
    f.archivee && el('span', { className: 'pastille froid' }, 'Archivée'));
}
const estMobile = () => window.matchMedia('(max-width: 700px)').matches;
function carte(f) {
  return el('button', { className: 'carte', onclick: () => ouvrirFiche(f) },
    el('b', {}, f.nom), f.description && el('span', { className: 'desc' }, f.description),
    pastilles(f), f.prochaine_action && el('span', { className: 'action' }, '→ ' + f.prochaine_action));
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
      el('div', { className: 'etapes', role: 'tablist' }, E.etapes.map((t, i) => el('button', { className: 'etape', role: 'tab', 'aria-selected': String(i === etat.etapeMobile),
        style: i === etat.etapeMobile ? 'background:' + E.couleur + ';color:#FFF;border-color:transparent' : '',
        onclick: () => { etat.etapeMobile = i; document.querySelector('main').replaceChildren(vuePipeline()); } }, t + ' · ' + nb[i]))),
      el('div', { className: 'pile' }, cartes.length ? cartes.map(carte) : el('p', { className: 'vide' }, 'Aucune fiche à cette étape.')));
  }
  return el('div', { className: 'pipeline' }, E.etapes.map((nomEtape, i) => {
    const cartes = liste.filter((f) => f.etape === i);
    return el('section', { className: 'colonne', 'aria-label': nomEtape },
      el('h2', {}, el('span', {}, nomEtape), el('span', {}, String(cartes.length))),
      cartes.map(carte));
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
      el('td', {}, el('b', {}, f.nom), el('br'), el('span', { className: 'info' }, f.description || '')),
      el('td', {}, E.etapes[f.etape] || ''), el('td', {}, f.prochaine_action || ''), el('td', {}, dateFr(f.echeance))))));
}
function vueTableau() {
  const E = ESPACES[etat.espace];
  const liste = filtrees();
  const auj = aujourdhui();
  const dans7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const retard = liste.filter((f) => f.echeance && f.echeance < auj);
  const bientot = liste.filter((f) => f.echeance && f.echeance >= auj && f.echeance <= dans7);
  const chaudes = liste.filter((f) => f.chaleur === 'chaud');
  const priorites = [...retard, ...bientot].sort((a, b) => a.echeance.localeCompare(b.echeance))
    .concat(chaudes.filter((f) => !f.echeance && f.prochaine_action)).slice(0, 8);
  const tuile = (nom, n, ton) => el('div', { className: 'tuile ' + (ton || '') }, el('span', {}, nom), el('b', {}, String(n)));
  const max = Math.max(1, ...E.etapes.map((_, i) => liste.filter((f) => f.etape === i).length));
  return el('div', { className: 'tableau' },
    el('div', { className: 'tuiles' }, tuile('Fiches', liste.length), tuile('Chaudes', chaudes.length, 'chaud'), tuile('En retard', retard.length, retard.length ? 'retard' : ''), tuile('Échéance sous 7 jours', bientot.length)),
    el('section', { className: 'bloc blanc' }, el('h3', {}, 'À faire en priorité'),
      priorites.length ? el('div', { className: 'pile' }, priorites.map(carte)) : el('p', { className: 'info' }, 'Rien d’urgent : aucune échéance dépassée ni dans les 7 jours.')),
    el('section', { className: 'bloc blanc' }, el('h3', {}, 'Où en sont tes fiches'),
      E.etapes.map((t, i) => { const n = liste.filter((f) => f.etape === i).length;
        return el('button', { className: 'barreEtape', onclick: () => { etat.vue = 'pipeline'; etat.etapeMobile = i; rendu(); } },
          el('span', { className: 'nomEtape' }, t), el('span', { className: 'jauge' }, el('span', { style: 'width:' + Math.round(n / max * 100) + '%;background:' + E.couleur })), el('b', {}, String(n))); })));
}
const vueCourante = () => etat.vue === 'pipeline' ? vuePipeline() : etat.vue === 'liste' ? vueListe() : vueTableau();
function rendu() {
  const E = ESPACES[etat.espace];
  const haut = el('header', { className: 'haut' },
    el('div', { className: 'titre' }, el('span', { className: 'logo', style: 'width:30px;height:30px;font-size:12px' }, 'QG'), 'CRM' + (etat.prenom ? ' · ' + etat.prenom : '')),
    el('nav', { className: 'onglets', 'aria-label': 'Espaces' }, espacesVisibles().map((k) => {
      const on = k === etat.espace;
      return el('button', { className: 'onglet', 'aria-pressed': String(on), style: on ? 'background:' + ESPACES[k].couleur : '', onclick: async () => { etat.espace = k; etat.etapeMobile = null; await chargerFiches(); rendu(); } }, ESPACES[k].nom);
    })),
    el('button', { className: 'btn btn-l sortir', 'aria-label': 'Se déconnecter', onclick: () => deconnexion('Tu es déconnectée.') }, 'Se déconnecter'));
  const rech = el('input', { type: 'search', placeholder: 'Rechercher…', value: etat.recherche, 'aria-label': 'Rechercher', oninput: (e) => { etat.recherche = e.target.value; const m = document.querySelector('main'); m.replaceChildren(vueCourante()); } });
  const barre = el('div', { className: 'barre' },
    el('button', { className: 'btn ajout', style: 'background:' + E.couleur, onclick: () => ouvrirFiche(null) }, '+ ' + E.ajout),
    rech,
    el('div', { className: 'vues' }, [['tableau', 'Tableau de bord'], ['pipeline', 'Par étape'], ['liste', 'Liste']].map(([k, t]) => el('button', { className: 'onglet', 'aria-pressed': String(etat.vue === k), style: etat.vue === k ? 'background:#374151' : '', onclick: () => { etat.vue = k; rendu(); } }, t))),
    el('label', { className: 'archives', style: 'flex-direction:row;align-items:center;gap:6px' }, el('input', { type: 'checkbox', checked: etat.archives, style: 'width:auto', onchange: async (e) => { etat.archives = e.target.checked; await chargerFiches(); rendu(); } }), 'Voir les archivées'));
  app.replaceChildren(haut, barre, el('main', {}, vueCourante()));
}

/* ---------- fiche : lecture, modification, notes ---------- */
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
  const coord = proprio() ? { email: el('input', { type: 'email', maxLength: 200 }), telephone: el('input', { type: 'tel', maxLength: 100 }), adresse: el('input', { maxLength: 300 }) } : null;
  if (coord && !nouveau) {
    const { data } = await sb.from('coordonnees').select('email, telephone, adresse').eq('fiche_id', f.id).maybeSingle();
    if (data) for (const k of Object.keys(coord)) coord[k].value = data[k] || '';
  }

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
      const c = { fiche_id: id, email: coord.email.value.trim() || null, telephone: coord.telephone.value.trim() || null, adresse: coord.adresse.value.trim() || null };
      const { error } = await sb.from('coordonnees').upsert(c);
      if (error) { err.textContent = 'Coordonnées non enregistrées.'; console.error(error); return; }
    }
    fermer(); await chargerFiches(); rendu();
  };
  const supprimer = async () => {
    if (!window.confirm('Supprimer définitivement « ' + v.nom + ' » et ses notes ? Cette action ne peut pas être annulée. (Pour la garder de côté, coche plutôt « Archivée ».)')) return;
    const { error } = await sb.from('fiches').delete().eq('id', f.id);
    if (error) { err.textContent = 'Suppression refusée.'; return; }
    fermer(); await chargerFiches(); rendu();
  };

  const blocNotes = el('div', { className: 'bloc' }, el('h3', {}, 'Notes et échanges'));
  if (!nouveau) {
    const zone = el('textarea', { placeholder: 'Appel, rendez-vous, idée…', maxLength: 4000 });
    const privee = proprio() ? el('input', { type: 'checkbox', style: 'width:auto' }) : null;
    const liste = el('div', {});
    const chargerNotes = async () => {
      const { data } = await sb.from('notes').select('id, texte, privee, cree_le').eq('fiche_id', f.id).order('cree_le', { ascending: false });
      liste.replaceChildren(...(data || []).map((n) => el('div', { className: 'note' }, n.texte, el('small', {}, dateFr(n.cree_le) + (n.privee ? ' · privée' : '')))));
      if (!data || !data.length) liste.replaceChildren(el('p', { className: 'info' }, 'Aucune note pour l’instant.'));
    };
    blocNotes.append(zone,
      el('div', { className: 'ligne' },
        el('button', { type: 'button', className: 'btn', onclick: async () => {
          const t = zone.value.trim(); if (!t) return;
          const { error } = await sb.from('notes').insert({ fiche_id: f.id, texte: t, privee: privee ? privee.checked : false });
          if (error) { err.textContent = 'Note refusée.'; return; }
          zone.value = ''; chargerNotes();
        } }, 'Ajouter la note'),
        privee && el('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, privee, 'Privée (toi seule)')),
      liste);
    chargerNotes();
  } else blocNotes.append(el('p', { className: 'info' }, 'Enregistre la fiche pour ajouter des notes.'));

  const form = el('form', { className: 'panneau', onsubmit: enregistrer, role: 'dialog', 'aria-label': nouveau ? E.ajout : v.nom },
    el('div', { className: 'actions entete' }, el('h2', {}, nouveau ? E.ajout : v.nom), el('button', { type: 'button', className: 'btn btn-l', onclick: () => fermer() }, 'Fermer')),
    el('div', { className: 'grille' },
      el('label', { className: 'large' }, 'Nom', champs.nom),
      el('label', { className: 'large' }, 'Description', champs.description),
      el('label', {}, 'Étape', champs.etape), el('label', {}, 'Température', champs.chaleur),
      el('label', { className: 'large' }, 'Prochaine action', champs.prochaine_action),
      el('label', {}, 'Échéance', champs.echeance), el('label', {}, 'Source', champs.source),
      champs.montant && el('label', {}, 'Montant (€)', champs.montant),
      el('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, champs.archivee, 'Archivée')),
    coord && el('div', { className: 'bloc' }, el('h3', {}, 'Coordonnées · visibles par toi seule'),
      el('label', {}, 'E-mail', coord.email), el('label', {}, 'Téléphone', coord.telephone), el('label', {}, 'Adresse', coord.adresse)),
    err,
    el('div', { className: 'actions pied' }, el('button', { className: 'btn', type: 'submit', style: 'background:' + E.couleur }, 'Enregistrer'),
      !nouveau && proprio() && el('button', { type: 'button', className: 'btn btn-danger', onclick: supprimer }, 'Supprimer')),
    blocNotes);
  const voile = el('div', { className: 'voile', onclick: (e) => { if (e.target === voile) fermer(); } }, form);
  const fermer = () => { voile.remove(); document.removeEventListener('keydown', echap); };
  const echap = (e) => { if (e.key === 'Escape') fermer(); };
  document.addEventListener('keydown', echap);
  document.body.append(voile);
  champs.nom.focus();
}

/* ---------- démarrage ---------- */
async function entrer(session) {
  etat.session = session;
  if (!(await chargerRole())) { await deconnexion('Ce compte n’a pas accès au CRM.'); return; }
  reArmer();
  await chargerFiches(); rendu();
}
sb.auth.onAuthStateChange((evt, session) => {
  if (evt === 'SIGNED_IN' && session && !etat.session) entrer(session);
  if (evt === 'SIGNED_OUT') etat.session = null;
});
let dernierMobile = estMobile();
window.addEventListener('resize', () => { if (etat.session && estMobile() !== dernierMobile) { dernierMobile = estMobile(); rendu(); } });
window.addEventListener('focus', async () => { if (etat.session && !document.querySelector('.voile')) { await chargerFiches(); rendu(); } });

if (URL_SUPABASE.includes('A-REMPLACER') || CLE_PUBLIQUE.includes('A-REMPLACER')) {
  app.replaceChildren(el('div', { className: 'connexion' }, el('form', {}, el('h1', {}, 'Réglage à faire'), el('p', {}, 'Renseigne l’adresse et la clé publique de ton projet Supabase dans config.js.'))));
} else {
  const { data } = await sb.auth.getSession();
  if (data.session) entrer(data.session); else ecranConnexion();
}
