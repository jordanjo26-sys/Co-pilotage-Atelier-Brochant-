const fmtMontant = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n || 0);
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "—");
const echapper = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Badge clair "À compléter" (point 6 de la mission ergonomie) pour un champ
// de facture reellement manquant (fournisseur non identifie, date non
// lisible sur le document) - jamais pour un montant (qui reste son propre
// badge/alerte dedie, voir renduMontantFacture - jamais invente a 0), ni
// pour un champ simplement optionnel ailleurs (ex. "dernier document" d'un
// fournisseur qui n'en a encore aucun).
const BADGE_A_COMPLETER = `<span class="badge badge-palier-ambre">À compléter</span>`;
function renduFournisseurOuACompleter(nom) {
  return nom ? echapper(nom) : BADGE_A_COMPLETER;
}
function renduDateFactureOuACompleter(iso) {
  return iso ? echapper(fmtDate(iso)) : BADGE_A_COMPLETER;
}

// Justification d'une proposition IA (Google Ads/Reseaux sociaux/PagesJaunes,
// cartes .decision-carte) : tronquee avec un "Voir plus" au-dela d'un seuil
// de longueur, demande explicite de l'utilisateur ("juste la justification
// trop longue"). Aucune donnee/statut/action n'est modifiee, seul l'affichage
// du texte de justification change - le texte complet reste toujours dans
// le DOM (jamais coupe cote serveur), juste visuellement replie par defaut.
const SEUIL_JUSTIFICATION_LONGUE = 140;
function rendreJustification(texte) {
  const brut = texte || "";
  if (brut.length <= SEUIL_JUSTIFICATION_LONGUE) {
    return `<div class="anomalie-meta">${echapper(brut)}</div>`;
  }
  return `<div class="anomalie-meta justification-tronquee">${echapper(brut)}</div><button type="button" class="ghost bouton-lien" onclick="justificationBasculerTexte(this)">Voir plus</button>`;
}
window.justificationBasculerTexte = function (bouton) {
  const bloc = bouton.previousElementSibling;
  const tronque = bloc.classList.toggle("justification-tronquee");
  bouton.textContent = tronque ? "Voir plus" : "Voir moins";
};

// Fiche mobile generique (finition mobile V2) : remplace une ligne de tableau
// par une carte compacte - fournisseur/tiers, montant, puis une ligne meta
// (date + statut). Reutilisee par tous les ecrans de factures/mouvements
// pour ne jamais reconstruire ce rendu plusieurs fois independamment.
function construireCarteLigne({ titre, avatarTexte, avatarCouleur, montant, metaGauche, statutHtml, onclick, supprimer }) {
  const carte = `
    <div class="cab-carte-ligne${onclick ? " cab-ligne-cliquable" : ""}"${onclick ? ` onclick="${onclick}"` : ""}>
      <div class="cab-carte-ligne-entete">
        <span class="cab-carte-ligne-titre">
          ${avatarTexte ? `<span class="cab-avatar-cercle" style="background:${avatarCouleur || "var(--ink-muted)"}">${echapper(avatarTexte)}</span>` : ""}
          <span class="texte">${titre}</span>
        </span>
        ${montant != null ? `<span class="cab-carte-ligne-montant">${montant}</span>` : ""}
      </div>
      <div class="cab-carte-ligne-meta">
        <span>${metaGauche || ""}</span>
        <span class="cab-carte-ligne-meta-droite">${statutHtml || ""}</span>
      </div>
    </div>`;
  // "supprimer" (facultatif, demande explicite de l'utilisateur : "tourner
  // a droite ou a gauche pour supprimer") : balaie la carte vers la gauche
  // pour reveler une action "Supprimer", sur le modele iOS - voir
  // initialiserSwipeSuppression. Jamais actif par defaut (les 8 autres
  // usages de construireCarteLigne n'en passent pas), seulement la ou un
  // appelant le demande explicitement.
  if (!supprimer) return carte;
  return `
    <div class="cab-carte-swipe-conteneur">
      <button type="button" class="cab-carte-swipe-action" onclick="${supprimer}">Supprimer</button>
      <div class="cab-carte-swipe-contenu">${carte}</div>
    </div>`;
}

// --- Balayage (swipe) pour supprimer une carte, sur le modele iOS ----------
//
// Demande explicite de l'utilisateur ("tourner a droite ou a gauche pour
// supprimer" sur Factures fournisseurs) : la carte glisse vers la gauche au
// doigt pour reveler un bouton "Supprimer" derriere elle, sans avoir a ouvrir
// le detail au prealable.
//
// Pointer Events (pas des evenements tactiles classiques) + "touch-action:
// pan-y" en CSS sur .cab-carte-swipe-contenu : le navigateur gere alors
// nativement le defilement vertical de la liste, le JS ne traitant que le
// deplacement horizontal - evite d'avoir a deviner a la main un seuil
// scroll-vs-swipe (fragile, source classique de bugs sur ce genre de geste).
// Fonctionne aussi a la souris (utile pour tester sur desktop).
//
// Delegation d'evenements sur le CONTENEUR (jamais sur chaque carte) : les
// listes de ce type sont entierement reconstruites (innerHTML) a chaque
// rafraichissement - une liaison carte par carte serait perdue a chaque
// rendu. Un seul appel par conteneur de liste (voir initialiserSwipeSuppression).
const SWIPE_LARGEUR_ACTION = 84; // doit correspondre a la largeur CSS de .cab-carte-swipe-action
const SWIPE_SEUIL_OUVERTURE = SWIPE_LARGEUR_ACTION / 2;

function initialiserSwipeSuppression(conteneurListe) {
  if (!conteneurListe) return;
  let elementActif = null;
  let xDepart = 0;
  let translateDepart = 0;
  let aGlisse = false;

  const translateActuel = (el) => new DOMMatrix(getComputedStyle(el).transform).m41;

  const fermerAutres = (sauf) => {
    conteneurListe.querySelectorAll(".cab-carte-swipe-contenu.cab-carte-swipe-ouverte").forEach((el) => {
      if (el !== sauf) {
        el.classList.remove("cab-carte-swipe-ouverte");
        el.style.transform = "";
      }
    });
  };

  conteneurListe.addEventListener("pointerdown", (e) => {
    const contenu = e.target.closest(".cab-carte-swipe-contenu");
    if (!contenu || e.target.closest(".cab-carte-swipe-action")) return;
    fermerAutres(contenu);
    elementActif = contenu;
    aGlisse = false;
    xDepart = e.clientX;
    translateDepart = contenu.classList.contains("cab-carte-swipe-ouverte") ? -SWIPE_LARGEUR_ACTION : 0;
    contenu.style.transition = "none";
  });

  conteneurListe.addEventListener("pointermove", (e) => {
    if (!elementActif) return;
    const delta = e.clientX - xDepart;
    if (Math.abs(delta) > 6) aGlisse = true;
    if (!aGlisse) return;
    const translate = Math.min(0, Math.max(-SWIPE_LARGEUR_ACTION, translateDepart + delta));
    elementActif.style.transform = `translateX(${translate}px)`;
  });

  const terminerGlissement = () => {
    if (!elementActif) return;
    elementActif.style.transition = "";
    const ouvre = translateActuel(elementActif) <= -SWIPE_SEUIL_OUVERTURE;
    elementActif.style.transform = ouvre ? `translateX(-${SWIPE_LARGEUR_ACTION}px)` : "";
    elementActif.classList.toggle("cab-carte-swipe-ouverte", ouvre);
    elementActif = null;
    // Filet de securite : le "click" fantome qui suit normalement un vrai
    // glissement (declenche par le navigateur juste apres pointerup) arrive
    // de façon synchrone, donc AVANT ce setTimeout(0) - il reste bien
    // intercepte par le gestionnaire de clic ci-dessous. Si, pour une raison
    // quelconque, aucun clic ne suit jamais (pointeur relache hors de la
    // fenetre, pointercancel...), aGlisse ne doit jamais rester bloque a
    // "true" indefiniment : ça avalerait silencieusement le PROCHAIN clic
    // sans rapport (ex. sur le bouton Supprimer revele) - bug reel trouve en
    // testant ce module.
    setTimeout(() => {
      aGlisse = false;
    }, 0);
  };
  conteneurListe.addEventListener("pointerup", terminerGlissement);
  conteneurListe.addEventListener("pointercancel", terminerGlissement);

  // Empeche le clic d'ouverture du detail de se declencher juste apres un
  // vrai glissement (un "click" peut malgre tout suivre un pointerup, meme
  // apres un deplacement significatif) - capture pour intercepter avant le
  // onclick du contenu lui-meme.
  conteneurListe.addEventListener(
    "click",
    (e) => {
      if (!aGlisse) return;
      e.stopPropagation();
      e.preventDefault();
      aGlisse = false;
    },
    true
  );
}
// Un seul appel par conteneur, au chargement du script (le conteneur existe
// deja dans index.html, seul son contenu est reconstruit a chaque
// rafraichissement) - jamais depuis le rendu de la liste lui-meme, pour ne
// jamais rattacher les ecouteurs en double.
initialiserSwipeSuppression(document.getElementById("ff-cartes"));

const ICONES_TUILE = {
  ca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
  impayes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>',
  imports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  anomalies: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  encaissement: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7 7 7-7"/></svg>',
  decaissement: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7-7 7 7"/></svg>',
};

// --- Navigation par onglets + indicateurs partages -------------------------
//
// Refonte demandee par l'utilisateur apres 1 mois d'usage : la page etait
// une seule longue liste de 13 cartes a faire defiler, sans vue d'ensemble
// ("difficile de voir l'essentiel en un coup d'oeil"). etatIndicateurs
// centralise les compteurs deja calcules par chaque fonction de chargement
// existante (aucun nouvel appel reseau) pour alimenter trois choses a la
// fois : les badges numeriques sur les onglets, le bandeau d'alerte en cas
// de connexion Gmail/Stripe en panne, et le panneau "Actions requises" du
// tableau de bord.
const etatIndicateurs = {
  anomalies: 0,
  relances: 0,
  facturesFournisseurs: 0,
  aValiderImports: 0,
  gmailMotif: null,
  stripeMotif: null,
  synecMotif: null,
};

function definirBadge(onglet, valeur) {
  const span = document.querySelector(`.onglet-badge[data-badge="${onglet}"]`);
  if (!span) return;
  if (valeur > 0) {
    span.hidden = false;
    span.textContent = valeur > 99 ? "99+" : String(valeur);
  } else {
    span.hidden = true;
  }
}

function mettreAJourAlerteBandeau() {
  const bandeau = document.getElementById("alerte-bandeau");
  // Chaque probleme porte desormais son propre onglet cible (le bouton
  // "Voir" pointait toujours vers "systeme", meme pour Stripe/Synec deja
  // gere dans "tresorerie" - incoherence reprise en deplacant Gmail -> Dext
  // vers l'onglet Fournisseurs, sa vraie place).
  const problemes = [];
  if (etatIndicateurs.gmailMotif) problemes.push({ message: `Gmail : ${etatIndicateurs.gmailMotif}`, onglet: "fournisseurs" });
  if (etatIndicateurs.stripeMotif) problemes.push({ message: `Stripe : ${etatIndicateurs.stripeMotif}`, onglet: "tresorerie" });
  if (etatIndicateurs.synecMotif) problemes.push({ message: `Synec : ${etatIndicateurs.synecMotif}`, onglet: "tresorerie" });
  if (problemes.length === 0) {
    bandeau.hidden = true;
    bandeau.innerHTML = "";
    return;
  }
  bandeau.hidden = false;
  bandeau.innerHTML = `<span>⚠ ${problemes.map((p) => echapper(p.message)).join(" · ")}</span><button type="button" class="ghost" onclick="basculerOnglet('${problemes[0].onglet}')">Voir</button>`;
}

function mettreAJourActionsRequises() {
  const conteneur = document.getElementById("actions-requises");
  if (!conteneur) return;
  const actions = [];
  if (etatIndicateurs.gmailMotif) actions.push({ libelle: `Reconnecter Gmail (${etatIndicateurs.gmailMotif})`, onglet: "fournisseurs" });
  if (etatIndicateurs.stripeMotif) actions.push({ libelle: `Reconnecter Stripe (${etatIndicateurs.stripeMotif})`, onglet: "tresorerie" });
  if (etatIndicateurs.synecMotif) actions.push({ libelle: `Reconnecter Synec (${etatIndicateurs.synecMotif})`, onglet: "tresorerie" });
  if (etatIndicateurs.anomalies > 0) actions.push({ libelle: "document(s) à classer manuellement", compte: etatIndicateurs.anomalies, onglet: "fournisseurs" });
  if (etatIndicateurs.relances > 0) actions.push({ libelle: "relance(s) client à envoyer", compte: etatIndicateurs.relances, onglet: "factures" });
  if (etatIndicateurs.facturesFournisseurs > 0) actions.push({ libelle: "facture(s) fournisseur en attente d'envoi à Dext", compte: etatIndicateurs.facturesFournisseurs, onglet: "factures" });
  if (etatIndicateurs.aValiderImports > 0) actions.push({ libelle: "import(s) à vérifier", compte: etatIndicateurs.aValiderImports, onglet: "tresorerie" });

  if (actions.length === 0) {
    conteneur.innerHTML = `<p class="liste-vide">Tout est à jour, rien n'attend de décision pour le moment.</p>`;
    return;
  }

  conteneur.innerHTML = actions
    .map(
      (a) => `
    <button type="button" class="action-requise" onclick="basculerOnglet('${a.onglet}')">
      <span class="pastille">${a.compte !== undefined ? a.compte : "!"}</span>
      <span class="libelle">${echapper(a.libelle)}</span>
      <span class="fleche">→</span>
    </button>`
    )
    .join("");
}

function mettreAJourBadges() {
  // Gmail -> Dext a rejoint l'onglet Fournisseurs (sa vraie place, voir
  // plus haut) : son indicateur de panne rejoint donc ce badge plutot que
  // celui de "systeme", meme principe que Stripe/Synec regroupes sur le
  // badge Tresorerie ci-dessous.
  definirBadge("fournisseurs", etatIndicateurs.anomalies + (etatIndicateurs.gmailMotif ? 1 : 0));
  definirBadge("factures", etatIndicateurs.relances + etatIndicateurs.facturesFournisseurs);
  definirBadge("tresorerie", etatIndicateurs.aValiderImports + (etatIndicateurs.stripeMotif ? 1 : 0) + (etatIndicateurs.synecMotif ? 1 : 0));
  mettreAJourAlerteBandeau();
  mettreAJourActionsRequises();
}

const CLE_ONGLET_ACTIF = "copilote_onglet_actif";

// Prefixes de tous les panneaux de detail crees via creerPanneauDetail
// (voir plus bas) - utilise par basculerOnglet ci-dessous pour fermer tout
// panneau reste ouvert en changeant d'onglet, quel qu'il soit.
const PREFIXES_PANNEAU_DETAIL = ["mouv", "suivimois", "ff", "encours", "dextenv", "visio", "archv2", "frn", "devis", "tf"];

function basculerOnglet(nom) {
  const panneauExiste = document.querySelector(`.onglet-panneau[data-panneau="${nom}"]`);
  if (!panneauExiste) return;
  // Ferme TOUT panneau de detail reste ouvert (ex. l'utilisateur quitte un
  // onglet via la barre de navigation plutot que par la croix de fermeture) :
  // sinon son calque assombri (#xxx-detail-overlay, position:fixed
  // independant des onglets) continue de s'afficher par-dessus N'IMPORTE
  // QUEL autre onglet, indefiniment. Corrige initialement (cas special
  // "ff" seul) pour un "fondu derangeant" persistant signale par
  // l'utilisateur ; generalise ensuite a tous les panneaux (archv2,
  // encours, dextenv...) apres un second signalement - un bouton
  // "Supprimer" de facture restait affiche par-dessus Fournisseurs en
  // changeant d'onglet sans fermer le panneau Comptabilite au prealable,
  // puisque seul "ff" etait traite ici.
  PREFIXES_PANNEAU_DETAIL.forEach((prefixe) => {
    const panneau = document.getElementById(`${prefixe}-detail-panneau`);
    if (!panneau || !panneau.classList.contains("ouvert")) return;
    const fermer = window[`${prefixe}FermerDetail`];
    if (typeof fermer === "function") fermer();
  });
  document.querySelectorAll(".onglet").forEach((b) => {
    const actif = b.dataset.onglet === nom;
    b.classList.toggle("actif", actif);
    b.setAttribute("aria-selected", actif ? "true" : "false");
  });
  document.querySelectorAll(".onglet-panneau").forEach((p) => {
    p.hidden = p.dataset.panneau !== nom;
  });
  try {
    localStorage.setItem(CLE_ONGLET_ACTIF, nom);
  } catch {
    // stockage indisponible (navigation privee...) : l'onglet choisi reste actif pour la session en cours seulement
  }
  window.scrollTo(0, 0);
  // Voir forcerNouveauCalqueAffichage (plus bas) : un onglet qu'on retrouve
  // peut avoir ete peint une seule fois, bien avant, pendant la rafale de
  // chargement initiale - masquer/afficher via "hidden" ne recalcule rien,
  // donc un fondu reste "fige" meme en y revenant.
  requestAnimationFrame(forcerNouveauCalqueAffichage);
}
window.basculerOnglet = basculerOnglet;

document.querySelectorAll(".onglet").forEach((b) => {
  b.addEventListener("click", () => basculerOnglet(b.dataset.onglet));
});

// L'accueil (accueil.html) pointe vers des onglets precis via l'URL
// (ex. /index.html#systeme) : la cible explicite dans le hash prime sur le
// dernier onglet consulte, elle-meme utilisee a defaut. Accepte aussi
// l'id d'une section precise a l'interieur d'un onglet (ex.
// #section-reseaux-sociaux) : bascule sur l'onglet qui la contient puis
// y defile - utile quand deux cartes de l'accueil visent le meme onglet
// mais pas la meme section (ex. Reseaux sociaux -> #section-reseaux-sociaux
// alors que la carte "Reseaux sociaux" de l'accueil vise directement cet
// onglet). Google Ads et Systeme ont desormais chacun leur propre onglet
// (#google-ads / #systeme), cas qui declenchait ce mecanisme avant d'etre
// separes (signale par l'utilisateur : "Google Ads" atterrissait dans
// "Systeme", jamais sur son propre contenu).
const ongletDepuisHash = location.hash.replace("#", "");
try {
  if (ongletDepuisHash && document.querySelector(`.onglet-panneau[data-panneau="${ongletDepuisHash}"]`)) {
    basculerOnglet(ongletDepuisHash);
  } else if (ongletDepuisHash && document.getElementById(ongletDepuisHash)?.closest(".onglet-panneau")) {
    const cible = document.getElementById(ongletDepuisHash);
    basculerOnglet(cible.closest(".onglet-panneau").dataset.panneau);
    // Si la cible vit dans un sous-onglet de panneau (finition mobile V2 :
    // Factures/Tresorerie/Marketing decoupes en sous-vues), bascule aussi
    // sur le bon sous-onglet avant de defiler - sinon la cible resterait
    // cachee (hidden) meme apres avoir change d'onglet de premier niveau.
    const sousPanneau = cible.closest("[data-souspanneau-contenu]");
    if (sousPanneau) {
      const nav = sousPanneau.closest(".onglet-panneau")?.querySelector(".cab-sousnav");
      if (nav) {
        initialiserSousNav(nav.dataset.sousnav);
        const bouton = nav.querySelector(`.cab-segment[data-souspanneau="${sousPanneau.dataset.souspanneauContenu}"]`);
        if (bouton) bouton.click();
      }
    }
    requestAnimationFrame(() => cible.scrollIntoView({ behavior: "smooth", block: "start" }));
  } else {
    const dernierOnglet = localStorage.getItem(CLE_ONGLET_ACTIF);
    if (dernierOnglet) basculerOnglet(dernierOnglet);
  }
} catch {
  // ignore
}

// "Fondu" assombri persistant signale par l'utilisateur sur Accueil et
// Factures fournisseurs - trouve par bisection apres de tres nombreuses
// tentatives infructueuses (voir l'historique git de ce fichier et de
// styles.css) : chaque fois que ce bloc de tuiles est (re)injecte via
// innerHTML, .tuile::before (la teinte de fond a faible opacite par
// tuile, voir styles.css) peut se peindre une premiere fois avec un calque
// incorrect, reste ensuite fige ainsi meme si une mise en page ulterieure
// recalculerait correctement sa geometrie - getComputedStyle ne montre
// jamais rien d'anormal (d'ou l'echec de tout diagnostic base sur le DOM :
// un ::before n'est meme pas visible par querySelectorAll), seul le rendu
// a l'ecran est fige. Constate de facon reproductible que re-appliquer
// explicitement "contain" sur chaque tuile juste apres sa creation (deja
// vrai via la feuille de style, mais le simple fait de le re-ecrire ici
// force Chromium/WebKit a refaire cette etape de mise en page/peinture
// correctement) corrige le rendu de facon fiable.
// Corrige automatiquement TOUTE tuile inseree n'importe ou dans le DOM,
// plutot que de compter sur chaque ecran pour appeler explicitement un
// correctif apres son propre rendu (oubli reel constate : #resume-
// factures-impayees construisait sa tuile via innerHTML exactement comme
// #cockpit/#ff-kpis mais sans jamais re-appliquer "contain" - meme bug de
// fondu assombri persistant, visible sur Factures impayees). Un seul
// observateur, pose une fois, elimine toute la classe de bug plutot que de
// la corriger site par site.
new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.classList?.contains("tuile")) {
        node.style.contain = "layout paint";
        void node.offsetHeight;
      }
      node.querySelectorAll?.(".tuile").forEach((tuile) => {
        tuile.style.contain = "layout paint";
        void tuile.offsetHeight;
      });
    }
  }
}).observe(document.body, { childList: true, subtree: true });

async function chargerCockpit() {
  const res = await fetch("/api/dashboard/summary");
  const data = await res.json();
  const cockpit = document.getElementById("cockpit");
  cockpit.innerHTML = `
    <div class="tuile tuile-ca"><div class="tuile-icone">${ICONES_TUILE.ca}</div><div class="valeur">${fmtMontant(data.caVeille)}</div><div class="label">CA veille (${data.dateVeille})</div></div>
    <div class="tuile tuile-impayes${data.impayes.nombre > 0 ? " alerte" : ""}"><div class="tuile-icone">${ICONES_TUILE.impayes}</div><div class="valeur">${data.impayes.nombre}</div><div class="label">Impayés (${fmtMontant(data.impayes.montantTotal)})</div></div>
    <div class="tuile tuile-imports"><div class="tuile-icone">${ICONES_TUILE.imports}</div><div class="valeur">${data.aValiderImports}</div><div class="label">Imports à vérifier</div></div>
    <div class="tuile tuile-anomalies${data.anomaliesOuvertes > 0 ? " alerte" : ""}"><div class="tuile-icone">${ICONES_TUILE.anomalies}</div><div class="valeur">${data.anomaliesOuvertes}</div><div class="label">Anomalies ouvertes</div></div>
  `;
  etatIndicateurs.aValiderImports = data.aValiderImports;
  mettreAJourBadges();
}

// --- Graphique du chiffre d'affaires (jour/mois/annee) ----------------------
//
// Demande explicite de l'utilisateur : pouvoir regarder le CA par jour, par
// mois ou par annee, pas seulement le chiffre brut de la veille. Construit
// a la main en SVG (pas de librairie de graphiques dans ce projet) en
// suivant les memes principes que le reste de l'interface : sobre, lisible,
// une seule serie (pas de legende necessaire, le titre de la carte suffit),
// etiquette de valeur a l'extremite de la courbe, survol avec infobulle.

const VB_GRAPHIQUE_L = 600;
const VB_GRAPHIQUE_H = 220;
const MARGE_GRAPHIQUE = { haut: 14, droite: 16, bas: 28, gauche: 46 };

function fmtCompact(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€`;
  return `${Math.round(v)} €`;
}

const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function fmtPeriodeAxe(periode, granularite) {
  if (granularite === "jour") {
    const [, m, j] = periode.split("-");
    return `${parseInt(j, 10)} ${MOIS_COURTS[parseInt(m, 10) - 1]}`;
  }
  if (granularite === "mois") {
    const [a, m] = periode.split("-");
    return `${MOIS_COURTS[parseInt(m, 10) - 1]} ${a.slice(2)}`;
  }
  return periode;
}

function fmtPeriodeComplet(periode, granularite) {
  if (granularite === "jour") {
    const [a, m, j] = periode.split("-");
    return `${parseInt(j, 10)} ${MOIS_LONGS[parseInt(m, 10) - 1]} ${a}`;
  }
  if (granularite === "mois") {
    const [a, m] = periode.split("-");
    return `${MOIS_LONGS[parseInt(m, 10) - 1]} ${a}`;
  }
  return periode;
}

function creerElementSvg(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

let granulariteCaActuelle = "jour";

function dessinerGraphiqueCa(conteneur, points, granularite) {
  conteneur.innerHTML = "";
  if (!points || points.length === 0 || points.every((p) => p.montant === 0)) {
    conteneur.innerHTML = '<p class="aide">Pas encore de chiffre d\'affaires sur cette période.</p>';
    return;
  }

  const n = points.length;
  const maxBrut = Math.max(...points.map((p) => p.montant), 0);
  const maxY = maxBrut > 0 ? maxBrut * 1.15 : 100;
  const plotW = VB_GRAPHIQUE_L - MARGE_GRAPHIQUE.gauche - MARGE_GRAPHIQUE.droite;
  const plotH = VB_GRAPHIQUE_H - MARGE_GRAPHIQUE.haut - MARGE_GRAPHIQUE.bas;
  const x = (i) => MARGE_GRAPHIQUE.gauche + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v) => MARGE_GRAPHIQUE.haut + plotH - (v / maxY) * plotH;

  const svg = creerElementSvg("svg", {
    viewBox: `0 0 ${VB_GRAPHIQUE_L} ${VB_GRAPHIQUE_H}`,
    class: "graphique-ca-svg",
    role: "img",
    "aria-label": `Évolution du chiffre d'affaires sur ${n} périodes, dernière valeur ${fmtMontant(points[n - 1].montant)}`,
  });

  // Quadrillage + etiquettes Y (0 / 1/3 / 2/3 / max), compact (0 / 1k€...).
  const axes = creerElementSvg("g", { class: "graphique-axes" });
  for (let f = 0; f <= 1.0001; f += 1 / 3) {
    const valeur = maxY * f;
    const posY = y(valeur);
    axes.appendChild(
      creerElementSvg("line", { x1: MARGE_GRAPHIQUE.gauche, x2: VB_GRAPHIQUE_L - MARGE_GRAPHIQUE.droite, y1: posY, y2: posY, class: "graphique-grille" })
    );
    const label = creerElementSvg("text", { x: MARGE_GRAPHIQUE.gauche - 6, y: posY, class: "graphique-label-y", "text-anchor": "end", "dominant-baseline": "middle" });
    label.textContent = fmtCompact(valeur);
    axes.appendChild(label);
  }

  // Etiquettes X : un sous-ensemble seulement (jamais un libelle par point
  // sur 30 jours, illisible) - voir skill dataviz, "label selectively".
  const pasX = granularite === "jour" ? Math.ceil(n / 6) : 1;
  points.forEach((p, i) => {
    if (i % pasX !== 0 && i !== n - 1) return;
    const label = creerElementSvg("text", { x: x(i), y: VB_GRAPHIQUE_H - 8, class: "graphique-label-x", "text-anchor": "middle" });
    label.textContent = fmtPeriodeAxe(p.periode, granularite);
    axes.appendChild(label);
  });
  svg.appendChild(axes);

  // Aire (fondu, jamais un aplat sature) puis ligne (2px, jonctions rondes).
  const chemin = points.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.montant).toFixed(1)}`).join(" ");
  const cheminAire = `${chemin} L ${x(n - 1).toFixed(1)} ${y(0).toFixed(1)} L ${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`;
  svg.appendChild(creerElementSvg("path", { d: cheminAire, class: "graphique-aire" }));
  svg.appendChild(creerElementSvg("path", { d: chemin, class: "graphique-ligne", fill: "none" }));

  // Point + etiquette de fin (la valeur se lit a l'extremite de la courbe,
  // pas un chiffre colle sur chaque point).
  const dernier = points[n - 1];
  const finX = x(n - 1);
  const finY = y(dernier.montant);
  svg.appendChild(creerElementSvg("circle", { cx: finX, cy: finY, r: 7, class: "graphique-marqueur-anneau" }));
  svg.appendChild(creerElementSvg("circle", { cx: finX, cy: finY, r: 4, class: "graphique-marqueur-point" }));
  const presDuBord = finX > VB_GRAPHIQUE_L - 70;
  const etiquetteFin = creerElementSvg("text", {
    x: presDuBord ? finX : finX,
    y: Math.max(finY - 12, MARGE_GRAPHIQUE.haut + 8),
    class: "graphique-etiquette-fin",
    "text-anchor": presDuBord ? "end" : "middle",
  });
  etiquetteFin.textContent = fmtMontant(dernier.montant);
  svg.appendChild(etiquetteFin);

  // Curseur de survol (crosshair) + infobulle HTML (plus simple a styler
  // qu'un <foreignObject> SVG) - cf. skill dataviz, "the hover layer is
  // part of the deliverable".
  const ligneCurseur = creerElementSvg("line", { y1: MARGE_GRAPHIQUE.haut, y2: VB_GRAPHIQUE_H - MARGE_GRAPHIQUE.bas, class: "graphique-curseur", visibility: "hidden" });
  const pointSurvole = creerElementSvg("circle", { r: 5, class: "graphique-point-survole", visibility: "hidden" });
  svg.appendChild(ligneCurseur);
  svg.appendChild(pointSurvole);

  conteneur.appendChild(svg);

  const infobulle = document.createElement("div");
  infobulle.className = "graphique-infobulle";
  infobulle.hidden = true;
  const infobulleValeur = document.createElement("div");
  infobulleValeur.className = "graphique-infobulle-valeur";
  const infobulleDate = document.createElement("div");
  infobulleDate.className = "graphique-infobulle-date";
  infobulle.appendChild(infobulleValeur);
  infobulle.appendChild(infobulleDate);
  conteneur.appendChild(infobulle);

  const zoneSurvol = creerElementSvg("rect", {
    x: MARGE_GRAPHIQUE.gauche,
    y: MARGE_GRAPHIQUE.haut,
    width: plotW,
    height: plotH,
    fill: "transparent",
    class: "graphique-zone-survol",
  });
  svg.appendChild(zoneSurvol);

  const majSurvol = (clientX) => {
    const rectSvg = svg.getBoundingClientRect();
    if (rectSvg.width === 0) return;
    const posViewBoxX = ((clientX - rectSvg.left) / rectSvg.width) * VB_GRAPHIQUE_L;
    const posRelative = (posViewBoxX - MARGE_GRAPHIQUE.gauche) / plotW;
    const i = Math.max(0, Math.min(n - 1, Math.round(posRelative * (n - 1))));
    const p = points[i];
    const px = x(i);
    const py = y(p.montant);

    ligneCurseur.setAttribute("x1", px);
    ligneCurseur.setAttribute("x2", px);
    ligneCurseur.setAttribute("visibility", "visible");
    pointSurvole.setAttribute("cx", px);
    pointSurvole.setAttribute("cy", py);
    pointSurvole.setAttribute("visibility", "visible");

    infobulle.hidden = false;
    infobulleValeur.textContent = fmtMontant(p.montant);
    infobulleDate.textContent = fmtPeriodeComplet(p.periode, granularite);
    const pctX = (px / VB_GRAPHIQUE_L) * 100;
    const pctY = (py / VB_GRAPHIQUE_H) * 100;
    infobulle.style.left = `${pctX}%`;
    infobulle.style.top = `${pctY}%`;
    infobulle.classList.toggle("a-droite", pctX > 60);
  };

  zoneSurvol.addEventListener("pointermove", (e) => majSurvol(e.clientX));
  zoneSurvol.addEventListener("pointerleave", () => {
    ligneCurseur.setAttribute("visibility", "hidden");
    pointSurvole.setAttribute("visibility", "hidden");
    infobulle.hidden = true;
  });
}

async function chargerGraphiqueCa(granularite = granulariteCaActuelle) {
  granulariteCaActuelle = granularite;
  const res = await fetch(`/api/dashboard/ca-serie?granularite=${granularite}`);
  const points = await res.json();
  dessinerGraphiqueCa(document.getElementById("graphique-ca"), points, granularite);
}

document.querySelectorAll(".filtre-periode-bouton").forEach((bouton) => {
  bouton.addEventListener("click", () => {
    document.querySelectorAll(".filtre-periode-bouton").forEach((b) => b.classList.remove("actif"));
    bouton.classList.add("actif");
    chargerGraphiqueCa(bouton.dataset.granularite);
  });
});

async function chargerImports() {
  const res = await fetch("/api/imports");
  const imports = await res.json();
  const tbody = document.querySelector("#table-imports tbody");
  tbody.innerHTML = imports
    .map(
      (i) => `
    <tr>
      <td>${fmtDate(i.dateImport)}</td>
      <td>${echapper(i.fichierNom)}</td>
      <td>${echapper(i.typeDetecte)}</td>
      <td><span class="badge badge-${i.statut}">${i.statut}</span></td>
      <td>${i.nbNouveaux}</td>
      <td>${i.nbDoublons}</td>
      <td>${i.nbErreurs}</td>
    </tr>`
    )
    .join("");

  const cartes = document.getElementById("imports-cartes");
  if (cartes) {
    cartes.innerHTML = imports.length
      ? imports
          .map((i) =>
            construireCarteLigne({
              titre: echapper(i.fichierNom),
              metaGauche: `${echapper(fmtDate(i.dateImport))} · ${echapper(i.typeDetecte)}`,
              statutHtml: `<span class="badge badge-${i.statut}">${echapper(i.statut)}</span>`,
            }) +
            `<p class="aide-inline" style="margin:-4px 0 0;">${i.nbNouveaux} nouveau(x) · ${i.nbDoublons} doublon(s) · ${i.nbErreurs} erreur(s)</p>`
          )
          .join("")
      : `<p class="liste-vide">Aucun import pour le moment.</p>`;
  }
}

// Classe de bordure par statut - demande explicite de l'utilisateur :
// encadrement vert + coche pour un rapprochement valide, orange pour une
// correspondance incertaine ("a_verifier", desormais reellement persiste
// par le moteur - voir rapprochementBancaire.ts). Les classes .badge-* elles-
// memes restent inchangees (deja correctement colorees, partagees avec
// d'autres modules) : seule la bordure de ligne est nouvelle.
function classeLigneRapprochement(statut) {
  if (statut === "rapproche") return "rapprochement-ligne-ok";
  if (statut === "a_verifier") return "rapprochement-ligne-attention";
  return "";
}

// Cache en memoire de la derniere liste chargee - reutilise par le filtre
// client (mois + "non rapproches seulement") sans refaire d'appel reseau a
// chaque changement de filtre, et par voirMouvementsDuMois (lien depuis le
// Suivi mensuel) pour ouvrir directement sur le mois concerne.
let mouvementsBancairesCache = [];

async function chargerMouvementsBancaires() {
  const res = await fetch("/api/mouvements-bancaires");
  mouvementsBancairesCache = await res.json();
  appliquerFiltreMouvementsBancaires();
}

// Etat des filtres Mouvements (periode commune + recherche + non-rapproches
// seulement) - meme pattern que ffEtat : la liste reste en cache cote
// client, le filtrage se fait sans nouvelle requete serveur.
const mouvEtat = { dateDebut: "", dateFin: "", recherche: "" };
let mouvPeriodeSelecteur = null;

function mouvConstruireLigneTable(m) {
  return `
    <tr class="cab-ligne-cliquable ${classeLigneRapprochement(m.rapprochementStatut)}" onclick="mouvOuvrirDetail('${m.id}')">
      <td>${fmtDate(m.date)}</td>
      <td>${echapper(m.libelle)}</td>
      <td>${m.debit > 0 ? fmtMontant(m.debit) : ""}</td>
      <td>${m.credit > 0 ? fmtMontant(m.credit) : ""}</td>
      <td><span class="badge badge-${m.rapprochementStatut}">${m.rapprochementStatut === "rapproche" ? "✓ " : ""}${echapper(m.rapprochementStatut.replace(/_/g, " "))}</span></td>
    </tr>`;
}

function mouvConstruireCarteLigne(m) {
  return construireCarteLigne({
    titre: echapper(m.libelle),
    montant: m.debit > 0 ? `-${echapper(fmtMontant(m.debit))}` : m.credit > 0 ? `+${echapper(fmtMontant(m.credit))}` : "",
    metaGauche: echapper(fmtDate(m.date)),
    statutHtml: `<span class="badge badge-${m.rapprochementStatut}">${m.rapprochementStatut === "rapproche" ? "✓ " : ""}${echapper(m.rapprochementStatut.replace(/_/g, " "))}</span>`,
    onclick: `mouvOuvrirDetail('${m.id}')`,
  });
}

function appliquerFiltreMouvementsBancaires() {
  const filtreNonRapproches = document.getElementById("filtre-non-rapproches-mouvements")?.checked || false;
  const recherche = mouvEtat.recherche.trim().toLowerCase();

  const mouvements = mouvementsBancairesCache.filter((m) => {
    const d = String(m.date).slice(0, 10);
    if (mouvEtat.dateDebut && d < mouvEtat.dateDebut) return false;
    if (mouvEtat.dateFin && d > mouvEtat.dateFin) return false;
    if (filtreNonRapproches && m.rapprochementStatut === "rapproche") return false;
    if (recherche && !(m.libelle || "").toLowerCase().includes(recherche)) return false;
    return true;
  });

  const tbody = document.querySelector("#table-mouvements-bancaires tbody");
  tbody.innerHTML = mouvements.length
    ? mouvements.map((m) => mouvConstruireLigneTable(m)).join("")
    : `<tr><td colspan="5" class="liste-vide">Aucun mouvement pour ce filtre.</td></tr>`;

  const cartes = document.getElementById("mouvements-cartes");
  if (cartes) {
    cartes.innerHTML = mouvements.length
      ? mouvements.map((m) => mouvConstruireCarteLigne(m)).join("")
      : `<p class="liste-vide">Aucun mouvement pour ce filtre.</p>`;
  }
}

function mouvInitialiserPeriode() {
  const periodeType = document.getElementById("mouvements-periode-type");
  if (!periodeType || periodeType.dataset.initialise) return;
  mouvPeriodeSelecteur = creerSelecteurPeriode("mouvements", {
    defaut: "toutes",
    onChange: (bornes) => {
      mouvEtat.dateDebut = bornes?.dateDebut || "";
      mouvEtat.dateFin = bornes?.dateFin || "";
      appliquerFiltreMouvementsBancaires();
    },
  });
  const bornesInitiales = mouvPeriodeSelecteur?.resoudre();
  mouvEtat.dateDebut = bornesInitiales?.dateDebut || "";
  mouvEtat.dateFin = bornesInitiales?.dateFin || "";
  periodeType.dataset.initialise = "1";
}

document.getElementById("filtre-recherche-mouvements")?.addEventListener("input", (e) => {
  mouvEtat.recherche = e.target.value;
  appliquerFiltreMouvementsBancaires();
});
document.getElementById("filtre-non-rapproches-mouvements")?.addEventListener("change", appliquerFiltreMouvementsBancaires);
document.getElementById("btn-reinitialiser-filtre-mouvements")?.addEventListener("click", () => {
  const filtreRecherche = document.getElementById("filtre-recherche-mouvements");
  const filtreNonRapproches = document.getElementById("filtre-non-rapproches-mouvements");
  if (filtreRecherche) filtreRecherche.value = "";
  if (filtreNonRapproches) filtreNonRapproches.checked = false;
  mouvEtat.recherche = "";
  mouvPeriodeSelecteur?.restaurerEtat({ type: "toutes" });
  mouvEtat.dateDebut = "";
  mouvEtat.dateFin = "";
  appliquerFiltreMouvementsBancaires();
});

/**
 * Panneau de detail des mouvements bancaires - meme factory generique que
 * Factures fournisseurs/Comptabilite (creerPanneauDetail), mais un seul
 * onglet "Details" (pas de document/PDF associe a un mouvement bancaire) :
 * construireDetailMouvementHtml/attacherActionsDetailMouvement (pures,
 * deja existantes) y sont reutilisees telles quelles plutot que dupliquees
 * en variantes desktop/mobile comme avant.
 */
let mouvDetailCourant = null;

const mouvPanneau = creerPanneauDetail("mouv", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/mouvements-bancaires/${id}/detail`);
    const detail = await res.json();
    if (!res.ok) throw new Error(detail.erreur || "Chargement impossible.");
    mouvDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => mouvRenduDetail(detail),
  chargerDocument: () => {},
});

function mouvOuvrirDetail(id) {
  mouvPanneau.ouvrir(id);
}
window.mouvOuvrirDetail = mouvOuvrirDetail;

function mouvFermerDetail() {
  mouvDetailCourant = null;
  mouvPanneau.fermer();
}
window.mouvFermerDetail = mouvFermerDetail;

async function mouvRenduDetail(detail) {
  const { mouvement } = detail;
  document.getElementById("mouv-detail-titre").textContent = mouvement.libelle;
  const statutSpan = document.getElementById("mouv-detail-statut");
  statutSpan.className = `badge badge-${mouvement.rapprochementStatut}`;
  statutSpan.textContent = `${mouvement.rapprochementStatut === "rapproche" ? "✓ " : ""}${mouvement.rapprochementStatut.replace(/_/g, " ")}`;

  const conteneur = document.getElementById("mouv-detail-details");
  conteneur.innerHTML = `
    <div class="cab-detail-ligne"><span>Date</span><span>${echapper(fmtDate(mouvement.date))}</span></div>
    <div class="cab-detail-ligne"><span>Débit</span><span>${mouvement.debit > 0 ? echapper(fmtMontant(mouvement.debit)) : "—"}</span></div>
    <div class="cab-detail-ligne"><span>Crédit</span><span>${mouvement.credit > 0 ? echapper(fmtMontant(mouvement.credit)) : "—"}</span></div>`;

  let candidats = { archives: [], documents: [] };
  if (mouvement.rapprochementStatut !== "rapproche") {
    const resCandidats = await fetch(`/api/mouvements-bancaires/${mouvement.id}/candidats`);
    if (resCandidats.ok) candidats = await resCandidats.json();
  }
  conteneur.innerHTML += construireDetailMouvementHtml(detail, candidats);
  attacherActionsDetailMouvement(conteneur, mouvement.id, detail);
}

// --- Tresorerie : Synthese ---------------------------------------------------
//
// Regroupement ergonomique demande par l'utilisateur : un point d'entree
// unique avant Connexions/Mouvements/Rapprochement, qui ne montre QUE ce qui
// est reellement disponible - jamais un "solde de tresorerie" invente
// (aucun solde bancaire reel n'est capture nulle part dans l'application).
// A la place : les encaissements/decaissements/variation nette des
// MOUVEMENTS IMPORTES sur la periode, explicitement etiquetes comme tels
// (jamais presentes comme un solde reel), plus l'etat du rapprochement.
// Jamais de double comptage : uniquement les colonnes separees credit/debit
// du releve (deja utilisees telles quelles par le tableau Mouvements
// ci-dessous) - jamais le champ "montant" de MouvementBancaire (redondant,
// reserve au moteur de rapprochement, voir rapprochementBancaire.ts).
// La recuperation des veritables soldes bancaires depuis les relevés
// importes est explicitement hors perimetre de cette mission (a developper
// ulterieurement, decision de l'utilisateur).
let tresorerieSynthesePeriodeSelecteur = null;
const tresorerieSyntheseEtat = { dateDebut: "", dateFin: "" };

function trBasculerSousOnglet(nom) {
  basculerOnglet("tresorerie");
  document.querySelector(`.cab-sousnav[data-sousnav="tresorerie"] .cab-segment[data-souspanneau="${nom}"]`)?.click();
}
window.trBasculerSousOnglet = trBasculerSousOnglet;

/**
 * Signal honnete (jamais invente) d'un historique importe potentiellement
 * incomplet : soit un trou dans la suite des mois couverts par au moins un
 * mouvement importe, soit une periode choisie qui commence avant le premier
 * mois connu - dans les deux cas, les totaux ci-dessous ne portent que sur
 * ce qui a reellement ete importe, jamais sur une periode comptable
 * complete supposee.
 */
function trHistoriqueImporteIncomplet(periodesTriees, dateDebut) {
  if (periodesTriees.length === 0) return false;
  if (dateDebut && dateDebut.slice(0, 7) < periodesTriees[0]) return true;
  for (let i = 1; i < periodesTriees.length; i++) {
    const [aPrec, mPrec] = periodesTriees[i - 1].split("-").map(Number);
    const [a, m] = periodesTriees[i].split("-").map(Number);
    if ((a - aPrec) * 12 + (m - mPrec) > 1) return true;
  }
  return false;
}

async function chargerTresorerieSynthese() {
  const conteneur = document.getElementById("tresorerie-synthese-tuiles");
  if (!conteneur) return;

  const [resMouvements, resSuivi] = await Promise.all([fetch("/api/mouvements-bancaires"), fetch("/api/suivi-mensuel")]);
  const mouvements = await resMouvements.json();
  const suivi = resSuivi.ok ? await resSuivi.json() : [];

  const { dateDebut, dateFin } = tresorerieSyntheseEtat;
  const mouvementsPeriode = mouvements.filter((m) => {
    const d = String(m.date).slice(0, 10);
    if (dateDebut && d < dateDebut) return false;
    if (dateFin && d > dateFin) return false;
    return true;
  });
  const encaissements = mouvementsPeriode.reduce((s, m) => s + (m.credit || 0), 0);
  const decaissements = mouvementsPeriode.reduce((s, m) => s + (m.debit || 0), 0);
  const variationNette = encaissements - decaissements;

  const periodesPresentes = [...new Set(mouvements.map((m) => String(m.date).slice(0, 7)))].sort();
  const avertissement = document.getElementById("tresorerie-synthese-avertissement");
  if (trHistoriqueImporteIncomplet(periodesPresentes, dateDebut)) {
    avertissement.hidden = false;
    avertissement.innerHTML =
      "⚠️ Historique importé potentiellement incomplet sur cette période (au moins un mois sans mouvement importé) — les montants ci-dessous ne portent que sur ce qui a réellement été importé.";
  } else {
    avertissement.hidden = true;
  }

  const suiviPeriode = suivi.filter((s) => (!dateDebut || s.periode >= dateDebut.slice(0, 7)) && (!dateFin || s.periode <= dateFin.slice(0, 7)));
  const aRapprocher = suiviPeriode.reduce((s, p) => s + (p.nbMouvements - p.nbRapproches), 0);

  const moisCourant = fmtDateISO(new Date()).slice(0, 7);
  const suiviMoisCourant = suivi.find((s) => s.periode === moisCourant);
  const statutMoisCourant = suiviMoisCourant ? LIBELLES_STATUT_MOIS[suiviMoisCourant.statut] || suiviMoisCourant.statut : "Aucun mouvement";

  conteneur.innerHTML = `
    <div class="tuile" style="--tuile-couleur: var(--good);" onclick="trBasculerSousOnglet('mouvements')" role="button" tabindex="0">
      <div class="tuile-icone">${ICONES_TUILE.encaissement}</div>
      <div class="valeur">${fmtMontant(encaissements)}</div>
      <div class="label">Encaissements importés (période)</div>
    </div>
    <div class="tuile" style="--tuile-couleur: var(--critical);" onclick="trBasculerSousOnglet('mouvements')" role="button" tabindex="0">
      <div class="tuile-icone">${ICONES_TUILE.decaissement}</div>
      <div class="valeur">${fmtMontant(decaissements)}</div>
      <div class="label">Décaissements importés (période)</div>
    </div>
    <div class="tuile" style="--tuile-couleur: var(--brand-violet);" onclick="trBasculerSousOnglet('mouvements')" role="button" tabindex="0">
      <div class="tuile-icone">${ICONES_TUILE.ca}</div>
      <div class="valeur">${fmtMontant(variationNette)}</div>
      <div class="label">Variation nette importée (période) — jamais un solde bancaire réel</div>
    </div>
    <div class="tuile"${aRapprocher > 0 ? ' style="--tuile-couleur: var(--warning);"' : ""} onclick="trBasculerSousOnglet('rapprochement')" role="button" tabindex="0">
      <div class="tuile-icone">${ICONES_TUILE.anomalies}</div>
      <div class="valeur">${aRapprocher}</div>
      <div class="label">Élément(s) restant à rapprocher (période)</div>
    </div>
    <div class="tuile" onclick="trBasculerSousOnglet('rapprochement')" role="button" tabindex="0">
      <div class="tuile-icone">${ICONES_TUILE.imports}</div>
      <div class="valeur" style="font-size: 18px;">${echapper(statutMoisCourant)}</div>
      <div class="label">État du rapprochement — mois en cours</div>
    </div>`;

  conteneur.querySelectorAll('.tuile[role="button"]').forEach((el) => {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.click();
      }
    });
  });
}

function trInitialiserSynthesePeriode() {
  const periodeType = document.getElementById("tresorerie-synthese-periode-type");
  if (!periodeType || periodeType.dataset.initialise) return;
  tresorerieSynthesePeriodeSelecteur = creerSelecteurPeriode("tresorerie-synthese", {
    defaut: "mois_courant",
    onChange: (bornes) => {
      tresorerieSyntheseEtat.dateDebut = bornes?.dateDebut || "";
      tresorerieSyntheseEtat.dateFin = bornes?.dateFin || "";
      chargerTresorerieSynthese();
    },
  });
  const bornesInitiales = tresorerieSynthesePeriodeSelecteur?.resoudre();
  tresorerieSyntheseEtat.dateDebut = bornesInitiales?.dateDebut || "";
  tresorerieSyntheseEtat.dateFin = bornesInitiales?.dateFin || "";
  periodeType.dataset.initialise = "1";
}

/**
 * Lien "Voir les mouvements" depuis une carte du Suivi mensuel (demande
 * explicite de l'utilisateur : il pouvait valider un mois mais pas voir
 * QUELS mouvements restaient a verifier) - bascule sur l'onglet Tresorerie,
 * pre-filtre sur le mois et sur "non rapproches/a verifier seulement", et
 * amene la table a l'ecran.
 */
function voirMouvementsDuMois(periode) {
  basculerOnglet("tresorerie");
  document.querySelector('.cab-sousnav[data-sousnav="tresorerie"] .cab-segment[data-souspanneau="mouvements"]')?.click();
  const filtreNonRapproches = document.getElementById("filtre-non-rapproches-mouvements");
  mouvPeriodeSelecteur?.restaurerEtat({ type: "mois_annee", anneeMois: periode });
  mouvEtat.dateDebut = mouvPeriodeSelecteur?.resoudre()?.dateDebut || "";
  mouvEtat.dateFin = mouvPeriodeSelecteur?.resoudre()?.dateFin || "";
  if (filtreNonRapproches) filtreNonRapproches.checked = true;
  appliquerFiltreMouvementsBancaires();
  document.getElementById("table-mouvements-bancaires")?.scrollIntoView({ behavior: "smooth", block: "start" });
}
window.voirMouvementsDuMois = voirMouvementsDuMois;

function libelleCible(cible) {
  if (!cible.detail) return `${cible.cibleType} ${cible.cibleId}`;
  if (cible.cibleType === "archive_comptable") {
    return `${echapper(cible.detail.fournisseurNom || "Fournisseur non identifié")} — ${echapper(cible.detail.fichierNom)}`;
  }
  return `${echapper(cible.detail.fournisseur?.nom || cible.detail.gmailExpediteur || "Fournisseur non identifié")} — ${echapper(cible.detail.fichierNom || cible.cibleId)}`;
}

function construireDetailMouvementHtml(detail, candidats) {
  const { mouvement, cibles, historique, encaissements = [], remisesDocuments = [] } = detail;
  const cibleLignes = cibles.length
    ? cibles
        .map(
          (c) => `
      <div class="rapprochement-detail-cible">
        <span>${libelleCible(c)}</span>
        <span class="badge badge-ok">${fmtMontant(c.montantAffecte)}</span>
        <span class="aide-inline">${c.origine === "manuel" ? "rattaché manuellement" : "automatique"}</span>
      </div>`
        )
        .join("")
    : `<p class="aide-inline">Aucune facture rattachée pour le moment.</p>`;

  const historiqueLignes = historique.length
    ? `<ul class="rapprochement-historique">${historique
        .map((h) => `<li>${fmtDate(h.createdAt)} — ${echapper(h.action.replace(/_/g, " "))}${h.auteur ? ` (${echapper(h.auteur)})` : ""}</li>`)
        .join("")}</ul>`
    : `<p class="aide-inline">Aucun historique pour le moment.</p>`;

  let actionHtml = "";
  if (mouvement.rapprochementStatut === "rapproche") {
    actionHtml = `<button type="button" class="ghost" data-action="annuler">Annuler ce rapprochement</button>`;
  } else {
    const tousLesCandidats = [
      ...candidats.archives.map((a) => ({ type: "archive_comptable", id: a.id, montant: a.montantTTC, libelle: `${a.fournisseurNom || "Fournisseur non identifié"} — ${a.fichierNom} (${fmtDate(a.dateFacture)})` })),
      ...candidats.documents.map((d) => ({ type: "document_fournisseur", id: d.id, montant: d.montantTTC, libelle: `${d.fichierNom || d.id} (${fmtDate(d.date)})` })),
    ];
    actionHtml = `
      <div class="rapprochement-picker">
        <p class="aide-inline">Rattacher manuellement une ou plusieurs factures (montant modifiable pour un règlement partiel) :</p>
        ${
          tousLesCandidats.length === 0
            ? `<p class="aide-inline">Aucune facture non rapprochée dans la fenêtre de dates habituelle.</p>`
            : tousLesCandidats
                .map(
                  (c) => `
          <label class="rapprochement-picker-ligne">
            <input type="checkbox" data-cible-type="${c.type}" data-cible-id="${c.id}" />
            ${echapper(c.libelle)}
            <input type="number" step="0.01" min="0" class="rapprochement-picker-montant" value="${c.montant}" />
          </label>`
                )
                .join("")
        }
        <button type="button" class="ghost" data-action="valider">Valider le rattachement</button>
      </div>`;
  }

  // Demande explicite de l'utilisateur (decembre 2026) : pour une remise CB/
  // cheques/virement rapprochee, savoir directement ici a quel client et
  // quelle facture correspond chaque encaissement (plus seulement
  // date+montant+mode) - jusqu'ici invisible (cibles ne couvre que les
  // factures fournisseur, jamais les encaissements clients).
  const encaissementsHtml = encaissements.length
    ? `<div class="rapprochement-detail-section">
      <h4>Clients rapprochés</h4>
      ${encaissements
        .map(
          (e) => `
      <div class="rapprochement-detail-cible">
        <span>${echapper(e.clientNom)} — ${echapper(e.factureReference)}</span>
        <span class="badge badge-ok">${fmtMontant(e.montant)}</span>
        <span class="aide-inline">${echapper(fmtDate(e.date))} · TVA ${e.tauxTvaApprox ? echapper(e.tauxTvaApprox) : "non déterminée"}</span>
      </div>`
        )
        .join("")}
    </div>`
    : "";

  // Photo/PDF de la remise de cheques archivee (voir
  // identifier_clients_remise_cheques, morgane.ts) - piece justificative
  // consultable directement depuis le mouvement bancaire correspondant.
  const remisesDocumentsHtml = remisesDocuments.length
    ? `<div class="rapprochement-detail-section">
      <h4>Pièce jointe</h4>
      ${remisesDocuments
        .map(
          (d) =>
            `<p class="aide-inline">📎 <a href="/api/remises-cheques/${d.id}/document" target="_blank" rel="noopener">${echapper(d.fichierNom)}</a> — envoyée le ${echapper(fmtDate(d.createdAt))}</p>`
        )
        .join("")}
    </div>`
    : "";

  return `
    <div class="rapprochement-detail-section">
      <h4>Factures rattachées</h4>
      ${cibleLignes}
    </div>
    ${encaissementsHtml}
    ${remisesDocumentsHtml}
    <div class="rapprochement-detail-section">
      <h4>Historique</h4>
      ${historiqueLignes}
    </div>
    <div class="rapprochement-detail-section">
      ${actionHtml}
    </div>`;
}

function attacherActionsDetailMouvement(conteneur, id, detail) {
  const boutonAnnuler = conteneur.querySelector('[data-action="annuler"]');
  if (boutonAnnuler) {
    boutonAnnuler.addEventListener("click", async () => {
      if (!confirm("Annuler ce rapprochement ? La ou les factures redeviendront disponibles pour un nouveau rattachement.")) return;
      boutonAnnuler.disabled = true;
      try {
        const res = await fetch(`/api/mouvements-bancaires/${id}/annuler`, { method: "POST" });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.erreur || "Annulation impossible.");
        }
        await chargerMouvementsBancaires();
        await chargerSuiviMensuel();
        await mouvPanneau.ouvrir(id);
      } catch (err) {
        alert(err.message);
        boutonAnnuler.disabled = false;
      }
    });
  }

  const boutonValider = conteneur.querySelector('[data-action="valider"]');
  if (boutonValider) {
    boutonValider.addEventListener("click", async () => {
      const lignes = [...conteneur.querySelectorAll(".rapprochement-picker-ligne")];
      const cibles = lignes
        .filter((ligne) => ligne.querySelector("input[type=checkbox]").checked)
        .map((ligne) => ({
          type: ligne.querySelector("input[type=checkbox]").dataset.cibleType,
          id: ligne.querySelector("input[type=checkbox]").dataset.cibleId,
          montantAffecte: Number(ligne.querySelector(".rapprochement-picker-montant").value),
        }));
      if (cibles.length === 0) {
        alert("Cochez au moins une facture à rattacher.");
        return;
      }
      boutonValider.disabled = true;
      try {
        const res = await fetch(`/api/mouvements-bancaires/${id}/valider`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cibles }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.erreur || "Validation impossible.");
        await chargerMouvementsBancaires();
        await chargerSuiviMensuel();
        await mouvPanneau.ouvrir(id);
      } catch (err) {
        alert(err.message);
        boutonValider.disabled = false;
      }
    });
  }
  void detail;
}

document.getElementById("btn-relancer-rapprochement").addEventListener("click", async (e) => {
  const bouton = e.currentTarget;
  const resultatDiv = document.getElementById("resultat-rapprochement");
  bouton.disabled = true;
  resultatDiv.textContent = "Rapprochement en cours…";
  try {
    const res = await fetch("/api/rapprochement-bancaire/executer", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Échec du rapprochement.");
    resultatDiv.innerHTML = `
      Payouts Stripe : ${data.nbRapproches} rapproché(s), ${data.nbAmbigus} ambigu(s), ${data.nbSansCorrespondance} sans correspondance.<br>
      Factures fournisseurs : ${data.nbRapprochesDocuments} rapprochée(s), ${data.nbAmbigusDocuments} ambiguë(s), ${data.nbSansCorrespondanceDocuments} sans correspondance.<br>
      Factures archivées hors Dext (EDF, Bouygues…) : ${data.nbRapprochesArchives} rapprochée(s), ${data.nbAmbigusArchives} ambiguë(s), ${data.nbSansCorrespondanceArchives} sans correspondance.<br>
      Règlements multi-factures/partiels : ${data.nbRapprochesMultiFactures} rapproché(s), ${data.nbAmbigusMultiFactures} ambigu(s).<br>
      Règlements clients en carte (remises CB) : ${data.nbRapprochesRemisesCb} rapprochée(s), ${data.nbAmbigusRemisesCb} ambiguë(s), ${data.nbSansCorrespondanceRemisesCb} sans correspondance.<br>
      Règlements clients en chèque (remises chèques) : ${data.nbRapprochesRemisesCheques} rapprochée(s), ${data.nbAmbigusRemisesCheques} ambiguë(s), ${data.nbSansCorrespondanceRemisesCheques} sans correspondance.<br>
      Virements clients directs : ${data.nbRapprochesVirementsClients} rapproché(s), ${data.nbAmbigusVirementsClients} ambigu(s), ${data.nbSansCorrespondanceVirementsClients} sans correspondance.
    `;
    await chargerMouvementsBancaires();
    await chargerSuiviMensuel();
  } catch (err) {
    resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
  } finally {
    bouton.disabled = false;
  }
});

// --- Suivi mensuel du rapprochement bancaire -------------------------------
//
// Nouvel onglet (demande explicite de l'utilisateur) : un mois passe en
// "Termine et valide" uniquement par un geste manuel explicite (voir
// suiviMensuel.ts), jamais deduit automatiquement d'un taux de
// rapprochement de 100%.

const LIBELLES_STATUT_MOIS = { en_cours: "En cours", a_verifier: "À vérifier", termine_valide: "Terminé et validé" };

// Conserve le dernier resultat pour que le panneau de detail d'un mois
// (suivimoisPanneau, ci-dessous) retrouve ses donnees sans nouvel appel
// reseau - aucune route nouvelle, simple regroupement ergonomique des
// donnees deja chargees par cet ecran.
let suiviMensuelCache = [];

async function chargerSuiviMensuel() {
  const conteneur = document.getElementById("suivi-mensuel-liste");
  if (!conteneur) return;
  try {
    const res = await fetch("/api/suivi-mensuel");
    const statuts = await res.json();
    if (!res.ok) throw new Error(statuts.erreur || "Chargement impossible.");
    suiviMensuelCache = statuts;

    definirBadge("suivi-mensuel", statuts.filter((s) => s.statut === "a_verifier").length);

    conteneur.innerHTML = statuts.length
      ? statuts.map((s) => construireCarteSuiviMensuel(s)).join("")
      : `<p class="liste-vide">Aucun mouvement bancaire importé pour le moment.</p>`;
    conteneur.querySelectorAll(".suivi-mensuel-carte").forEach((carte) => {
      carte.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          carte.click();
        }
      });
    });
  } catch (err) {
    conteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  }
}

/**
 * Carte mensuelle compacte, entierement cliquable (ouvre le panneau de
 * detail du mois, voir suivimoisPanneau ci-dessous) - les actions
 * ("Voir les mouvements"/"Je valide ce mois"/"De-valider") ne sont plus
 * repetees ici, elles vivent desormais dans ce panneau, demande explicite
 * de l'utilisateur. Le resume (compteurs/barre/%) reste visible
 * directement sur la carte.
 */
function construireCarteSuiviMensuel(s) {
  const libelleMois = libelleMoisAnnee(`${s.periode}-01`);
  const coche = s.statut === "termine_valide" ? "✓ " : "";
  const driftHtml = s.driftDetecte ? `<span class="suivi-mensuel-drift">⚠ Des mouvements ont changé depuis la validation.</span>` : "";
  // Pourcentage de progression visuel (demande explicite de l'utilisateur,
  // voir maquette de reference) - purement indicatif, aucune incidence sur
  // le statut reel (toujours calcule cote serveur, voir suiviMensuel.ts).
  const pourcentage = s.nbMouvements > 0 ? Math.round((s.nbRapproches / s.nbMouvements) * 100) : 0;
  const classeProgression = s.statut === "termine_valide" || pourcentage === 100 ? "suivi-mensuel-progression-ok" : s.nbAVerifier > 0 ? "suivi-mensuel-progression-attention" : "";

  return `
    <div class="suivi-mensuel-carte cab-ligne-cliquable" onclick="suivimoisOuvrirDetail('${s.periode}')" role="button" tabindex="0">
      <div class="suivi-mensuel-carte-entete">
        <span class="suivi-mensuel-mois">${echapper(libelleMois)}</span>
        <span class="badge suivi-mensuel-statut-${s.statut}">${coche}${echapper(LIBELLES_STATUT_MOIS[s.statut] || s.statut)}</span>
      </div>
      <span class="suivi-mensuel-compteurs">${s.nbRapproches}/${s.nbMouvements} mouvement(s) rapproché(s)${s.nbAVerifier > 0 ? ` · ${s.nbAVerifier} à vérifier` : ""}</span>
      <div class="suivi-mensuel-barre" role="progressbar" aria-valuenow="${pourcentage}" aria-valuemin="0" aria-valuemax="100">
        <div class="suivi-mensuel-barre-remplissage ${classeProgression}" style="width:${pourcentage}%"></div>
      </div>
      <span class="suivi-mensuel-pourcentage">${pourcentage}&nbsp;%</span>
      ${driftHtml}
    </div>`;
}

/**
 * Panneau de detail d'un mois (creerPanneauDetail generique, comme partout
 * ailleurs) : regroupe mouvements du mois + actions de rapprochement +
 * "Je valide ce mois"/"De-valider", deplaces ici hors de la liste - vue
 * uniquement ergonomique, aucune donnee/regle de validation fusionnee ou
 * modifiee. "periode" (ex. "2026-11") sert d'identifiant, pas besoin de
 * route nouvelle : les donnees viennent de suiviMensuelCache et
 * mouvementsBancairesCache, deja charges par cet ecran.
 */
const suivimoisPanneau = creerPanneauDetail("suivimois", {
  chargerDetail: async (periode) => {
    const s = suiviMensuelCache.find((x) => x.periode === periode);
    if (!s) throw new Error("Mois introuvable.");
    return s;
  },
  rendu: (s) => suivimoisRenduDetail(s),
  chargerDocument: () => {},
});

function suivimoisOuvrirDetail(periode) {
  suivimoisPanneau.ouvrir(periode);
}
window.suivimoisOuvrirDetail = suivimoisOuvrirDetail;

function suivimoisFermerDetail() {
  suivimoisPanneau.fermer();
}
window.suivimoisFermerDetail = suivimoisFermerDetail;

function suivimoisRenduDetail(s) {
  document.getElementById("suivimois-detail-titre").textContent = libelleMoisAnnee(`${s.periode}-01`);
  const statutSpan = document.getElementById("suivimois-detail-statut");
  statutSpan.className = `badge suivi-mensuel-statut-${s.statut}`;
  statutSpan.textContent = `${s.statut === "termine_valide" ? "✓ " : ""}${LIBELLES_STATUT_MOIS[s.statut] || s.statut}`;

  const pourcentage = s.nbMouvements > 0 ? Math.round((s.nbRapproches / s.nbMouvements) * 100) : 0;
  const classeProgression = s.statut === "termine_valide" || pourcentage === 100 ? "suivi-mensuel-progression-ok" : s.nbAVerifier > 0 ? "suivi-mensuel-progression-attention" : "";
  const driftHtml = s.driftDetecte ? `<p class="suivi-mensuel-drift">⚠ Des mouvements ont changé depuis la validation.</p>` : "";

  const mouvementsDuMois = mouvementsBancairesCache
    .filter((m) => String(m.date).slice(0, 7) === s.periode)
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  document.getElementById("suivimois-detail-details").innerHTML = `
    <div class="cab-detail-ligne"><span>Mouvements rapprochés</span><span>${s.nbRapproches}/${s.nbMouvements}</span></div>
    ${s.nbAVerifier > 0 ? `<div class="cab-detail-ligne"><span>À vérifier</span><span>${s.nbAVerifier}</span></div>` : ""}
    <div class="suivi-mensuel-barre" role="progressbar" aria-valuenow="${pourcentage}" aria-valuemin="0" aria-valuemax="100">
      <div class="suivi-mensuel-barre-remplissage ${classeProgression}" style="width:${pourcentage}%"></div>
    </div>
    <span class="suivi-mensuel-pourcentage">${pourcentage}&nbsp;%</span>
    ${driftHtml}
    <h4 style="margin-top:14px;">Mouvements du mois</h4>
    ${
      mouvementsDuMois.length
        ? `<div class="cab-cartes-liste" style="display:flex;flex-direction:column;gap:8px;">${mouvementsDuMois.map((m) => mouvConstruireCarteLigne(m)).join("")}</div>`
        : `<p class="liste-vide">Aucun mouvement ce mois-ci.</p>`
    }`;

  const actions = document.getElementById("suivimois-detail-actions");
  actions.innerHTML = `<button type="button" class="ghost" onclick="suivimoisFermerDetail(); voirMouvementsDuMois('${s.periode}')">Voir dans Mouvements</button>`;
  if (s.driftDetecte) {
    actions.innerHTML += `<button type="button" class="ghost" id="suivimois-detail-btn-invalider">Dé-valider ce mois</button>`;
  }
  if (s.statut !== "termine_valide") {
    actions.innerHTML += `<button type="button" id="suivimois-detail-btn-valider">✓ Je valide ce mois</button>`;
  }
  document.getElementById("suivimois-detail-btn-valider")?.addEventListener("click", () => validerMoisDepuisUI(s.periode));
  document.getElementById("suivimois-detail-btn-invalider")?.addEventListener("click", () => invaliderMoisDepuisUI(s.periode));
}

async function validerMoisDepuisUI(periode) {
  // Avertissement renforce (jamais de blocage dur) si des mouvements
  // restent "a verifier" - la decision finale reste toujours celle de
  // l'utilisateur, jamais celle du systeme (demande explicite).
  const statuts = await (await fetch("/api/suivi-mensuel")).json();
  const mois = statuts.find((s) => s.periode === periode);
  if (mois && mois.nbAVerifier > 0) {
    if (!confirm(`${mois.nbAVerifier} mouvement(s) de ce mois restent "à vérifier". Valider quand même ce mois comme terminé ?`)) return;
  } else if (!confirm("Valider ce mois comme terminé et contrôlé ?")) {
    return;
  }
  try {
    const res = await fetch(`/api/suivi-mensuel/${periode}/valider`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Validation impossible.");
    }
    await chargerSuiviMensuel();
    await suivimoisPanneau.ouvrir(periode);
  } catch (err) {
    alert(err.message);
  }
}
window.validerMoisDepuisUI = validerMoisDepuisUI;

async function invaliderMoisDepuisUI(periode) {
  if (!confirm("Dé-valider ce mois ? Il repassera en \"En cours\" jusqu'à une nouvelle validation.")) return;
  try {
    const res = await fetch(`/api/suivi-mensuel/${periode}/invalider`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Dé-validation impossible.");
    }
    await chargerSuiviMensuel();
    await suivimoisPanneau.ouvrir(periode);
  } catch (err) {
    alert(err.message);
  }
}
window.invaliderMoisDepuisUI = invaliderMoisDepuisUI;

// Liste brute conservee en memoire : les filtres (date d'echeance, montant,
// client, statut - voir afficherFacturesImpayeesFiltrees) s'appliquent cote
// client sur les donnees deja chargees, sans redemander le serveur a chaque
// changement. Toujours impayee+partiellement_payee (jamais filtree par
// statut cote serveur) : le resume/la courbe ci-dessous portent sur
// l'ensemble reel, le filtre "Statut" ne fait que restreindre l'affichage
// du tableau (demande explicite de l'utilisateur, novembre 2026 : "petite
// courbe avec les montants... et le nombre de factures" plutot qu'un pavé
// brut, avec un filtre par periode/montant/client en plus).
let facturesImpayeesBrutes = [];

const LIBELLE_STATUT_FACTURE = { impayee: "Impayée", partiellement_payee: "Partiellement payée", payee: "Payée", cloturee: "Clôturée" };

// Sans aucun filtre actif, le tableau n'affiche que les N factures les plus
// anciennes (deja triees par date d'emission croissante cote serveur,
// donc les plus urgentes a relancer) : demande explicite de l'utilisateur
// ("restreindre ce pavé à 2 ou 3 factures pour que l'affichage soit plus
// ergonomique"), les filtres ci-dessus servant a aller chercher les autres
// plutot qu'un bouton "voir tout".
const LIMITE_FACTURES_SANS_FILTRE = 3;

function afficherFacturesImpayeesFiltrees() {
  const dateDebut = document.getElementById("filtre-facture-date-debut").value;
  const dateFin = document.getElementById("filtre-facture-date-fin").value;
  const montantMinBrut = document.getElementById("filtre-facture-montant-min").value;
  const montantMaxBrut = document.getElementById("filtre-facture-montant-max").value;
  const montantMin = montantMinBrut === "" ? null : Number(montantMinBrut);
  const montantMax = montantMaxBrut === "" ? null : Number(montantMaxBrut);
  const clientRecherche = document.getElementById("filtre-facture-client").value.trim().toLowerCase();
  const statutFiltre = document.getElementById("filtre-facture-statut").value;
  const filtreActif = Boolean(dateDebut || dateFin || montantMin !== null || montantMax !== null || clientRecherche || statutFiltre);

  // Filtre par date d'EMISSION, pas d'echeance : verifie en production
  // qu'aucune facture impayee reelle n'a de date d'echeance renseignee
  // (Synec n'exporte pas cette donnee) - un filtre sur l'echeance
  // n'aurait jamais rien retenu (voir getImpayesSerieTemporelle cote
  // serveur, meme constat).
  const factures = facturesImpayeesBrutes.filter((f) => {
    const emission = f.dateEmission ? f.dateEmission.slice(0, 10) : null;
    if (dateDebut && (!emission || emission < dateDebut)) return false;
    if (dateFin && (!emission || emission > dateFin)) return false;
    if (montantMin !== null && !(f.montantTTC >= montantMin)) return false;
    if (montantMax !== null && !(f.montantTTC <= montantMax)) return false;
    if (clientRecherche && !(f.clientNom || "").toLowerCase().includes(clientRecherche)) return false;
    if (statutFiltre && f.statut !== statutFiltre) return false;
    return true;
  });
  const facturesAffichees = filtreActif ? factures : factures.slice(0, LIMITE_FACTURES_SANS_FILTRE);

  const tbody = document.querySelector("#table-factures tbody");
  tbody.innerHTML =
    facturesAffichees
      .map(
        (f) => `
    <tr class="cab-ligne-cliquable" onclick="tfOuvrirDetail('${f.id}')">
      <td>${echapper(f.reference)}</td>
      <td>${echapper(f.clientNom)}</td>
      <td>${fmtDate(f.dateEmission)}</td>
      <td>${fmtMontant(f.montantTTC)}</td>
      <td>${echapper(LIBELLE_STATUT_FACTURE[f.statut] || f.statut)}</td>
    </tr>`
      )
      .join("") || `<tr><td colspan="5" class="liste-vide">Aucune facture impayée.</td></tr>`;

  const cartes = document.getElementById("tf-cartes");
  if (cartes) {
    cartes.innerHTML = facturesAffichees.length
      ? facturesAffichees
          .map((f) =>
            construireCarteLigne({
              titre: echapper(f.clientNom),
              avatarTexte: initialesFournisseur(f.clientNom),
              avatarCouleur: couleurAvatarFournisseur(f.clientNom),
              montant: echapper(fmtMontant(f.montantTTC)),
              metaGauche: `${echapper(fmtDate(f.dateEmission))}${f.reference ? ` · ${echapper(f.reference)}` : ""}`,
              statutHtml: `<span class="cab-statut-point cab-statut-${f.statut}">${echapper(LIBELLE_STATUT_FACTURE[f.statut] || f.statut)}</span>`,
              onclick: `tfOuvrirDetail('${f.id}')`,
            })
          )
          .join("")
      : `<p class="liste-vide">Aucune facture impayée.</p>`;
  }

  const compteEl = document.getElementById("compte-factures-filtrees");
  compteEl.textContent =
    facturesAffichees.length === facturesImpayeesBrutes.length
      ? `${facturesImpayeesBrutes.length} facture(s)`
      : filtreActif
        ? `${factures.length} sur ${facturesImpayeesBrutes.length} facture(s)`
        : `${facturesAffichees.length} sur ${facturesImpayeesBrutes.length} facture(s) — filtre pour voir les autres`;
}

const ID_FILTRES_FACTURES_IMPAYEES = [
  "filtre-facture-date-debut",
  "filtre-facture-date-fin",
  "filtre-facture-montant-min",
  "filtre-facture-montant-max",
  "filtre-facture-client",
  "filtre-facture-statut",
];

async function chargerGraphiqueImpayes() {
  const res = await fetch("/api/dashboard/impayes-serie");
  const points = await res.json();
  // Meme fonction de dessin que le graphique du chiffre d'affaires (voir
  // dessinerGraphiqueCa plus haut) : forme de donnees identique
  // ({periode, montant}), presentation coherente dans toute l'appli.
  dessinerGraphiqueCa(document.getElementById("graphique-impayes"), points, "mois");
}

async function chargerFacturesImpayees() {
  const res = await fetch("/api/factures?statut=impayee,partiellement_payee");
  facturesImpayeesBrutes = await res.json();
  afficherFacturesImpayeesFiltrees();
  await chargerGraphiqueImpayes();

  const montantTotal = facturesImpayeesBrutes.reduce((somme, f) => somme + Math.max(f.montantTTC - (f.montantRegle || 0), 0), 0);
  // Le rouge (classe .alerte) est reserve a un vrai signal - une facture
  // impayee n'est pas en soi une alerte, seule une echeance deja depassee
  // (dateEcheance, deja utilisee par le moteur de relances - voir
  // relances.ts) en est une. Sans echeance connue, la tuile reste au
  // "warning" ambre par defaut (.tuile-impayes), jamais au rouge "critique".
  const maintenant = new Date();
  const facturesEnRetard = facturesImpayeesBrutes.filter((f) => f.dateEcheance && new Date(f.dateEcheance) < maintenant);
  document.getElementById("resume-factures-impayees").innerHTML = `
    <div class="tuile tuile-impayes${facturesEnRetard.length > 0 ? " alerte" : ""}">
      <div class="tuile-icone">${ICONES_TUILE.impayes}</div>
      <div class="valeur">${facturesImpayeesBrutes.length}</div>
      <div class="label">facture(s) · ${fmtMontant(montantTotal)}${facturesEnRetard.length > 0 ? ` · ${facturesEnRetard.length} en retard` : ""}</div>
    </div>`;

  // Ecouteurs attaches une seule fois (chargerFacturesImpayees n'est
  // appelee qu'au chargement initial de la page) : re-filtre a la volee a
  // chaque changement, sans bouton "Appliquer" a cliquer.
  if (!document.getElementById("filtre-facture-date-debut").dataset.initialise) {
    ID_FILTRES_FACTURES_IMPAYEES.forEach((id) => {
      document.getElementById(id).addEventListener("input", afficherFacturesImpayeesFiltrees);
    });
    document.getElementById("btn-reinitialiser-filtres-factures").addEventListener("click", () => {
      ID_FILTRES_FACTURES_IMPAYEES.forEach((id) => {
        document.getElementById(id).value = "";
      });
      afficherFacturesImpayeesFiltrees();
    });
    document.getElementById("filtre-facture-date-debut").dataset.initialise = "1";
  }

  const boutonRepliImpayes = document.getElementById("impayes-repli-bouton");
  if (boutonRepliImpayes && !boutonRepliImpayes.dataset.initialise) {
    boutonRepliImpayes.addEventListener("click", () => {
      const corps = document.getElementById("impayes-repli-corps");
      const ouvert = corps.hidden;
      corps.hidden = !ouvert;
      boutonRepliImpayes.setAttribute("aria-expanded", String(ouvert));
      boutonRepliImpayes.textContent = ouvert ? "Masquer le graphique et les filtres détaillés" : "Graphique et filtres détaillés";
    });
    boutonRepliImpayes.dataset.initialise = "1";
  }
}

async function chargerStatutGmail() {
  const res = await fetch("/api/gmail/status");
  const data = await res.json();
  const div = document.getElementById("gmail-statut");

  if (!data.connecte) {
    div.innerHTML = `
      <p class="statut-dot off">${data.motif ? echapper(data.motif) : "Aucune boîte Gmail connectée."}</p>
      <a href="/auth/google"><button type="button">${data.motif ? "Reconnecter Gmail" : "Connecter Gmail"}</button></a>
    `;
    etatIndicateurs.gmailMotif = data.motif || null;
    mettreAJourBadges();
    return;
  }

  // Ligne compacte toujours visible (point 5 de la mission ergonomie) :
  // statut reel + derniere synchro, sans les commandes - celles-ci restent
  // accessibles juste en dessous, repliees par defaut (<details>), jamais
  // supprimees.
  div.innerHTML = `
    <p class="cab-ligne-compacte">
      <span class="statut-dot">Connecté</span> — ${echapper(data.compteEmail)} · Dernière synchro : ${data.derniereSynchro ? fmtDate(data.derniereSynchro) : "jamais"}
    </p>
    <details class="fournisseur-documents">
      <summary>Gérer la synchronisation</summary>
      <button type="button" id="btn-sync-gmail" class="ghost">Synchroniser maintenant</button>
      <div id="resultat-sync-gmail"></div>
      <p class="aide-inline" style="margin-top:10px">Synchronisation historique (au-delà des 14 derniers jours, fenêtre volontairement limitée — une fenêtre plus large a déjà provoqué un dépassement du quota Gmail) :</p>
      <div class="ligne-boutons" style="margin: 10px 0; flex-wrap: wrap; align-items: center; gap: 8px;">
        <label class="aide-inline">Depuis le <input type="date" id="gmail-sync-historique-depuis" /></label>
        <button type="button" id="btn-sync-gmail-historique" class="ghost">Synchroniser depuis cette date</button>
      </div>
      <div id="resultat-sync-gmail-historique"></div>
    </details>
  `;
  etatIndicateurs.gmailMotif = null;
  mettreAJourBadges();

  document.getElementById("btn-sync-gmail").addEventListener("click", async () => {
    const resultatDiv = document.getElementById("resultat-sync-gmail");
    resultatDiv.textContent = "Synchronisation en cours…";
    try {
      const r = await fetch("/api/gmail/sync", { method: "POST" });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML =
        `${d.messagesExamines} message(s) examiné(s), ${d.documentsTraites} document(s) traité(s), ${d.documentsDoublons} doublon(s), ${d.documentsAmbigus} ambigu(s), ${d.erreurs.length} erreur(s).` +
        (d.resumeErreurs ? `<br/><span class="anomalie-meta">${echapper(d.resumeErreurs)}</span>` : "");
      await rafraichirTout();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });

  document.getElementById("btn-sync-gmail-historique").addEventListener("click", async () => {
    const depuis = document.getElementById("gmail-sync-historique-depuis").value;
    const resultatDiv = document.getElementById("resultat-sync-gmail-historique");
    if (!depuis) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Choisis d'abord une date</span>`;
      return;
    }
    resultatDiv.textContent = "Synchronisation historique en cours (peut prendre plusieurs minutes sur une longue période)…";
    try {
      const r = await fetch("/api/gmail/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ depuis }),
      });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML =
        `${d.messagesExamines} message(s) examiné(s), ${d.documentsTraites} document(s) traité(s), ${d.documentsDoublons} doublon(s), ${d.documentsAmbigus} ambigu(s), ${d.erreurs.length} erreur(s).` +
        (d.resumeErreurs ? `<br/><span class="anomalie-meta">${echapper(d.resumeErreurs)}</span>` : "");
      await rafraichirTout();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

// --- Stripe -----------------------------------------------------------------

async function chargerStatutStripe() {
  const res = await fetch("/api/stripe/status");
  const data = await res.json();
  const div = document.getElementById("stripe-statut");

  if (!data.connecte) {
    div.innerHTML = `<p class="statut-dot off">${data.motif ? echapper(data.motif) : "Non connecté — clé API à ajouter (voir docs/mise-en-service.md)."}</p>`;
    etatIndicateurs.stripeMotif = data.motif || null;
    mettreAJourBadges();
    return;
  }

  div.innerHTML = `
    <p class="gmail-connecte">
      <span class="statut-dot">Connecté</span><br/>
      Dernière synchronisation : ${data.derniereSynchro ? fmtDate(data.derniereSynchro) : "jamais"}
    </p>
    <p class="aide-inline">Alimente uniquement le rapprochement bancaire (payout ↔ relevé) — jamais directement le statut payée/impayée d'une facture client, qui vient exclusivement du champ "règlements" de l'export Synec.</p>
    <button type="button" id="btn-sync-stripe" class="ghost">Synchroniser maintenant</button>
    <div id="resultat-sync-stripe"></div>
    <details class="cab-details-techniques">
      <summary>Synchronisation historique (au-delà des 30 derniers jours)</summary>
      <p class="aide-inline">La synchronisation automatique ne regarde que les 30 derniers jours : un paiement plus ancien que ça n'a jamais été récupéré s'il datait d'avant la mise en route de Stripe sur cette application. Pour le faire venir, choisis une date de départ et synchronise une fois.</p>
      <div class="ligne-boutons" style="margin: 10px 0; flex-wrap: wrap; align-items: center; gap: 8px;">
        <label class="aide-inline">Depuis le <input type="date" id="stripe-sync-historique-depuis" /></label>
        <button type="button" id="btn-sync-stripe-historique" class="ghost">Synchroniser depuis cette date</button>
      </div>
      <div id="resultat-sync-stripe-historique"></div>
    </details>
    <details class="cab-details-techniques">
      <summary>Voir les paiements captés</summary>
      <div class="ligne-boutons" style="margin: 10px 0; flex-wrap: wrap; align-items: center; gap: 8px;">
        <label class="aide-inline">Du <input type="date" id="paiements-stripe-depuis" /></label>
        <label class="aide-inline">au <input type="date" id="paiements-stripe-jusqua" /></label>
        <button type="button" id="btn-filtrer-paiements-stripe" class="ghost">Filtrer</button>
        <button type="button" id="btn-reinitialiser-paiements-stripe" class="ghost">Réinitialiser</button>
        <a class="ghost bouton-lien" id="lien-export-paiements-stripe" href="/api/stripe/paiements/export-pdf">Exporter en PDF</a>
      </div>
      <div id="liste-paiements-stripe">Chargement…</div>
    </details>
  `;

  etatIndicateurs.stripeMotif = null;
  mettreAJourBadges();

  chargerPaiementsStripe();

  document.getElementById("btn-sync-stripe").addEventListener("click", async () => {
    const resultatDiv = document.getElementById("resultat-sync-stripe");
    resultatDiv.textContent = "Synchronisation en cours…";
    try {
      const r = await fetch("/api/stripe/sync", { method: "POST" });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML =
        `${d.payoutsNouveaux} payout(s) nouveau(x), ${d.paiementsNouveaux} paiement(s) nouveau(x), ${d.erreurs.length} erreur(s).` +
        (d.erreurs.length > 0 ? `<br/><span class="anomalie-meta">${d.erreurs.map(echapper).join("<br/>")}</span>` : "");
      await rafraichirTout();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });

  document.getElementById("btn-sync-stripe-historique").addEventListener("click", async () => {
    const depuis = document.getElementById("stripe-sync-historique-depuis").value;
    const resultatDiv = document.getElementById("resultat-sync-stripe-historique");
    if (!depuis) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Choisis d'abord une date</span>`;
      return;
    }
    resultatDiv.textContent = "Synchronisation historique en cours (peut prendre un moment selon la période)…";
    try {
      const r = await fetch("/api/stripe/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ depuis }),
      });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML =
        `${d.payoutsNouveaux} payout(s) nouveau(x), ${d.paiementsNouveaux} paiement(s) nouveau(x), ${d.erreurs.length} erreur(s).` +
        (d.erreurs.length > 0 ? `<br/><span class="anomalie-meta">${d.erreurs.map(echapper).join("<br/>")}</span>` : "");
      await rafraichirTout();
      await chargerPaiementsStripe();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });

  document.getElementById("btn-filtrer-paiements-stripe").addEventListener("click", () => chargerPaiementsStripe());
  document.getElementById("btn-reinitialiser-paiements-stripe").addEventListener("click", () => {
    document.getElementById("paiements-stripe-depuis").value = "";
    document.getElementById("paiements-stripe-jusqua").value = "";
    chargerPaiementsStripe();
  });
}

// --- Synec (aucune API : automatisation par navigateur headless cote serveur) ---

async function chargerStatutSynec() {
  const res = await fetch("/api/synec/status");
  const data = await res.json();
  const div = document.getElementById("synec-statut");

  // Sans identifiants configures du tout (aucun motif) : rien a tenter,
  // pas de bouton. Mais un echec de la DERNIERE tentative (motif present)
  // ne veut pas dire que les identifiants sont invalides (contrairement a
  // Gmail/Stripe) - l'automatisation par navigateur peut echouer pour
  // d'autres raisons (navigation, mise a jour du site Synec...) sans que
  // les identifiants ne soient en cause. Le bouton doit rester disponible
  // pour reessayer, sinon un premier echec bloque definitivement toute
  // nouvelle tentative depuis l'interface (constate en production).
  if (!data.connecte && !data.motif) {
    div.innerHTML = `<p class="statut-dot off">Non connecté — identifiants à ajouter (voir docs/mise-en-service.md).</p>`;
    etatIndicateurs.synecMotif = null;
    mettreAJourBadges();
    return;
  }

  div.innerHTML = `
    ${
      data.connecte
        ? `<p class="gmail-connecte"><span class="statut-dot">Connecté</span><br/>Dernière synchronisation : ${data.derniereSynchro ? fmtDate(data.derniereSynchro) : "jamais"}</p>`
        : `<p class="statut-dot off">${echapper(data.motif)}</p><p class="aide-inline"><a href="/api/synec/capture-echec" target="_blank">Voir la capture d'écran du dernier échec</a></p>`
    }
    <button type="button" id="btn-sync-synec" class="ghost">Synchroniser maintenant</button>
    <div id="resultat-sync-synec"></div>
  `;

  etatIndicateurs.synecMotif = data.connecte ? null : data.motif;
  mettreAJourBadges();

  document.getElementById("btn-sync-synec").addEventListener("click", async () => {
    const resultatDiv = document.getElementById("resultat-sync-synec");
    // Plus long qu'une synchronisation Stripe/Gmail (ouverture d'un
    // navigateur complet et connexion reelle au site, pas un simple appel
    // API) : prevenir explicitement evite de penser l'interface figee.
    resultatDiv.textContent = "Synchronisation en cours (peut prendre jusqu'à une minute)…";
    try {
      const r = await fetch("/api/synec/sync", { method: "POST" });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML = `${d.nbNouveaux} nouveau(x), ${d.nbDoublons} doublon(s), ${d.nbErreurs} erreur(s).`;
      await rafraichirTout();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

// --- OVHcloud (API officielle, factures dans l'espace Comptabilité) --------

async function chargerStatutOvh() {
  const res = await fetch("/api/ovh/status");
  const data = await res.json();
  const div = document.getElementById("ovh-statut");

  if (!data.connecte) {
    div.innerHTML = `<p class="statut-dot off">${data.motif ? echapper(data.motif) : "Non connecté — clés API à ajouter (voir docs/mise-en-service.md)."}</p>`;
    return;
  }

  div.innerHTML = `
    <p class="gmail-connecte"><span class="statut-dot">Connecté</span><br/>Dernière synchronisation : ${data.derniereSynchro ? fmtDate(data.derniereSynchro) : "jamais"}</p>
    <button type="button" id="btn-sync-ovh" class="ghost">Synchroniser maintenant</button>
    <div id="resultat-sync-ovh"></div>
  `;

  document.getElementById("btn-sync-ovh").addEventListener("click", async () => {
    const resultatDiv = document.getElementById("resultat-sync-ovh");
    resultatDiv.textContent = "Synchronisation en cours…";
    try {
      const r = await fetch("/api/ovh/sync", { method: "POST" });
      const d = await r.json();
      if (!r.ok) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
        return;
      }
      resultatDiv.innerHTML =
        `${d.facturesNouvelles} facture(s) nouvelle(s) sur ${d.facturesExaminees} examinée(s), ${d.erreurs.length} erreur(s).` +
        (d.erreurs.length > 0 ? `<br/><span class="anomalie-meta">${d.erreurs.map(echapper).join("<br/>")}</span>` : "");
      await rafraichirTout();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

// --- Centre de synchronisation ----------------------------------------------
//
// Regroupement ergonomique demande par l'utilisateur : une presentation
// compacte commune a Stripe/Synec/OVHcloud/Gmail/Dext (nom, statut reel,
// derniere synchronisation, acces aux details), sans dupliquer les
// interfaces completes (commandes de synchronisation, parametres,
// historiques techniques) qui restent chacune dans leur propre ecran -
// un clic sur une ligne y renvoie directement. Jamais de fusion/
// modification des automatisations elles-memes : simple lecture des
// statuts deja exposes par chaque route /status existante, plus (pour
// Dext, qui n'a aucune route de statut dediee) une info minimale deja
// disponible dans les donnees des factures envoyees.

function syncRenduStatutPoint(ok, motif) {
  return ok
    ? `<span class="cab-statut-point cab-statut-validee">Connecté</span>`
    : `<span class="cab-statut-point cab-statut-a_corriger">${echapper(motif || "Non connecté")}</span>`;
}

const CIBLES_CENTRE_SYNC = {
  gmail: { onglet: "fournisseurs", elementId: "gmail-statut" },
  stripe: { onglet: "tresorerie", sousnav: "connexions", elementId: "stripe-statut" },
  synec: { onglet: "tresorerie", sousnav: "connexions", elementId: "synec-statut" },
  ovh: { onglet: "tresorerie", sousnav: "connexions", elementId: "ovh-statut" },
  dext: { onglet: "factures", sousnav: "dext", elementId: "dextenv-tbody" },
};

function syncOuvrirDetailService(service) {
  const cible = CIBLES_CENTRE_SYNC[service];
  if (!cible) return;
  basculerOnglet(cible.onglet);
  if (cible.sousnav) {
    document.querySelector(`.cab-sousnav[data-sousnav="${cible.onglet}"] .cab-segment[data-souspanneau="${cible.sousnav}"]`)?.click();
  }
  document.getElementById(cible.elementId)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
window.syncOuvrirDetailService = syncOuvrirDetailService;

async function chargerCentreSynchronisation() {
  const tbody = document.getElementById("centre-sync-tbody");
  if (!tbody) return;

  const [gmail, stripe, synec, ovh, documentsEnvoyes] = await Promise.all([
    fetch("/api/gmail/status").then((r) => r.json()).catch(() => ({ connecte: false, motif: "Indisponible" })),
    fetch("/api/stripe/status").then((r) => r.json()).catch(() => ({ connecte: false, motif: "Indisponible" })),
    fetch("/api/synec/status").then((r) => r.json()).catch(() => ({ connecte: false, motif: "Indisponible" })),
    fetch("/api/ovh/status").then((r) => r.json()).catch(() => ({ connecte: false, motif: "Indisponible" })),
    fetch("/api/documents-fournisseurs?type=facture&statutDext=envoye").then((r) => r.json()).catch(() => []),
  ]);

  const dernierEnvoiDext = documentsEnvoyes.length
    ? documentsEnvoyes.reduce((plusRecent, d) => (new Date(d.createdAt) > new Date(plusRecent.createdAt) ? d : plusRecent)).createdAt
    : null;

  const services = [
    { cle: "gmail", nom: "Gmail", connecte: gmail.connecte, motif: gmail.motif, derniereSynchro: gmail.derniereSynchro },
    { cle: "stripe", nom: "Stripe", connecte: stripe.connecte, motif: stripe.motif, derniereSynchro: stripe.derniereSynchro },
    { cle: "synec", nom: "Synec", connecte: synec.connecte, motif: synec.motif, derniereSynchro: synec.derniereSynchro },
    { cle: "ovh", nom: "OVHcloud", connecte: ovh.connecte, motif: ovh.motif, derniereSynchro: ovh.derniereSynchro },
    { cle: "dext", nom: "Dext (envoi des factures)", connecte: !!dernierEnvoiDext, motif: "Aucun envoi pour le moment", derniereSynchro: dernierEnvoiDext },
  ];

  tbody.innerHTML = services
    .map(
      (s) => `
    <tr class="cab-ligne-cliquable" onclick="syncOuvrirDetailService('${s.cle}')">
      <td>${echapper(s.nom)}</td>
      <td>${syncRenduStatutPoint(s.connecte, s.motif)}</td>
      <td>${s.derniereSynchro ? echapper(fmtDate(s.derniereSynchro)) : "—"}</td>
    </tr>`
    )
    .join("");

  const cartes = document.getElementById("centre-sync-cartes");
  if (cartes) {
    cartes.innerHTML = services
      .map((s) =>
        construireCarteLigne({
          titre: echapper(s.nom),
          metaGauche: s.derniereSynchro ? `Dernière sync. : ${echapper(fmtDate(s.derniereSynchro))}` : "Jamais synchronisé",
          statutHtml: syncRenduStatutPoint(s.connecte, s.motif),
          onclick: `syncOuvrirDetailService('${s.cle}')`,
        })
      )
      .join("");
  }
}

// --- Google Ads (import manuel, en attendant l'acces API) ------------------

async function chargerStatutGoogleAds() {
  const res = await fetch("/api/google-ads/dernier-import");
  const data = await res.json();
  const div = document.getElementById("google-ads-statut");

  div.innerHTML = data
    ? `<p class="gmail-connecte"><span class="statut-dot">Dernier import</span> — ${echapper(data.fichierNom)}<br/>Déposé le ${fmtDate(data.importeLe)} · ${data.campagnes.length} campagne(s)</p>`
    : `<p class="statut-dot off">Aucun import pour l'instant.</p>`;
}

document.getElementById("form-import-ads").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fichier = document.getElementById("fichier-import-ads").files[0];
  const resultatDiv = document.getElementById("resultat-import-ads");
  if (!fichier) return;

  const donnees = new FormData();
  donnees.append("fichier", fichier);
  resultatDiv.textContent = "Import en cours…";
  try {
    const r = await fetch("/api/google-ads/import", { method: "POST", body: donnees });
    const d = await r.json();
    if (!r.ok) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(d.erreur)}`;
      return;
    }
    resultatDiv.innerHTML = `${d.nbCampagnes} campagne(s) importée(s).`;
    e.target.reset();
    await chargerStatutGoogleAds();
  } catch (err) {
    resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
  }
});

// Propositions d'action Ads de Morgane (pause/reactivation de campagne) :
// ecran de validation dedie, distinct de la conversation (demande explicite
// de l'utilisateur - voir src/services/googleAdsActions.ts). Morgane ne
// modifie jamais une campagne directement ; elle depose une proposition ici,
// que l'utilisateur accepte ou refuse.
const LIBELLE_TYPE_PROPOSITION_ADS = {
  pause_campagne: "Mettre en pause",
  reactiver_campagne: "Réactiver",
  creer_campagne: "Nouvelle campagne",
  ajouter_mots_cles_exclus: "Mots-clés exclus",
  pause_mot_cle: "Pause mot-clé",
  reactiver_mot_cle: "Réactiver mot-clé",
  exclure_action_conversion: "Exclure du comptage",
  creer_action_conversion_site: "Nouvelle conversion web",
  modifier_budget_campagne: "Modifier le budget",
  ajouter_mots_cles_positifs: "Ajouter des mots-clés",
  ajouter_extensions_campagne: "Ajouter des extensions",
  modifier_strategie_encheres: "Changer la stratégie d'enchères",
  definir_horaires_campagne: "Programmer les horaires",
  ajouter_audiences_campagne: "Ajouter des audiences",
  ajouter_annonce_test: "Ajouter une annonce de test",
  supprimer_campagne: "Supprimer la campagne",
  ajuster_encheres_appareil: "Ajuster les enchères par appareil",
  ajouter_groupe_annonces: "Ajouter un groupe d'annonces",
};
const BADGE_STATUT_PROPOSITION_ADS = {
  en_attente: "badge-partiel",
  acceptee: "badge-partiel",
  appliquee: "badge-ok",
  refusee: "badge-doublon_fichier",
  echec: "badge-echec",
};
const LIBELLE_STATUT_PROPOSITION_ADS = {
  en_attente: "En attente",
  acceptee: "Acceptée…",
  appliquee: "Appliquée",
  refusee: "Refusée",
  echec: "Échec",
};

function rendreExtensionsPropositionAds(p) {
  const sitelinks = p.sitelinks || [];
  const callouts = p.callouts || [];
  const snippets = p.structuredSnippets || [];
  const morceaux = [];
  if (sitelinks.length > 0) {
    morceaux.push(
      `<div class="anomalie-meta"><strong>Liens d'accroche</strong> : ${sitelinks
        .map((s) => echapper(s.texte) + (s.description1 ? ` (${echapper(s.description1)} ${echapper(s.description2 || "")})` : ""))
        .join(" · ")}</div>`
    );
  }
  if (callouts.length > 0) {
    morceaux.push(`<div class="anomalie-meta"><strong>Accroches</strong> : ${callouts.map(echapper).join(" · ")}</div>`);
  }
  if (snippets.length > 0) {
    morceaux.push(
      `<div class="anomalie-meta"><strong>Extraits structurés</strong> : ${snippets
        .map((s) => `${echapper(s.header)} : ${(s.valeurs || []).map(echapper).join(", ")}`)
        .join(" · ")}</div>`
    );
  }
  return morceaux.join("\n");
}

const LIBELLE_JOUR_HORAIRE = {
  MONDAY: "Lun",
  TUESDAY: "Mar",
  WEDNESDAY: "Mer",
  THURSDAY: "Jeu",
  FRIDAY: "Ven",
  SATURDAY: "Sam",
  SUNDAY: "Dim",
};

function rendreHorairesPropositionAds(p) {
  const horaires = p.horaires || [];
  if (horaires.length === 0) return "";
  const fmt = (h, m) => `${String(h).padStart(2, "0")}h${m ? String(m).padStart(2, "0") : ""}`;
  return `<div class="anomalie-meta"><strong>Horaires de diffusion</strong> : ${horaires
    .map((h) => `${LIBELLE_JOUR_HORAIRE[h.jour] || h.jour} ${fmt(h.heureDebut, h.minuteDebut)}-${fmt(h.heureFin, h.minuteFin)}`)
    .join(" · ")}</div>`;
}

function rendreStrategieEncheresPropositionAds(p) {
  if (!p.strategieEncheres || p.strategieEncheres === "MAXIMIZE_CONVERSIONS") return "";
  const libelle = p.strategieEncheres === "TARGET_CPA" ? `CPA cible${p.cpaCibleEuros != null ? ` (${p.cpaCibleEuros} €)` : ""}` : "CPC optimisé (manuel)";
  return `<div class="anomalie-meta"><strong>Stratégie d'enchères</strong> : ${echapper(libelle)}</div>`;
}

async function accepterPropositionAds(id, bouton) {
  bouton.disabled = true;
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/google-ads/propositions/${id}/accepter`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec de l'acceptation.");
    await chargerPropositionsAds();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.accepterPropositionAds = accepterPropositionAds;

async function refuserPropositionAds(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/google-ads/propositions/${id}/refuser`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec du refus.");
    await chargerPropositionsAds();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.refuserPropositionAds = refuserPropositionAds;

async function chargerPropositionsAds() {
  const liste = document.getElementById("liste-propositions-ads");
  if (!liste) return;
  const res = await fetch("/api/google-ads/propositions");
  const propositions = await res.json();

  if (propositions.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune proposition pour le moment.</p>`;
    return;
  }

  liste.innerHTML = propositions
    .map((p) => {
      const badge = BADGE_STATUT_PROPOSITION_ADS[p.statut] || "badge-doublon_fichier";
      const libelleStatut = LIBELLE_STATUT_PROPOSITION_ADS[p.statut] || p.statut;
      const actions =
        p.statut === "en_attente"
          ? `<div class="relance-actions">
               <button type="button" onclick="accepterPropositionAds('${p.id}', this)">Accepter</button>
               <button type="button" class="ghost" onclick="refuserPropositionAds('${p.id}', this)">Refuser</button>
             </div>`
          : "";
      const detailsCreation =
        p.type === "creer_campagne"
          ? `<div class="anomalie-meta">Budget : ${p.budgetQuotidien != null ? p.budgetQuotidien.toLocaleString("fr-FR", { minimumFractionDigits: 2 }) + " €/jour" : "—"} · URL : ${echapper(p.urlFinale || "—")}</div>
             <div class="anomalie-meta"><strong>Titres</strong> : ${(p.titres || []).map(echapper).join(" · ")}</div>
             <div class="anomalie-meta"><strong>Descriptions</strong> : ${(p.descriptions || []).map(echapper).join(" · ")}</div>
             <div class="anomalie-meta"><strong>Mots-clés</strong> : ${(p.motsCles || []).map(echapper).join(", ") || "—"}${p.typeCorrespondance ? ` (${echapper(p.typeCorrespondance)})` : ""}</div>
             ${(p.motsClesExclus || []).length > 0 ? `<div class="anomalie-meta"><strong>Mots-clés exclus</strong> : ${p.motsClesExclus.map(echapper).join(", ")}</div>` : ""}
             ${(p.ciblesGeographiques || []).length > 0 ? `<div class="anomalie-meta"><strong>Ciblage géographique</strong> : ${p.ciblesGeographiques.map(echapper).join(", ")}</div>` : ""}
             ${p.numeroTelephone ? `<div class="anomalie-meta"><strong>Extension d'appel</strong> : ${echapper(p.numeroTelephone)}, créée avec la campagne</div>` : ""}
             ${rendreExtensionsPropositionAds(p)}
             ${rendreStrategieEncheresPropositionAds(p)}
             ${rendreHorairesPropositionAds(p)}
             ${(p.audiences || []).length > 0 ? `<div class="anomalie-meta"><strong>Audiences (observation)</strong> : ${p.audiences.map(echapper).join(", ")}</div>` : ""}
             <div class="anomalie-meta">Sera créée <strong>en pause</strong> : aucune dépense tant que tu ne l'actives pas toi-même dans Google Ads.</div>`
          : p.type === "ajouter_mots_cles_exclus"
            ? `<div class="anomalie-meta"><strong>Mots-clés exclus à ajouter</strong> : ${(p.motsClesExclus || []).map(echapper).join(", ") || "—"}</div>`
            : p.type === "pause_mot_cle" || p.type === "reactiver_mot_cle"
              ? `<div class="anomalie-meta"><strong>Mot-clé</strong> : ${echapper(p.motCleTexte || "—")}</div>`
              : p.type === "exclure_action_conversion"
                ? `<div class="anomalie-meta">Cette action de conversion ne comptera plus dans les conversions (elle n'est pas supprimée).</div>`
                : p.type === "creer_action_conversion_site"
                  ? `<div class="anomalie-meta">Type : ${p.typeConversionSite === "CLICK_TO_CALL" ? "Clic sur le numéro de téléphone" : "Envoi de formulaire"}. Une fois acceptée, demande le code à coller sur le site directement à Morgane.</div>`
                  : p.type === "modifier_budget_campagne"
                    ? `<div class="anomalie-meta"><strong>Nouveau budget</strong> : ${p.budgetQuotidien != null ? p.budgetQuotidien.toLocaleString("fr-FR", { minimumFractionDigits: 2 }) + " €/jour" : "—"}</div>`
                    : p.type === "ajouter_mots_cles_positifs"
                      ? `<div class="anomalie-meta"><strong>Mots-clés à ajouter</strong> : ${(p.motsCles || []).map(echapper).join(", ") || "—"}${p.typeCorrespondance ? ` (${echapper(p.typeCorrespondance)})` : ""}</div>`
                      : p.type === "ajouter_extensions_campagne"
                        ? rendreExtensionsPropositionAds(p)
                        : p.type === "modifier_strategie_encheres"
                          ? `<div class="anomalie-meta"><strong>Nouvelle stratégie</strong> : ${p.strategieEncheres === "TARGET_CPA" ? `CPA cible (${p.cpaCibleEuros} €)` : p.strategieEncheres === "MANUAL_CPC" ? "CPC optimisé (manuel)" : "Maximiser les conversions"}</div>`
                          : p.type === "definir_horaires_campagne"
                            ? rendreHorairesPropositionAds(p)
                            : p.type === "ajouter_audiences_campagne"
                              ? `<div class="anomalie-meta"><strong>Audiences (observation)</strong> : ${(p.audiences || []).map(echapper).join(", ") || "—"}</div>`
                              : p.type === "ajouter_annonce_test"
                                ? `<div class="anomalie-meta">Groupe ${echapper(p.groupeId || "—")}</div>
                                   <div class="anomalie-meta"><strong>Titres</strong> : ${(p.titres || []).map(echapper).join(" · ")}</div>
                                   <div class="anomalie-meta"><strong>Descriptions</strong> : ${(p.descriptions || []).map(echapper).join(" · ")}</div>
                                   <div class="anomalie-meta">Sera créée <strong>en pause</strong> : à activer toi-même pour démarrer la comparaison.</div>`
                                : p.type === "supprimer_campagne"
                                  ? `<div class="anomalie-meta" style="color:var(--critical)"><strong>Action définitive</strong> : la campagne ne pourra plus être réactivée ni modifiée après suppression.</div>`
                                  : p.type === "ajuster_encheres_appareil"
                                    ? `<div class="anomalie-meta"><strong>Ajustements</strong> : ${((p.ajustementsAppareil || [])).map((a) => `${echapper(a.appareil)} ${a.pourcentage > 0 ? "+" : ""}${a.pourcentage}%`).join(", ") || "—"}</div>`
                                    : p.type === "ajouter_groupe_annonces"
                                      ? `<div class="anomalie-meta"><strong>Nouveau groupe</strong> : ${echapper(p.nomGroupe || "—")} · URL : ${echapper(p.urlFinale || "—")}</div>
                                         <div class="anomalie-meta"><strong>Titres</strong> : ${(p.titres || []).map(echapper).join(" · ")}</div>
                                         <div class="anomalie-meta"><strong>Descriptions</strong> : ${(p.descriptions || []).map(echapper).join(" · ")}</div>
                                         <div class="anomalie-meta"><strong>Mots-clés</strong> : ${(p.motsCles || []).map(echapper).join(", ") || "—"}${p.typeCorrespondance ? ` (${echapper(p.typeCorrespondance)})` : ""}</div>
                                         <div class="anomalie-meta">Annonce créée <strong>en pause</strong> : à activer toi-même, même si la campagne est déjà active.</div>`
                                      : "";
      return `
    <div class="decision-carte">
      <div class="relance-entete">
        <span class="badge badge-palier-neutre">${echapper(LIBELLE_TYPE_PROPOSITION_ADS[p.type] || p.type)}</span>
        <span class="relance-retard">${echapper(p.campagneNom)}</span>
        <span class="badge ${badge}">${echapper(libelleStatut)}</span>
      </div>
      ${rendreJustification(p.justification)}
      ${detailsCreation}
      <div class="anomalie-meta">Déposée le ${fmtDate(p.creeLe)}${p.decideLe ? ` · décidée le ${fmtDate(p.decideLe)}` : ""}</div>
      ${p.erreur ? `<div class="anomalie-meta" style="color:var(--critical)">${echapper(p.erreur)}</div>` : ""}
      ${actions}
    </div>`;
    })
    .join("");
}

// Module Reseaux sociaux (Facebook/Instagram), phase fondations : connexion
// Meta + publication manuelle apres validation. Meme principe que les
// propositions Ads (statuts en_attente/acceptee/appliquee/refusee/echec),
// on reutilise donc les memes libelles/badges.
async function chargerStatutReseauxSociaux() {
  const div = document.getElementById("reseaux-sociaux-statut");
  if (!div) return;
  const res = await fetch("/api/reseaux-sociaux/connexion");
  const data = await res.json();
  div.innerHTML = data.connecte
    ? `<p class="gmail-connecte"><span class="statut-dot">Connecté</span> — Page « ${echapper(data.pageNom)} »${data.instagramUsername ? ` · Instagram @${echapper(data.instagramUsername)}` : " · Instagram non lié"}</p>`
    : `<p class="statut-dot off">Non connecté. <a href="/auth/meta">Connecter Facebook/Instagram →</a></p>`;
}

// Phase fondations (lecture seule) : confirme seulement que la connexion
// Google (meme compte que Gmail/Ads, nouveau scope business.manage) donne
// bien acces a au moins une fiche. Deux conditions independantes du scope
// peuvent faire echouer cet appel meme avec une connexion Google active :
// l'acces API Business Profile pas encore approuve par Google, et/ou la
// fiche pas encore rattachee (gestionnaire/proprietaire) au compte connecte
// - voir googleBusinessProfile.ts, message d'erreur affiche tel quel.
async function chargerStatutGoogleBusiness() {
  const div = document.getElementById("google-business-statut");
  if (!div) return;
  try {
    const res = await fetch("/api/google-business/connexion");
    const data = await res.json();
    if (data.connecte) {
      const noms = (data.comptes || []).map((c) => c.nomAffiche || c.nom).join(", ") || "aucun compte visible";
      div.innerHTML = `<p class="gmail-connecte"><span class="statut-dot">Connecté</span> — ${echapper(noms)}</p>`;
    } else {
      div.innerHTML = `<p class="statut-dot off">Non disponible : ${echapper(data.erreur || "connexion non etablie")}</p>`;
    }
  } catch (err) {
    div.innerHTML = `<p class="statut-dot off">Erreur : ${echapper(err.message)}</p>`;
  }
}

let cheminMediaReseauxSociaux = null;

const champFichierReseauxSociaux = document.getElementById("fichier-media-reseaux-sociaux");
if (champFichierReseauxSociaux) {
  champFichierReseauxSociaux.addEventListener("change", async () => {
    const apercu = document.getElementById("apercu-media-reseaux-sociaux");
    const fichier = champFichierReseauxSociaux.files[0];
    cheminMediaReseauxSociaux = null;
    if (!fichier) {
      apercu.innerHTML = "";
      return;
    }
    apercu.textContent = "Envoi de la photo…";
    const donnees = new FormData();
    donnees.append("fichier", fichier);
    try {
      const r = await fetch("/api/reseaux-sociaux/media", { method: "POST", body: donnees });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur || "Échec de l'envoi de la photo.");
      cheminMediaReseauxSociaux = d.chemin;
      apercu.innerHTML = `<img src="/${echapper(d.chemin)}" alt="Aperçu" style="max-width:220px;max-height:220px;border-radius:8px;margin-top:6px" />`;
    } catch (err) {
      apercu.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

const formPublicationReseauxSociaux = document.getElementById("form-publication-reseaux-sociaux");
if (formPublicationReseauxSociaux) {
  formPublicationReseauxSociaux.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultatDiv = document.getElementById("resultat-publication-reseaux-sociaux");
    const texte = document.getElementById("texte-publication-reseaux-sociaux").value.trim();
    const plateformes = [];
    if (document.getElementById("plateforme-facebook").checked) plateformes.push("FACEBOOK");
    if (document.getElementById("plateforme-instagram").checked) plateformes.push("INSTAGRAM");

    if (!texte) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> Le texte de la publication est requis.`;
      return;
    }
    if (plateformes.length === 0) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> Choisis au moins une plateforme.`;
      return;
    }

    resultatDiv.textContent = "Dépôt de la proposition…";
    try {
      const r = await fetch("/api/reseaux-sociaux/propositions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plateformes,
          texte,
          cheminMedia: cheminMediaReseauxSociaux || undefined,
          justification: "Publication proposée depuis l'onglet Réseaux sociaux.",
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur || "Échec du dépôt de la proposition.");
      resultatDiv.innerHTML = `Proposition déposée — à accepter ci-dessous pour publier.`;
      formPublicationReseauxSociaux.reset();
      document.getElementById("apercu-media-reseaux-sociaux").innerHTML = "";
      document.getElementById("plateforme-facebook").checked = true;
      cheminMediaReseauxSociaux = null;
      await chargerPropositionsReseauxSociaux();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

async function accepterPropositionReseauxSociaux(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/reseaux-sociaux/propositions/${id}/accepter`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec de l'acceptation.");
    await chargerPropositionsReseauxSociaux();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.accepterPropositionReseauxSociaux = accepterPropositionReseauxSociaux;

async function refuserPropositionReseauxSociaux(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/reseaux-sociaux/propositions/${id}/refuser`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec du refus.");
    await chargerPropositionsReseauxSociaux();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.refuserPropositionReseauxSociaux = refuserPropositionReseauxSociaux;

const LIBELLE_PLATEFORME_RESEAUX_SOCIAUX = { FACEBOOK: "Facebook", INSTAGRAM: "Instagram" };

async function chargerPropositionsReseauxSociaux() {
  const liste = document.getElementById("liste-propositions-reseaux-sociaux");
  if (!liste) return;
  const res = await fetch("/api/reseaux-sociaux/propositions");
  const propositions = await res.json();

  if (propositions.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune proposition pour le moment.</p>`;
    return;
  }

  liste.innerHTML = propositions
    .map((p) => {
      const badge = BADGE_STATUT_PROPOSITION_ADS[p.statut] || "badge-doublon_fichier";
      const libelleStatut = LIBELLE_STATUT_PROPOSITION_ADS[p.statut] || p.statut;
      const actions =
        p.statut === "en_attente"
          ? `<div class="relance-actions">
               <button type="button" onclick="accepterPropositionReseauxSociaux('${p.id}', this)">Accepter</button>
               <button type="button" class="ghost" onclick="refuserPropositionReseauxSociaux('${p.id}', this)">Refuser</button>
             </div>`
          : "";
      return `
    <div class="decision-carte">
      <div class="relance-entete">
        <span class="badge badge-palier-neutre">${(p.plateformes || []).map((pf) => echapper(LIBELLE_PLATEFORME_RESEAUX_SOCIAUX[pf] || pf)).join(" + ")}</span>
        <span class="badge ${badge}">${echapper(libelleStatut)}</span>
      </div>
      <div class="anomalie-meta">${echapper(p.texte)}</div>
      ${p.cheminMedia ? `<img src="/${echapper(p.cheminMedia)}" alt="Photo" style="max-width:160px;max-height:160px;border-radius:8px;margin:6px 0" />` : ""}
      ${rendreJustification(p.justification)}
      <div class="anomalie-meta">Déposée le ${fmtDate(p.creeLe)}${p.decideLe ? ` · décidée le ${fmtDate(p.decideLe)}` : ""}</div>
      ${p.erreur ? `<div class="anomalie-meta" style="color:var(--critical)">${echapper(p.erreur)}</div>` : ""}
      ${actions}
    </div>`;
    })
    .join("");
}

// Module PagesJaunes/Solocal Manager, mode "assiste" DEFINITIF (pas une
// phase transitoire) : Solocal Manager n'a pas d'API et son SSO bloque les
// navigateurs automatises (verifie en conditions reelles, Cloudflare) - il
// n'y a donc ici ni "appliquee" ni "echec" comme pour Reseaux sociaux, mais
// un statut "publiee" marque par l'utilisateur lui-meme une fois l'actualite
// collee a la main dans Solocal Manager.
const BADGE_STATUT_PAGESJAUNES = {
  en_attente: "badge-partiel",
  acceptee: "badge-partiel",
  publiee: "badge-ok",
  refusee: "badge-doublon_fichier",
};
const LIBELLE_STATUT_PAGESJAUNES = {
  en_attente: "En attente",
  acceptee: "Acceptée — à coller dans Solocal Manager",
  publiee: "Publiée",
  refusee: "Refusée",
};

let cheminMediaPagesJaunes = null;

const champFichierPagesJaunes = document.getElementById("fichier-media-pagesjaunes");
if (champFichierPagesJaunes) {
  champFichierPagesJaunes.addEventListener("change", async () => {
    const apercu = document.getElementById("apercu-media-pagesjaunes");
    const fichier = champFichierPagesJaunes.files[0];
    cheminMediaPagesJaunes = null;
    if (!fichier) {
      apercu.innerHTML = "";
      return;
    }
    apercu.textContent = "Envoi de la photo…";
    const donnees = new FormData();
    donnees.append("fichier", fichier);
    try {
      const r = await fetch("/api/reseaux-sociaux/media", { method: "POST", body: donnees });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur || "Échec de l'envoi de la photo.");
      cheminMediaPagesJaunes = d.chemin;
      apercu.innerHTML = `<img src="/${echapper(d.chemin)}" alt="Aperçu" style="max-width:220px;max-height:220px;border-radius:8px;margin-top:6px" />`;
    } catch (err) {
      apercu.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

const boutonGenererPhotoPagesJaunes = document.getElementById("bouton-generer-photo-pagesjaunes");
if (boutonGenererPhotoPagesJaunes) {
  boutonGenererPhotoPagesJaunes.addEventListener("click", async () => {
    const description = document.getElementById("description-photo-ia-pagesjaunes").value.trim();
    const apercu = document.getElementById("apercu-media-pagesjaunes");
    if (!description) {
      apercu.innerHTML = `<span class="badge badge-echec">Erreur</span> Décris l'image souhaitée d'abord.`;
      return;
    }
    boutonGenererPhotoPagesJaunes.disabled = true;
    apercu.textContent = "Génération de l'image en cours…";
    try {
      const r = await fetch("/api/pagesjaunes/generer-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur || "Échec de la génération.");
      cheminMediaPagesJaunes = d.chemin;
      apercu.innerHTML = `<img src="/${echapper(d.chemin)}" alt="Aperçu" style="max-width:220px;max-height:220px;border-radius:8px;margin-top:6px" /><div class="anomalie-meta">Image générée par IA — ne représente pas un vrai chantier.</div>`;
    } catch (err) {
      apercu.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    } finally {
      boutonGenererPhotoPagesJaunes.disabled = false;
    }
  });
}

const formActualitePagesJaunes = document.getElementById("form-actualite-pagesjaunes");
if (formActualitePagesJaunes) {
  formActualitePagesJaunes.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultatDiv = document.getElementById("resultat-actualite-pagesjaunes");
    const texte = document.getElementById("texte-actualite-pagesjaunes").value.trim();

    if (!texte) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> Le texte de l'actualité est requis.`;
      return;
    }

    resultatDiv.textContent = "Dépôt de la proposition…";
    try {
      const r = await fetch("/api/pagesjaunes/propositions/actualite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          texte,
          cheminMedia: cheminMediaPagesJaunes || undefined,
          justification: "Actualité proposée depuis l'onglet PagesJaunes.",
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur || "Échec du dépôt de la proposition.");
      resultatDiv.innerHTML = `Proposition déposée — à accepter ci-dessous.`;
      formActualitePagesJaunes.reset();
      document.getElementById("apercu-media-pagesjaunes").innerHTML = "";
      cheminMediaPagesJaunes = null;
      await chargerPropositionsPagesJaunes();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

async function accepterPropositionPagesJaunes(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/pagesjaunes/propositions/${id}/accepter`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec de l'acceptation.");
    await chargerPropositionsPagesJaunes();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.accepterPropositionPagesJaunes = accepterPropositionPagesJaunes;

async function refuserPropositionPagesJaunes(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/pagesjaunes/propositions/${id}/refuser`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec du refus.");
    await chargerPropositionsPagesJaunes();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.refuserPropositionPagesJaunes = refuserPropositionPagesJaunes;

async function marquerPublieePropositionPagesJaunes(id, bouton) {
  const groupe = bouton.closest(".relance-actions");
  if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = true));
  bouton.textContent = "…";
  try {
    const r = await fetch(`/api/pagesjaunes/propositions/${id}/marquer-publiee`, { method: "POST" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erreur || "Échec de la mise à jour.");
    await chargerPropositionsPagesJaunes();
  } catch (err) {
    if (groupe) groupe.querySelectorAll("button").forEach((b) => (b.disabled = false));
    alert(err.message);
  }
}
window.marquerPublieePropositionPagesJaunes = marquerPublieePropositionPagesJaunes;

const LIBELLE_TYPE_PAGESJAUNES = { actualite: "Actualité/offre", info_fiche: "Fiche établissement", reponse_avis: "Réponse à un avis" };
const LIBELLE_CHAMP_FICHE_PAGESJAUNES = { description: "Description de l'activité", services: "Services proposés", horaires: "Horaires", autre: "Autre info" };

function rendreContenuPropositionPagesJaunes(p) {
  if (p.type === "info_fiche") {
    return `<div class="anomalie-meta"><strong>${echapper(LIBELLE_CHAMP_FICHE_PAGESJAUNES[p.champFiche] || p.champFiche)}</strong></div><div class="anomalie-meta">${echapper(p.texte)}</div>`;
  }
  if (p.type === "reponse_avis") {
    return `
      <div class="anomalie-meta">Avis${p.avisClientNom ? ` de ${echapper(p.avisClientNom)}` : ""}${p.avisNote ? ` (${p.avisNote}/5)` : ""} : « ${echapper(p.avisTexte)} »</div>
      <div class="anomalie-meta"><strong>Réponse proposée :</strong> ${echapper(p.texte)}</div>`;
  }
  const estVideo = (p.cheminMedia || "").toLowerCase().endsWith(".mp4");
  return `
    <div class="anomalie-meta">${echapper(p.texte)}</div>
    ${
      p.cheminMedia
        ? estVideo
          ? `<video src="/${echapper(p.cheminMedia)}" controls style="max-width:220px;max-height:220px;border-radius:8px;margin:6px 0" ></video>`
          : `<img src="/${echapper(p.cheminMedia)}" alt="Photo" style="max-width:160px;max-height:160px;border-radius:8px;margin:6px 0" />`
        : ""
    }`;
}

async function chargerPropositionsPagesJaunes() {
  const liste = document.getElementById("liste-propositions-pagesjaunes");
  if (!liste) return;
  const res = await fetch("/api/pagesjaunes/propositions");
  const propositions = await res.json();

  if (propositions.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune proposition PagesJaunes pour le moment.</p>`;
    return;
  }

  const nbActualitesPublieesCeMois = propositions.filter(
    (p) => p.type === "actualite" && p.statut === "publiee" && p.publieeLe && new Date(p.publieeLe).getMonth() === new Date().getMonth() && new Date(p.publieeLe).getFullYear() === new Date().getFullYear()
  ).length;

  liste.innerHTML =
    `<p class="anomalie-meta">${nbActualitesPublieesCeMois} actualité(s)/offre(s) publiée(s) ce mois-ci (objectif Solocal : au moins 4).</p>` +
    propositions
      .map((p) => {
        const badge = BADGE_STATUT_PAGESJAUNES[p.statut] || "badge-doublon_fichier";
        const libelleStatut = LIBELLE_STATUT_PAGESJAUNES[p.statut] || p.statut;
        const actions =
          p.statut === "en_attente"
            ? `<div class="relance-actions">
                 <button type="button" onclick="accepterPropositionPagesJaunes('${p.id}', this)">Accepter</button>
                 <button type="button" class="ghost" onclick="refuserPropositionPagesJaunes('${p.id}', this)">Refuser</button>
               </div>`
            : p.statut === "acceptee"
              ? `<div class="relance-actions">
                   <button type="button" onclick="marquerPublieePropositionPagesJaunes('${p.id}', this)">Marquer publiée</button>
                 </div>`
              : "";
        return `
      <div class="decision-carte">
        <div class="relance-entete">
          <span class="badge badge-palier-neutre">${echapper(LIBELLE_TYPE_PAGESJAUNES[p.type] || p.type)}</span>
          <span class="badge ${badge}">${echapper(libelleStatut)}</span>
        </div>
        ${rendreContenuPropositionPagesJaunes(p)}
        ${rendreJustification(p.justification)}
        <div class="anomalie-meta">Déposée le ${fmtDate(p.creeLe)}${p.decideLe ? ` · décidée le ${fmtDate(p.decideLe)}` : ""}${p.publieeLe ? ` · publiée le ${fmtDate(p.publieeLe)}` : ""}</div>
        ${actions}
      </div>`;
      })
      .join("");
}

// Liste individuelle des paiements Stripe deja captes : jusqu'ici seuls des
// compteurs agreges apparaissaient au moment d'un clic sur "Synchroniser
// maintenant", sans aucune trace consultable ensuite - impossible de
// verifier si un paiement precis a bien ete recu ou non (signale par
// l'utilisateur en production). Important : cette synchronisation ne
// decouvre un paiement qu'A TRAVERS le payout qui le contient (voir
// stripeSync.ts) - un paiement recu chez Stripe mais pas encore reverse sur
// le compte bancaire (delai habituel de quelques jours) n'apparait donc PAS
// encore ici, meme s'il est deja visible dans le tableau de bord Stripe.
// C'est un delai normal du fonctionnement de Stripe, pas un bug de cette
// synchronisation ni une raison pour laquelle une facture resterait impayee
// dans l'application (ce statut vient exclusivement de l'export Synec).
// Libelle du moyen de paiement Stripe (section tresorerie, demande
// explicite de l'utilisateur de distinguer Tap to Pay/terminal des
// paiements par carte en ligne). "card_present" couvre aussi bien le
// lecteur de carte physique que l'app Tap to Pay sur mobile cote Stripe,
// les deux etant pour l'atelier un encaissement en face a face.
const LIBELLE_MOYEN_PAIEMENT = {
  card_present: "Tap to Pay / terminal",
  card: "Carte en ligne",
};

// Periode (champs #paiements-stripe-depuis/#paiements-stripe-jusqua, demande
// explicite de l'utilisateur de pouvoir filtrer/exporter sur une plage de
// dates precise plutot que seulement les 100 paiements les plus recents).
// Construit la query string partagee par la liste et par le lien d'export
// PDF, et met ce dernier a jour a chaque chargement pour qu'il reflete
// toujours la periode actuellement affichee a l'ecran.
function querystringPeriodePaiementsStripe() {
  const depuis = document.getElementById("paiements-stripe-depuis")?.value || "";
  const jusqua = document.getElementById("paiements-stripe-jusqua")?.value || "";
  const params = new URLSearchParams();
  if (depuis) params.set("depuis", depuis);
  if (jusqua) params.set("jusqua", jusqua);
  return params.toString();
}

async function chargerPaiementsStripe() {
  const conteneur = document.getElementById("liste-paiements-stripe");
  if (!conteneur) return;
  const qs = querystringPeriodePaiementsStripe();
  const lienExport = document.getElementById("lien-export-paiements-stripe");
  if (lienExport) lienExport.href = `/api/stripe/paiements/export-pdf${qs ? `?${qs}` : ""}`;
  try {
    const res = await fetch(`/api/stripe/paiements${qs ? `?${qs}` : ""}`);
    const paiements = await res.json();
    conteneur.innerHTML =
      paiements
        .map(
          (p) => `
      <div class="fournisseur-document-ligne">
        <span class="anomalie-meta">${fmtDate(p.date)}</span>
        <span>${fmtMontant(p.net)}</span>
        <span class="badge badge-palier-neutre">${echapper(LIBELLE_MOYEN_PAIEMENT[p.moyenPaiement] || p.moyenPaiement || "Moyen inconnu")}</span>
        ${p.facture ? `<span class="badge badge-ok">${echapper(p.facture.clientNom)} · ${echapper(p.facture.reference)}</span>` : ""}
        ${p.description ? `<span class="anomalie-meta">${echapper(p.description)}</span>` : ""}
      </div>`
        )
        .join("") ||
      `<p class="aide-inline">Aucun paiement capté pour le moment (un paiement tout juste reçu chez Stripe n'apparaît ici qu'une fois inclus dans un virement vers la banque, généralement sous quelques jours).</p>`;
  } catch (err) {
    conteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  }
}

// --- Apercu d'un document -------------------------------------------------
//
// Historique : cinq tentatives successives de previsualisation ont chacune
// echoue sur l'appareil de l'utilisateur (iPhone/Safari) : modale avec
// iframe/img sur blob URL, window.open apres fetch, window.open isole dans
// une fonction non-async, un lien direct <a target="_blank"> (nouvel
// onglet qui restait blanc, cause identifiee ensuite : X-Frame-Options
// DENY empechait tout cadrage), puis une iframe integree sur la page une
// fois X-Frame-Options corrige en SAMEORIGIN - qui s'est ouverte
// correctement (bouton Fermer/Telecharger visibles) mais dont le contenu
// restait vide : limite connue et documentee de Safari iOS, qui ne rend
// pas toujours un PDF de facon fiable a l'interieur d'une iframe, meme sur
// une URL reseau reelle (pas seulement un blob).
//
// Seul mecanisme non encore essaye : une navigation NORMALE, dans le MEME
// onglet (ni nouvel onglet, ni cadre). C'est le cas le mieux supporte par
// Safari pour afficher un PDF nativement (zoom, recherche, bouton
// telecharger integres) - au prix de devoir utiliser le bouton "Retour"
// du navigateur pour revenir au tableau de bord, contrepartie assumee
// apres cinq echecs des approches plus "integrees".
function voirDocument(url) {
  window.location.href = url;
}
window.voirDocument = voirDocument;

// --- Visualiseur en page (Comptabilite uniquement) -------------------------
//
// Contrairement a voirDocument ci-dessus (navigation pleine page, conservee
// telle quelle pour les autres modules), le module Comptabilite demande
// explicitement de pouvoir visualiser chaque facture SANS quitter
// l'application - une simple modale suffit ici car /api/archives-comptables
// deja en Content-Disposition: inline (voir archiveComptableRoutes.ts) rend
// un PDF nativement dans une iframe.
function ouvrirApercuDocument(url, mimeType, nomFichier) {
  const modal = document.getElementById("archive-v2-modal");
  const corps = document.getElementById("archive-v2-modal-corps");
  if (!modal || !corps) return voirDocument(url);
  if (mimeType === "application/pdf") {
    afficherPdfDansConteneur(corps, url, nomFichier);
  } else {
    corps.innerHTML = `<img src="${echapper(url)}" alt="Aperçu du document" />`;
  }
  modal.hidden = false;
}
window.ouvrirApercuDocument = ouvrirApercuDocument;

function fermerApercuDocument() {
  const modal = document.getElementById("archive-v2-modal");
  const corps = document.getElementById("archive-v2-modal-corps");
  if (!modal) return;
  modal.hidden = true;
  if (corps) corps.innerHTML = "";
}
window.fermerApercuDocument = fermerApercuDocument;

(function initialiserApercuDocumentModal() {
  const modal = document.getElementById("archive-v2-modal");
  if (!modal) return;
  document.getElementById("archive-v2-modal-fermer")?.addEventListener("click", fermerApercuDocument);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) fermerApercuDocument();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) fermerApercuDocument();
  });
})();

// --- Anomalies : liste de cartes avec selection multiple -------------------

async function ignorerAnomalie(id) {
  await fetch(`/api/anomalies/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ statut: "ignoree" }),
  });
  await Promise.all([chargerAnomalies(), chargerCockpit()]);
}
window.ignorerAnomalie = ignorerAnomalie;

async function classerAnomalieFacture(id, bouton) {
  bouton.disabled = true;
  bouton.textContent = "Classement…";
  try {
    const res = await fetch(`/api/anomalies/${id}/classer-facture`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Classement impossible.");
    }
    await Promise.all([chargerAnomalies(), chargerCockpit(), chargerFacturesFournisseurs()]);
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = "Classer en facture";
    alert(err.message);
  }
}
window.classerAnomalieFacture = classerAnomalieFacture;

function majBarreSelection() {
  const cases = [...document.querySelectorAll(".case-anomalie")];
  const cochees = cases.filter((c) => c.checked);
  const barre = document.getElementById("barre-actions-anomalies");
  const compte = document.getElementById("compte-selection");
  const btnIgnorer = document.getElementById("btn-ignorer-selection");
  const toutSelectionner = document.getElementById("case-tout-selectionner");

  barre.hidden = cases.length === 0;
  compte.textContent = cochees.length > 0 ? `${cochees.length} sélectionnée(s)` : "";
  btnIgnorer.disabled = cochees.length === 0;
  if (cases.length > 0) {
    toutSelectionner.checked = cochees.length === cases.length;
    toutSelectionner.indeterminate = cochees.length > 0 && cochees.length < cases.length;
  }
}

async function chargerAnomalies() {
  const res = await fetch("/api/anomalies?statut=a_valider");
  const anomalies = await res.json();
  const liste = document.getElementById("liste-anomalies");

  const compte = document.getElementById("anomalies-compte");
  if (compte) compte.textContent = `${anomalies.length} anomalie(s) à valider`;

  if (anomalies.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune anomalie en attente.</p>`;
    document.getElementById("barre-actions-anomalies").hidden = true;
    etatIndicateurs.anomalies = 0;
    mettreAJourBadges();
    return;
  }

  liste.innerHTML = anomalies
    .map((a) => {
      let preuves = {};
      try { preuves = JSON.parse(a.preuves || "{}"); } catch (e) { /* ignore */ }
      const detail = preuves.fichier ? `${echapper(preuves.fichier)}` : echapper(a.type);
      const expediteur = preuves.expediteur ? ` — ${echapper(preuves.expediteur)}` : "";
      return `
    <div class="anomalie-carte">
      <input type="checkbox" class="case-anomalie" data-id="${a.id}" />
      <div class="anomalie-corps">
        <div class="anomalie-fichier">${detail}</div>
        <div class="anomalie-meta">${fmtDate(a.createdAt)}${expediteur}</div>
      </div>
      <div class="anomalie-actions">
        <button type="button" class="ghost bouton-lien" onclick="voirDocument('/api/anomalies/${a.id}/document')">Voir</button>
        <button type="button" class="ghost" onclick="classerAnomalieFacture('${a.id}', this)">Classer en facture</button>
        <button type="button" class="ghost" onclick="ignorerAnomalie('${a.id}')">Ignorer</button>
      </div>
    </div>`;
    })
    .join("");

  document.querySelectorAll(".case-anomalie").forEach((c) => c.addEventListener("change", majBarreSelection));
  majBarreSelection();
  etatIndicateurs.anomalies = anomalies.length;
  mettreAJourBadges();
}

document.getElementById("case-tout-selectionner").addEventListener("change", (e) => {
  document.querySelectorAll(".case-anomalie").forEach((c) => (c.checked = e.target.checked));
  majBarreSelection();
});

document.getElementById("btn-ignorer-selection").addEventListener("click", async () => {
  const ids = [...document.querySelectorAll(".case-anomalie")].filter((c) => c.checked).map((c) => c.dataset.id);
  if (ids.length === 0) return;
  await fetch("/api/anomalies/ignorer-en-masse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  await Promise.all([chargerAnomalies(), chargerCockpit()]);
});

// --- Memoire de Morgane (decisions) ------------------------------------------

const LIBELLE_TYPE_DECISION = {
  delai_accorde: "Délai accordé",
  exception: "Exception",
  financement_oney: "Financement Oney",
  correction: "Correction",
};

async function terminerDecision(id, bouton) {
  bouton.disabled = true;
  bouton.textContent = "…";
  try {
    await fetch(`/api/decisions/${id}/terminer`, { method: "PATCH" });
    await chargerDecisions();
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = "Terminer";
    alert(err.message);
  }
}
window.terminerDecision = terminerDecision;

async function chargerDecisions() {
  const res = await fetch("/api/decisions");
  const decisions = await res.json();
  const liste = document.getElementById("liste-decisions");

  if (decisions.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune décision active pour le moment.</p>`;
    return;
  }

  liste.innerHTML = decisions
    .map(
      (d) => `
    <div class="decision-carte">
      <div class="relance-entete">
        <span class="badge badge-palier-neutre">${echapper(LIBELLE_TYPE_DECISION[d.type] || d.type)}</span>
        ${d.objetType ? `<span class="relance-retard">${echapper(d.objetType)}${d.objetId ? " · " + echapper(d.objetId) : ""}</span>` : ""}
      </div>
      <div class="anomalie-meta">${echapper(d.motif || "")}</div>
      <div class="anomalie-meta">Depuis le ${fmtDate(d.dateDebut)}${d.dateFin ? ` · jusqu'au ${fmtDate(d.dateFin)}` : ""}${d.auteur ? ` · ${echapper(d.auteur)}` : ""}</div>
      <div class="relance-actions">
        <button type="button" class="ghost" onclick="terminerDecision('${d.id}', this)">Terminer</button>
      </div>
    </div>`
    )
    .join("");
}

// Morgane (assistante IA) : deplacee dans morgane.js (bulle flottante
// injectee sur chaque page, plus seulement sur ce tableau de bord) -
// rafraichirTout() reste exposee plus bas pour que ce script la detecte
// (window.rafraichirTout) apres une action deleguee a Morgane.

// --- Factures fournisseurs recues, pas encore envoyees a Dext -------------
//
// Une facture correctement reconnue par la classification (type "facture")
// mais dont le transfert automatique est en pause (DEXT_AUTO_FORWARD=false,
// cas standard : etiquetee dans Gmail pour un envoi manuel groupe en fin de
// mois) n'apparaissait auparavant nulle part dans l'interface — ni dans les
// anomalies (elle est reconnue, pas ambigue), ni ailleurs qu'un chiffre sur
// la fiche du fournisseur concerne, invisible en pratique. Signale par
// l'utilisateur : une facture bien recue par e-mail, introuvable "dans les
// factures". Cette section la rend visible individuellement, avec un envoi
// manuel immediat en plus de l'attente de fin de mois.

// --- Scanner un document papier (photo -> recadrage -> amelioration) -----
// Demande explicite de l'utilisateur : les photos de factures/tickets
// papier prises au telephone "sortent mal" une fois envoyees telles
// quelles. Recadrage (4 poignees ajustables sur les bords du document) puis
// amelioration du contraste directement dans le navigateur (aucune
// bibliotheque externe), avant envoi au serveur qui met le resultat en PDF
// et le fait rejoindre le meme circuit qu'un document recu par e-mail (voir
// documentsScannes.ts) : "Factures fournisseurs reçues" ci-dessous pour une
// facture, simple archive pour les autres types (meme regle que par e-mail).

let scanImage = null; // <img> en pleine resolution, une fois la photo choisie
let scanRect = null; // { x1, y1, x2, y2 } en pixels CSS du canvas source affiche
// Taille du canvas source au moment de la photo, memorisee a part :
// canvas.clientWidth/clientHeight retombent a 0 une fois la zone d'edition
// masquee (hidden -> display:none), ce qui cassait le retraitement lors
// d'une simple bascule noir et blanc / couleur apres le rognage (bug reel
// trouve en testant la fonctionnalite avec Playwright avant deploiement).
let scanCanvasSourceTaille = null; // { largeur, hauteur }
const MAX_LARGEUR_AFFICHAGE_SCAN = 420;
const MAX_DIMENSION_SCAN_TRAITEE = 1600;

function scanElementsPoignees() {
  const wrap = document.getElementById("scan-canvas-wrap");
  return wrap ? [...wrap.querySelectorAll(".scan-poignee")] : [];
}

function scanPositionnerPoignees() {
  if (!scanRect) return;
  for (const el of scanElementsPoignees()) {
    const coin = el.dataset.coin;
    const x = coin.endsWith("gauche") ? scanRect.x1 : scanRect.x2;
    const y = coin.startsWith("haut") ? scanRect.y1 : scanRect.y2;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }
}

function scanDeplacerPoignee(coin, x, y) {
  const canvas = document.getElementById("scan-canvas-source");
  const largeur = canvas.clientWidth;
  const hauteur = canvas.clientHeight;
  const marge = 24; // taille minimale du cadre, evite un rectangle degenere
  const xBorne = Math.max(0, Math.min(x, largeur));
  const yBorne = Math.max(0, Math.min(y, hauteur));
  if (coin.endsWith("gauche")) scanRect.x1 = Math.min(xBorne, scanRect.x2 - marge);
  else scanRect.x2 = Math.max(xBorne, scanRect.x1 + marge);
  if (coin.startsWith("haut")) scanRect.y1 = Math.min(yBorne, scanRect.y2 - marge);
  else scanRect.y2 = Math.max(yBorne, scanRect.y1 + marge);
  scanRect.x1 = Math.max(0, scanRect.x1);
  scanRect.y1 = Math.max(0, scanRect.y1);
  scanRect.x2 = Math.min(largeur, scanRect.x2);
  scanRect.y2 = Math.min(hauteur, scanRect.y2);
  scanPositionnerPoignees();
}

function scanInitPoignees() {
  for (const el of scanElementsPoignees()) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const wrap = document.getElementById("scan-canvas-wrap");
      const rectWrap = wrap.getBoundingClientRect();
      const deplacer = (ev) => scanDeplacerPoignee(el.dataset.coin, ev.clientX - rectWrap.left, ev.clientY - rectWrap.top);
      const arreter = () => {
        window.removeEventListener("pointermove", deplacer);
        window.removeEventListener("pointerup", arreter);
      };
      window.addEventListener("pointermove", deplacer);
      window.addEventListener("pointerup", arreter);
    });
  }
}
scanInitPoignees();

/**
 * Estime l'eclairage local (fond flou tres fort, via un aller-retour
 * downscale/upscale) pour pouvoir neutraliser ombres/gradient de lumiere
 * avant tout etirement de contraste - un simple etirement global (version
 * precedente) ne corrige pas une ombre qui traverse la page, le gradient
 * reste visible apres. Demande explicite de l'utilisateur : obtenir un
 * vrai fond blanc "comme un scan", pas juste une photo plus contrastee.
 * Reduire a ~24px puis agrandir avec lissage efface le texte (details
 * fins) mais conserve les variations lentes d'eclairage - exactement ce
 * qu'il faut comme estimation de fond.
 */
function scanEstimerArrierePlan(canvasSource, largeur, hauteur) {
  const diviseur = Math.max(largeur, hauteur) / 24;
  const pw = Math.max(6, Math.round(largeur / diviseur));
  const ph = Math.max(6, Math.round(hauteur / diviseur));

  const petit = document.createElement("canvas");
  petit.width = pw;
  petit.height = ph;
  petit.getContext("2d").drawImage(canvasSource, 0, 0, pw, ph);

  const flou = document.createElement("canvas");
  flou.width = largeur;
  flou.height = hauteur;
  const ctxFlou = flou.getContext("2d");
  ctxFlou.imageSmoothingEnabled = true;
  ctxFlou.imageSmoothingQuality = "high";
  ctxFlou.drawImage(petit, 0, 0, pw, ph, 0, 0, largeur, hauteur);
  return ctxFlou.getImageData(0, 0, largeur, hauteur).data;
}

/**
 * Corrige l'eclairage inegal (division par le fond local estime ci-dessus,
 * canal par canal - corrige aussi une dominante de couleur chaude due a
 * l'eclairage, pas seulement les ombres), etire ensuite le contraste
 * (percentile 1-99) et blanchit franchement ce qui est deja tres clair (le
 * fond, une fois l'eclairage corrige, doit tourner autour de 255 partout -
 * le seuil nettoie le grain photo residuel). Toujours en niveaux de gris
 * avec un contraste accentue : demande explicite de l'utilisateur ("toujours
 * sur un fond blanc. Net.", meme a partir d'une feuille abimee/dechiree/
 * jaunie) - plus aucun choix laisse a l'utilisateur (ancienne case "Noir et
 * blanc" retiree), ce resultat devant toujours s'appliquer, jamais
 * seulement sur demande. Verifie que l'ancien reglage (seuil 235, percentile
 * 1-99, contraste x1.35) suffisait deja a obtenir un fond blanc pur meme sur
 * un fond tres fonce/jauni d'origine - durcir ces valeurs plus que ca
 * amplifiait au contraire un bruit/grain visible (motif de bandes) sur un
 * fond par ailleurs propre, sans gain reel : jamais change ci-dessous.
 */
function scanAmeliorerPixels(data, arrierePlan) {
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const fond = Math.max(arrierePlan[i + c], 1);
      data[i + c] = Math.min(255, (data[i + c] * 255) / fond);
    }
  }

  const histogramme = new Array(256).fill(0);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    histogramme[lum]++;
    total++;
  }
  const seuilBas = total * 0.01;
  const seuilHaut = total * 0.99;
  let cumul = 0;
  let p1 = 0;
  let p99 = 255;
  for (let v = 0; v < 256; v++) {
    cumul += histogramme[v];
    if (cumul >= seuilBas) {
      p1 = v;
      break;
    }
  }
  cumul = 0;
  for (let v = 255; v >= 0; v--) {
    cumul += histogramme[v];
    if (cumul >= total - seuilHaut) {
      p99 = v;
      break;
    }
  }
  const etendue = Math.max(p99 - p1, 1);
  const facteur = 255 / etendue;
  const SEUIL_BLANCHIMENT = 235;

  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let v = (lum - p1) * facteur;
    v = (v - 128) * 1.35 + 128; // accentue le contraste autour du milieu (texte plus net)
    v = Math.max(0, Math.min(255, v));
    if (v >= SEUIL_BLANCHIMENT) v = 255;
    data[i] = data[i + 1] = data[i + 2] = v;
  }
}

function scanAppliquerRognageEtAmelioration() {
  if (!scanImage || !scanRect || !scanCanvasSourceTaille) return;
  const scaleX = scanImage.naturalWidth / scanCanvasSourceTaille.largeur;
  const scaleY = scanImage.naturalHeight / scanCanvasSourceTaille.hauteur;
  const sx = scanRect.x1 * scaleX;
  const sy = scanRect.y1 * scaleY;
  const sw = (scanRect.x2 - scanRect.x1) * scaleX;
  const sh = (scanRect.y2 - scanRect.y1) * scaleY;

  const echelleSortie = Math.min(1, MAX_DIMENSION_SCAN_TRAITEE / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * echelleSortie));
  const outH = Math.max(1, Math.round(sh * echelleSortie));

  const canvasResultat = document.getElementById("scan-canvas-resultat");
  canvasResultat.width = outW;
  canvasResultat.height = outH;
  const ctx = canvasResultat.getContext("2d");
  ctx.drawImage(scanImage, sx, sy, sw, sh, 0, 0, outW, outH);

  const arrierePlan = scanEstimerArrierePlan(canvasResultat, outW, outH);
  const imageData = ctx.getImageData(0, 0, outW, outH);
  scanAmeliorerPixels(imageData.data, arrierePlan);
  ctx.putImageData(imageData, 0, 0);

  document.getElementById("scan-zone-edition").hidden = true;
  document.getElementById("scan-zone-resultat").hidden = false;
}

// Ne touche jamais #scan-resultat-envoi : appelee juste apres y avoir
// affiche la confirmation d'enregistrement, qui doit rester visible
// jusqu'au prochain scan (bug reel trouve en testant avec Playwright -
// la reinitialisation effacait son propre message de succes).
function scanReinitialiser() {
  scanImage = null;
  scanRect = null;
  scanCanvasSourceTaille = null;
  document.getElementById("scan-fichier-photo").value = "";
  document.getElementById("scan-zone-edition").hidden = true;
  document.getElementById("scan-zone-resultat").hidden = true;
  const form = document.getElementById("form-scan-document");
  if (form) form.reset();
}

const champFichierScan = document.getElementById("scan-fichier-photo");
if (champFichierScan) {
  champFichierScan.addEventListener("change", () => {
    const fichier = champFichierScan.files[0];
    if (!fichier) return;
    document.getElementById("scan-resultat-envoi").innerHTML = "";
    const img = new Image();
    img.onload = () => {
      scanImage = img;
      const canvasSource = document.getElementById("scan-canvas-source");
      const ratio = img.naturalWidth / img.naturalHeight;
      const largeurAffichage = Math.min(MAX_LARGEUR_AFFICHAGE_SCAN, img.naturalWidth);
      canvasSource.width = largeurAffichage;
      canvasSource.height = Math.round(largeurAffichage / ratio);
      canvasSource.getContext("2d").drawImage(img, 0, 0, canvasSource.width, canvasSource.height);
      scanCanvasSourceTaille = { largeur: canvasSource.width, hauteur: canvasSource.height };

      // Cadre initial legerement en retrait des bords (le document occupe
      // rarement toute la photo) : l'utilisateur ajuste ensuite les 4
      // poignees sur les bords reels du document.
      const marge = 0.08;
      scanRect = {
        x1: canvasSource.width * marge,
        y1: canvasSource.height * marge,
        x2: canvasSource.width * (1 - marge),
        y2: canvasSource.height * (1 - marge),
      };
      scanPositionnerPoignees();

      document.getElementById("scan-zone-resultat").hidden = true;
      document.getElementById("scan-zone-edition").hidden = false;
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(fichier);
  });
}

const btnScanRogner = document.getElementById("scan-btn-rogner");
if (btnScanRogner) btnScanRogner.addEventListener("click", scanAppliquerRognageEtAmelioration);

const btnScanAnnuler = document.getElementById("scan-btn-annuler");
if (btnScanAnnuler) {
  btnScanAnnuler.addEventListener("click", () => {
    scanReinitialiser();
    document.getElementById("scan-resultat-envoi").innerHTML = "";
  });
}

const btnScanReprendre = document.getElementById("scan-btn-reprendre");
if (btnScanReprendre) {
  btnScanReprendre.addEventListener("click", () => {
    document.getElementById("scan-zone-resultat").hidden = true;
    document.getElementById("scan-zone-edition").hidden = false;
  });
}

const formScanDocument = document.getElementById("form-scan-document");
if (formScanDocument) {
  formScanDocument.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultatDiv = document.getElementById("scan-resultat-envoi");
    const bouton = formScanDocument.querySelector("button[type='submit']");
    const canvasResultat = document.getElementById("scan-canvas-resultat");

    bouton.disabled = true;
    resultatDiv.textContent = "Enregistrement…";
    try {
      const blob = await new Promise((resolve) => canvasResultat.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("Impossible de préparer l'image.");

      const donnees = new FormData();
      donnees.append("image", blob, "scan.jpg");
      donnees.append("type", document.getElementById("scan-type-document").value);
      donnees.append("fournisseurNom", document.getElementById("scan-fournisseur-nom").value);
      const numero = document.getElementById("scan-numero").value.trim();
      if (numero) donnees.append("numero", numero);

      const res = await fetch("/api/documents-fournisseurs/scan", { method: "POST", body: donnees });
      const d = await res.json();
      if (!res.ok) throw new Error(d.erreur || "Échec de l'enregistrement.");

      const suffixe =
        d.type !== "facture"
          ? "."
          : d.statutDext === "envoye"
            ? " — envoyée automatiquement à Dext."
            : " — visible ci-dessous, en attente d'envoi à Dext.";
      resultatDiv.innerHTML = `Document enregistré${suffixe}`;
      scanReinitialiser();
      await Promise.all([chargerFacturesFournisseurs(), chargerFacturesDextEnvoyees(), chargerFournisseurs(), chargerCockpit()]);
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    } finally {
      bouton.disabled = false;
    }
  });
}

async function envoyerFactureFournisseurVersDext(id, bouton) {
  const texteInitial = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = "Envoi…";
  try {
    const res = await fetch(`/api/documents-fournisseurs/${id}/envoyer`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Envoi impossible.");
    }
    await Promise.all([chargerFacturesFournisseurs(), chargerFacturesDextEnvoyees()]);
    if (typeof encoursPanneau !== "undefined") encoursPanneau?.fermer();
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = texteInitial;
    alert(err.message);
  }
}
window.envoyerFactureFournisseurVersDext = envoyerFactureFournisseurVersDext;

// Libelle "Mois Annee" (ex. "Octobre 2026"), meme format que le libelle
// Gmail cree par nomEtiquetteFacturesDuMois cote serveur (gmailSync.ts).
function libelleMoisAnnee(date) {
  const texte = new Date(date).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// "Mercredi 4 novembre 2026" - meme principe que libelleMoisAnnee, au jour
// pres : demande explicite de l'utilisateur, besoin d'un visuel clair de ce
// que Morgane a deja transmis a Dext, jour par jour.
function libelleJour(date) {
  const texte = new Date(date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// Conserve le dernier resultat pour filtrer cote client sans refaire
// d'appel reseau a chaque frappe (meme principe que facturesImpayeesBrutes
// ci-dessus) : demande explicite de l'utilisateur (video, novembre 2026),
// cette liste devient tres longue avec l'historique et un filtre texte
// permet de retrouver un fournisseur sans tout faire defiler a la main.
let facturesDextEnvoyeesBrutes = [];

// Statut point generique reutilise ici (voir ffRenduStatutPoint, defini plus
// bas - fonctions "function" hoisted, disponible des l'execution reelle) :
// "Envoyées à Dext" est toujours au statut unifie "validee", "Factures en
// cours" toujours "a_traiter" - seul le detail ("classé par IA...") varie.
function dextenvConstruireLigneTable(d) {
  // "fournisseurNom" : germe stable pour l'avatar (initiale/couleur), jamais
  // affiche tel quel - voir fournisseurAffiche pour le texte reellement
  // montre (badge "À compléter" si vraiment rien n'est identifiable,
  // point 6 de la mission ergonomie).
  const fournisseurNom = d.fournisseur ? d.fournisseur.nom : d.gmailExpediteur || "Expéditeur inconnu";
  const fournisseurAffiche = renduFournisseurOuACompleter(d.fournisseur?.nom || d.gmailExpediteur);
  return `
    <tr class="cab-ligne-cliquable" onclick="dextenvOuvrirDetail('${d.id}')">
      <td>${fmtDate(d.createdAt)}</td>
      <td><span class="cab-ligne-fournisseur"><span class="cab-avatar-cercle" style="background:${couleurAvatarFournisseur(fournisseurNom)}">${echapper(initialesFournisseur(fournisseurNom))}</span>${fournisseurAffiche}</span></td>
      <td>${echapper(d.numero || "—")}</td>
      <td class="num">${d.montantTTC != null ? fmtMontant(d.montantTTC) : "—"}</td>
      <td>${ffRenduStatutPoint("validee", d.classifiePar === "ia" ? "Classé par IA, à vérifier" : undefined)}</td>
    </tr>`;
}

function dextenvConstruireCarteLigne(d) {
  const fournisseurNom = d.fournisseur ? d.fournisseur.nom : d.gmailExpediteur || "Expéditeur inconnu";
  return construireCarteLigne({
    titre: renduFournisseurOuACompleter(d.fournisseur?.nom || d.gmailExpediteur),
    avatarTexte: initialesFournisseur(fournisseurNom),
    avatarCouleur: couleurAvatarFournisseur(fournisseurNom),
    montant: d.montantTTC != null ? echapper(fmtMontant(d.montantTTC)) : "—",
    metaGauche: `${echapper(fmtDate(d.createdAt))}${d.numero ? ` · ${echapper(d.numero)}` : ""}`,
    statutHtml: ffRenduStatutPoint("validee", d.classifiePar === "ia" ? "Classé par IA, à vérifier" : undefined),
    onclick: `dextenvOuvrirDetail('${d.id}')`,
  });
}

function afficherFacturesDextEnvoyeesFiltrees() {
  const tbody = document.getElementById("dextenv-tbody");
  const cartes = document.getElementById("dextenv-cartes");
  const vide = document.getElementById("dextenv-vide");
  if (!tbody) return;

  const recherche = (document.getElementById("filtre-dext-fournisseur")?.value || "").trim().toLowerCase();
  const documents = recherche
    ? facturesDextEnvoyeesBrutes.filter((d) => {
        const fournisseurNom = d.fournisseur ? d.fournisseur.nom : d.gmailExpediteur || "";
        return (d.fichierNom || "").toLowerCase().includes(recherche) || fournisseurNom.toLowerCase().includes(recherche);
      })
    : facturesDextEnvoyeesBrutes;

  if (documents.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    vide.querySelector(".cab-etat-titre").textContent =
      facturesDextEnvoyeesBrutes.length === 0 ? "Aucune facture envoyée à Dext pour le moment." : "Aucune facture ne correspond à cette recherche.";
    return;
  }
  vide.hidden = true;

  // Deja triees du plus recent au plus ancien par le serveur (voir
  // /documents-fournisseurs) : les groupes par jour apparaissent eux aussi
  // du plus recent au plus ancien dans l'ordre ou Map les rencontre.
  const groupes = new Map();
  for (const d of documents) {
    const cle = libelleJour(d.createdAt);
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(d);
  }

  tbody.innerHTML = [...groupes.entries()]
    .map(
      ([jour, docs]) => `
    <tr class="archive-v2-ligne-groupe-mois"><td colspan="5">${echapper(jour)} <span class="groupe-mois-compte">${docs.length}</span></td></tr>
    ${docs.map((d) => dextenvConstruireLigneTable(d)).join("")}`
    )
    .join("");
  cartes.innerHTML = [...groupes.entries()]
    .map(
      ([jour, docs]) => `
    <div class="cab-carte-ligne-entete-groupe">${echapper(jour)} <span class="groupe-mois-compte">${docs.length}</span></div>
    ${docs.map((d) => dextenvConstruireCarteLigne(d)).join("")}`
    )
    .join("");
}

// --- Sous-navigation generique interne a un panneau (finition mobile V2) ---
//
// Decoupe une longue page (ex. Factures, Tresorerie, Marketing & Visibilite)
// en vues focalisees plutot qu'une pile de sections - demande explicite de
// l'utilisateur ("pages trop longues difficiles a parcourir"). Ne charge/ne
// recharge jamais de donnees elle-meme : bascule uniquement l'affichage de
// blocs deja presents dans le DOM (chaque chargerX() continue de tourner au
// demarrage, exactement comme avant). Memorise le dernier sous-onglet choisi
// par groupe (meme principe que CLE_ONGLET_ACTIF pour les onglets de premier
// niveau).
function initialiserSousNav(nom) {
  const nav = document.querySelector(`.cab-sousnav[data-sousnav="${nom}"]`);
  if (!nav || nav.dataset.initialise) return;
  const panneauParent = nav.closest(".onglet-panneau");

  const activer = (sousNomCible) => {
    nav.querySelectorAll(".cab-segment").forEach((b) => {
      const actif = b.dataset.souspanneau === sousNomCible;
      b.classList.toggle("actif", actif);
      b.setAttribute("aria-selected", actif ? "true" : "false");
    });
    panneauParent.querySelectorAll("[data-souspanneau-contenu]").forEach((c) => {
      c.hidden = c.dataset.souspanneauContenu !== sousNomCible;
    });
    try {
      localStorage.setItem(`copilote_sousnav_${nom}`, sousNomCible);
    } catch {
      // stockage indisponible (navigation privee...) : le choix reste valable pour la session en cours seulement
    }
  };

  nav.querySelectorAll(".cab-segment").forEach((bouton) => {
    bouton.addEventListener("click", () => activer(bouton.dataset.souspanneau));
  });

  let dernier = null;
  try {
    dernier = localStorage.getItem(`copilote_sousnav_${nom}`);
  } catch {
    // ignore
  }
  if (dernier && nav.querySelector(`.cab-segment[data-souspanneau="${dernier}"]`)) activer(dernier);

  nav.dataset.initialise = "1";
}

// --- Ecran unifie "Factures fournisseurs" (V2 - maquette fournie) ----------
//
// Reunit DocumentFournisseur (Gmail/Dext) et ArchiveComptable (hors Dext :
// OVHcloud, import manuel) en une seule liste (voir
// src/services/facturesFournisseursUnifiees.ts pour la fusion cote serveur -
// jamais de doublon pour une facture deja envoyee a Dext). Les sections
// existantes plus bas (Scanner, Factures fournisseurs reçues, Factures
// envoyees a Dext) restent inchangees : cet ecran est la vue d'ensemble,
// pas un remplacement de leurs outils d'action specifiques.

const COULEURS_AVATAR_FOURNISSEUR = [
  "var(--brand-blue)", "var(--brand-teal)", "var(--brand-violet)", "var(--good)",
  "var(--warning)", "var(--critical)", "var(--brand-pink)", "var(--brand-cyan)", "var(--brand-brown)",
];
function couleurAvatarFournisseur(nom) {
  const texte = nom || "?";
  let hash = 0;
  for (let i = 0; i < texte.length; i++) hash = (hash * 31 + texte.charCodeAt(i)) >>> 0;
  return COULEURS_AVATAR_FOURNISSEUR[hash % COULEURS_AVATAR_FOURNISSEUR.length];
}
function initialesFournisseur(nom) {
  if (!nom) return "?";
  return nom.trim().charAt(0).toUpperCase();
}

/**
 * Factory du panneau de detail lateral (ecran flagship "Factures
 * fournisseurs", voir .cab-detail-panneau dans styles.css) - genere a
 * partir du marquage #<prefixe>-detail-panneau/-overlay/-titre/-statut/
 * -details/-document/-historique/-actions/-fermer, present une fois par
 * ecran qui veut ce panneau (ex. "ff" ici, "archv2" pour Comptabilite).
 * Centralise uniquement la mecanique generique (ouverture/fermeture avec
 * la transition CSS, bascule d'onglet) - jamais le rendu metier (fourni
 * par l'ecran via chargerDetail/rendu/chargerDocument), pour que chaque
 * ecran garde sa propre source de donnees (jamais de fusion entre
 * DocumentFournisseur/ArchiveComptable/etc. a ce niveau).
 * Les requetes DOM de bascule d'onglet sont scopees au panneau de CET
 * appel (jamais `document.querySelectorAll` global) : plusieurs panneaux
 * (un par ecran) peuvent coexister dans le DOM sans jamais s'influencer,
 * meme si un seul est ouvert a la fois.
 */
function creerPanneauDetail(prefixe, { chargerDetail, rendu, chargerDocument }) {
  const el = (suffixe) => document.getElementById(`${prefixe}-detail-${suffixe}`);

  function basculerOnglet(nom) {
    const panneau = el("panneau");
    panneau.querySelectorAll(".cab-detail-onglet").forEach((b) => b.classList.toggle("actif", b.dataset.detailOnglet === nom));
    panneau.querySelectorAll("[data-detail-panneau]").forEach((p) => {
      p.hidden = p.dataset.detailPanneau !== nom;
    });
    if (nom === "document") chargerDocument();
  }

  async function ouvrir(id) {
    const panneau = el("panneau");
    const overlay = el("overlay");
    panneau.hidden = false;
    overlay.hidden = false;
    requestAnimationFrame(() => panneau.classList.add("ouvert"));
    // Premier onglet du panneau, plutot que "details" code en dur : tous
    // les panneaux existants (details/document/historique) commencent par
    // "details", mais la fiche fournisseur (factures/informations) a un
    // jeu d'onglets different - generique desormais.
    basculerOnglet(panneau.querySelector(".cab-detail-onglet")?.dataset.detailOnglet || "details");

    el("titre").textContent = "Chargement…";
    el("statut").innerHTML = "";
    el("actions").innerHTML = "";
    // Vide chaque onglet de contenu existant pour CE panneau, quels que
    // soient ses noms d'onglet - generique, plutot que les deux noms
    // autrefois codes en dur ici (qui auraient plante sur tout autre jeu
    // d'onglets et, au passage, ne reinitialisaient jamais "historique").
    panneau.querySelectorAll("[data-detail-panneau]").forEach((p) => {
      p.innerHTML = "";
    });

    try {
      const detail = await chargerDetail(id);
      rendu(detail);
    } catch (err) {
      el("titre").textContent = "Erreur";
      el("details").innerHTML = `<p class="liste-vide">${echapper(err.message)}</p>`;
    }
  }

  function fermer() {
    const panneau = el("panneau");
    const overlay = el("overlay");
    panneau.classList.remove("ouvert");
    overlay.hidden = true;
    setTimeout(() => {
      if (!panneau.classList.contains("ouvert")) panneau.hidden = true;
    }, 200);
  }

  function initialiserFermeture() {
    const fermerBtn = el("fermer");
    if (fermerBtn && !fermerBtn.dataset.initialise) {
      fermerBtn.addEventListener("click", fermer);
      fermerBtn.dataset.initialise = "1";
    }
    const overlay = el("overlay");
    if (overlay && !overlay.dataset.initialise) {
      overlay.addEventListener("click", fermer);
      overlay.dataset.initialise = "1";
    }
  }

  return { ouvrir, fermer, basculerOnglet, initialiserFermeture };
}

/**
 * Selecteur de periode generique (Mois en cours/Mois precedent/Mois et
 * annee/Trimestre/Annee en cours/Annee precedente/Periode personnalisee/
 * Toutes les periodes) - construit une seule fois, reutilise par tout
 * ecran filtrant sur une date metier reelle (date de facturation/de
 * mouvement, jamais la date d'import). Resout chaque type en
 * {dateDebut, dateFin} (AAAA-MM-JJ, bornes incluses) ou null ("Toutes les
 * periodes") - calcul pur cote client, aucun aller-retour serveur requis
 * juste pour determiner les bornes.
 */
const LIBELLES_TYPE_PERIODE = {
  mois_courant: "Mois en cours",
  mois_precedent: "Mois précédent",
  mois_annee: "Mois et année…",
  trimestre: "Trimestre",
  annee_courante: "Année en cours",
  annee_precedente: "Année précédente…",
  personnalisee: "Période personnalisée",
  toutes: "Toutes les périodes",
};

function fmtDateISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function anneesRecentesDisponibles() {
  const anneeCourante = new Date().getFullYear();
  const annees = [];
  for (let a = anneeCourante; a >= anneeCourante - 6; a--) annees.push(a);
  return annees;
}

function resoudrePeriode(type, valeurs) {
  const maintenant = new Date();
  const anneeCourante = maintenant.getFullYear();
  const moisCourant = maintenant.getMonth();
  switch (type) {
    case "mois_courant":
      return { dateDebut: fmtDateISO(new Date(anneeCourante, moisCourant, 1)), dateFin: fmtDateISO(new Date(anneeCourante, moisCourant + 1, 0)) };
    case "mois_precedent":
      return { dateDebut: fmtDateISO(new Date(anneeCourante, moisCourant - 1, 1)), dateFin: fmtDateISO(new Date(anneeCourante, moisCourant, 0)) };
    case "mois_annee": {
      if (!valeurs.anneeMois) return null;
      const [a, m] = valeurs.anneeMois.split("-").map(Number);
      return { dateDebut: fmtDateISO(new Date(a, m - 1, 1)), dateFin: fmtDateISO(new Date(a, m, 0)) };
    }
    case "trimestre": {
      if (!valeurs.trimestre) return null;
      const [a, t] = valeurs.trimestre.split("-T").map(Number);
      const moisDebut = (t - 1) * 3;
      return { dateDebut: fmtDateISO(new Date(a, moisDebut, 1)), dateFin: fmtDateISO(new Date(a, moisDebut + 3, 0)) };
    }
    case "annee_courante":
      return { dateDebut: fmtDateISO(new Date(anneeCourante, 0, 1)), dateFin: fmtDateISO(new Date(anneeCourante, 11, 31)) };
    case "annee_precedente": {
      if (!valeurs.annee) return null;
      const a = Number(valeurs.annee);
      return { dateDebut: fmtDateISO(new Date(a, 0, 1)), dateFin: fmtDateISO(new Date(a, 11, 31)) };
    }
    case "personnalisee":
      if (!valeurs.dateDebut && !valeurs.dateFin) return null;
      return { dateDebut: valeurs.dateDebut || null, dateFin: valeurs.dateFin || null };
    case "toutes":
    default:
      return null;
  }
}

function creerSelecteurPeriode(prefixe, { onChange, defaut = "mois_courant" } = {}) {
  const typeSelect = document.getElementById(`${prefixe}-periode-type`);
  const secondaire = document.getElementById(`${prefixe}-periode-secondaire`);
  if (!typeSelect || !secondaire) return null;

  const etat = { type: defaut, anneeMois: "", trimestre: "", annee: "", dateDebut: "", dateFin: "" };

  function declencher() {
    if (onChange) onChange(resoudrePeriode(etat.type, etat), etat.type);
  }

  function rendreSecondaire() {
    if (etat.type === "mois_annee") {
      secondaire.innerHTML = `<input type="month" id="${prefixe}-periode-mois-annee" value="${echapper(etat.anneeMois)}" />`;
      document.getElementById(`${prefixe}-periode-mois-annee`).addEventListener("change", (e) => {
        etat.anneeMois = e.target.value;
        declencher();
      });
    } else if (etat.type === "trimestre") {
      const anneeCourante = new Date().getFullYear();
      const [anneeChoisie, trimestreChoisi] = etat.trimestre
        ? etat.trimestre.split("-T").map(Number)
        : [anneeCourante, Math.floor(new Date().getMonth() / 3) + 1];
      secondaire.innerHTML = `
        <select id="${prefixe}-periode-trimestre-num">${[1, 2, 3, 4].map((t) => `<option value="${t}" ${t === trimestreChoisi ? "selected" : ""}>T${t}</option>`).join("")}</select>
        <select id="${prefixe}-periode-trimestre-annee">${anneesRecentesDisponibles().map((a) => `<option value="${a}" ${a === anneeChoisie ? "selected" : ""}>${a}</option>`).join("")}</select>`;
      etat.trimestre = etat.trimestre || `${anneeChoisie}-T${trimestreChoisi}`;
      const maj = () => {
        etat.trimestre = `${document.getElementById(`${prefixe}-periode-trimestre-annee`).value}-T${document.getElementById(`${prefixe}-periode-trimestre-num`).value}`;
        declencher();
      };
      document.getElementById(`${prefixe}-periode-trimestre-num`).addEventListener("change", maj);
      document.getElementById(`${prefixe}-periode-trimestre-annee`).addEventListener("change", maj);
    } else if (etat.type === "annee_precedente") {
      const anneeCourante = new Date().getFullYear();
      etat.annee = etat.annee || String(anneeCourante - 1);
      secondaire.innerHTML = `<select id="${prefixe}-periode-annee">${anneesRecentesDisponibles()
        .filter((a) => a !== anneeCourante)
        .map((a) => `<option value="${a}" ${String(a) === etat.annee ? "selected" : ""}>${a}</option>`)
        .join("")}</select>`;
      document.getElementById(`${prefixe}-periode-annee`).addEventListener("change", (e) => {
        etat.annee = e.target.value;
        declencher();
      });
    } else if (etat.type === "personnalisee") {
      secondaire.innerHTML = `
        <label class="aide-inline">Du <input type="date" id="${prefixe}-periode-debut" value="${echapper(etat.dateDebut)}" /></label>
        <label class="aide-inline">au <input type="date" id="${prefixe}-periode-fin" value="${echapper(etat.dateFin)}" /></label>`;
      document.getElementById(`${prefixe}-periode-debut`).addEventListener("change", (e) => {
        etat.dateDebut = e.target.value;
        declencher();
      });
      document.getElementById(`${prefixe}-periode-fin`).addEventListener("change", (e) => {
        etat.dateFin = e.target.value;
        declencher();
      });
    } else {
      secondaire.innerHTML = "";
    }
  }

  typeSelect.innerHTML = Object.entries(LIBELLES_TYPE_PERIODE)
    .map(([valeur, libelle]) => `<option value="${valeur}">${echapper(libelle)}</option>`)
    .join("");
  typeSelect.value = defaut;
  typeSelect.addEventListener("change", () => {
    etat.type = typeSelect.value;
    rendreSecondaire();
    declencher();
  });
  rendreSecondaire();

  return {
    resoudre: () => resoudrePeriode(etat.type, etat),
    obtenirEtat: () => ({ ...etat }),
    restaurerEtat: (nouvelEtat) => {
      Object.assign(etat, nouvelEtat);
      typeSelect.value = etat.type;
      rendreSecondaire();
    },
  };
}

const ffEtat = { page: 1, parPage: 25, statut: "", recherche: "", fournisseurNom: "", dateDebut: "", dateFin: "", detailId: null, detailOnglet: "details" };
let ffPeriodeSelecteur = null;
let ffFournisseursChoixCharges = false;

const LIBELLES_STATUT_FACTURE_UNIFIEE = { a_traiter: "À traiter", validee: "Validée", a_corriger: "À corriger" };

function ffRenduStatutPoint(statut, detail) {
  return `<span class="cab-statut-point cab-statut-${statut}">${echapper(detail || LIBELLES_STATUT_FACTURE_UNIFIEE[statut] || statut)}</span>`;
}

async function chargerFiltreFournisseurFacturesUnifiees() {
  if (ffFournisseursChoixCharges) return;
  const select = document.getElementById("ff-filtre-fournisseur");
  if (!select) return;
  try {
    const res = await fetch("/api/fournisseurs");
    const fournisseurs = await res.json();
    select.innerHTML =
      `<option value="">Tous les fournisseurs</option>` +
      fournisseurs.map((f) => `<option value="${echapper(f.nom)}">${echapper(f.nom)}</option>`).join("");
    ffFournisseursChoixCharges = true;
  } catch {
    // Reste sur "Tous les fournisseurs" si l'appel echoue - jamais bloquant.
  }
}

async function chargerFacturesFournisseursUnifiees() {
  const params = new URLSearchParams();
  if (ffEtat.statut) params.set("statut", ffEtat.statut);
  if (ffEtat.recherche) params.set("recherche", ffEtat.recherche);
  if (ffEtat.fournisseurNom) params.set("fournisseurNom", ffEtat.fournisseurNom);
  if (ffEtat.dateDebut) params.set("dateDebut", ffEtat.dateDebut);
  if (ffEtat.dateFin) params.set("dateFin", ffEtat.dateFin);
  params.set("page", String(ffEtat.page));
  params.set("parPage", String(ffEtat.parPage));

  const res = await fetch(`/api/factures-fournisseurs?${params.toString()}`);
  const resultat = await res.json();

  const kpis = document.getElementById("ff-kpis");
  if (kpis) {
    kpis.innerHTML = `
      <div class="tuile tuile-imports"><div class="tuile-icone">${ICONES_TUILE.imports}</div><div class="valeur">${resultat.compteurs.aTraiter}</div><div class="label">À traiter</div></div>
      <div class="tuile" style="--tuile-couleur: var(--good);"><div class="tuile-icone">${ICONES_TUILE.ca}</div><div class="valeur">${resultat.compteurs.validees}</div><div class="label">Validées</div></div>
      <div class="tuile" style="--tuile-couleur: var(--warning);"><div class="tuile-icone">${ICONES_TUILE.anomalies}</div><div class="valeur">${resultat.compteurs.aCorriger}</div><div class="label">À corriger</div></div>
      <div class="tuile" style="--tuile-couleur: var(--brand-violet);"><div class="tuile-icone">${ICONES_TUILE.ca}</div><div class="valeur">${fmtMontant(resultat.montantTotalTTC)}</div><div class="label">Montant total</div></div>`;
  }

  document.getElementById("ff-compte-toutes").textContent = `(${resultat.compteurs.toutes})`;
  document.getElementById("ff-compte-a_traiter").textContent = `(${resultat.compteurs.aTraiter})`;
  document.getElementById("ff-compte-validee").textContent = `(${resultat.compteurs.validees})`;
  document.getElementById("ff-compte-a_corriger").textContent = `(${resultat.compteurs.aCorriger})`;

  const tbody = document.getElementById("ff-tbody");
  const cartes = document.getElementById("ff-cartes");
  const etatVide = document.getElementById("ff-etat-vide");
  if (resultat.factures.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    etatVide.hidden = false;
  } else {
    etatVide.hidden = true;
    tbody.innerHTML = resultat.factures
      .map(
        (f) => `
      <tr class="cab-ligne-cliquable${ffEtat.detailId === f.id ? " cab-ligne-selectionnee" : ""}" onclick="ffOuvrirDetail('${f.id}')">
        <td>${renduDateFactureOuACompleter(f.date)}</td>
        <td><span class="cab-ligne-fournisseur"><span class="cab-avatar-cercle" style="background:${couleurAvatarFournisseur(f.fournisseurNom)}">${echapper(initialesFournisseur(f.fournisseurNom))}</span>${renduFournisseurOuACompleter(f.fournisseurNom)}</span></td>
        <td>${echapper(f.numero || "—")}</td>
        <td class="num">${f.montantTTC != null ? fmtMontant(f.montantTTC) : "—"}</td>
        <td>${ffRenduStatutPoint(f.statut, f.statutDetail)}</td>
      </tr>`
      )
      .join("");
    cartes.innerHTML = resultat.factures
      .map((f) =>
        construireCarteLigne({
          titre: renduFournisseurOuACompleter(f.fournisseurNom),
          avatarTexte: initialesFournisseur(f.fournisseurNom),
          avatarCouleur: couleurAvatarFournisseur(f.fournisseurNom),
          montant: f.montantTTC != null ? echapper(fmtMontant(f.montantTTC)) : "—",
          metaGauche: `${renduDateFactureOuACompleter(f.date)}${f.numero ? ` · ${echapper(f.numero)}` : ""}`,
          statutHtml: ffRenduStatutPoint(f.statut, f.statutDetail),
          onclick: `ffOuvrirDetail('${f.id}')`,
          supprimer: f.source === "document_fournisseur" ? `ffSupprimerDocument('${f.sourceId}', ${f.statut === "validee"}, this)` : undefined,
        })
      )
      .join("");
  }

  const pagination = document.getElementById("ff-pagination");
  const nbPages = Math.max(1, Math.ceil(resultat.total / resultat.parPage));
  if (resultat.total === 0) {
    pagination.hidden = true;
  } else {
    pagination.hidden = false;
    const debut = (resultat.page - 1) * resultat.parPage + 1;
    const fin = Math.min(resultat.page * resultat.parPage, resultat.total);
    document.getElementById("ff-pagination-info").textContent = `${debut}–${fin} sur ${resultat.total}`;
    const pagesHtml = [];
    pagesHtml.push(`<button type="button" ${resultat.page <= 1 ? "disabled" : ""} onclick="ffChangerPage(${resultat.page - 1})">‹</button>`);
    for (let p = 1; p <= nbPages; p++) {
      pagesHtml.push(`<button type="button" class="${p === resultat.page ? "actif" : ""}" onclick="ffChangerPage(${p})">${p}</button>`);
    }
    pagesHtml.push(`<button type="button" ${resultat.page >= nbPages ? "disabled" : ""} onclick="ffChangerPage(${resultat.page + 1})">›</button>`);
    document.getElementById("ff-pagination-pages").innerHTML = pagesHtml.join("");
  }

  await chargerFiltreFournisseurFacturesUnifiees();
}
window.ffChangerPage = (page) => {
  ffEtat.page = page;
  chargerFacturesFournisseursUnifiees();
};

function ffInitialiserControles() {
  const segments = document.getElementById("ff-segments");
  if (segments && !segments.dataset.initialise) {
    segments.querySelectorAll(".cab-segment").forEach((bouton) => {
      bouton.addEventListener("click", () => {
        segments.querySelectorAll(".cab-segment").forEach((b) => {
          b.classList.toggle("actif", b === bouton);
          b.setAttribute("aria-selected", b === bouton ? "true" : "false");
        });
        ffEtat.statut = bouton.dataset.statut;
        ffEtat.page = 1;
        chargerFacturesFournisseursUnifiees();
      });
    });
    segments.dataset.initialise = "1";
  }

  const recherche = document.getElementById("ff-recherche");
  if (recherche && !recherche.dataset.initialise) {
    let minuteur;
    recherche.addEventListener("input", () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        ffEtat.recherche = recherche.value.trim();
        ffEtat.page = 1;
        chargerFacturesFournisseursUnifiees();
      }, 300);
    });
    recherche.dataset.initialise = "1";
  }

  const periodeType = document.getElementById("ff-periode-type");
  if (periodeType && !periodeType.dataset.initialise) {
    ffPeriodeSelecteur = creerSelecteurPeriode("ff", {
      defaut: "mois_courant",
      onChange: (bornes) => {
        ffEtat.dateDebut = bornes?.dateDebut || "";
        ffEtat.dateFin = bornes?.dateFin || "";
        ffEtat.page = 1;
        chargerFacturesFournisseursUnifiees();
      },
    });
    const bornesInitiales = ffPeriodeSelecteur?.resoudre();
    ffEtat.dateDebut = bornesInitiales?.dateDebut || "";
    ffEtat.dateFin = bornesInitiales?.dateFin || "";
    periodeType.dataset.initialise = "1";
  }

  const filtreFournisseur = document.getElementById("ff-filtre-fournisseur");
  if (filtreFournisseur && !filtreFournisseur.dataset.initialise) {
    filtreFournisseur.addEventListener("change", () => {
      ffEtat.fournisseurNom = filtreFournisseur.value;
      ffEtat.page = 1;
      chargerFacturesFournisseursUnifiees();
    });
    filtreFournisseur.dataset.initialise = "1";
  }

  ffPanneau.initialiserFermeture();
  const panneauFf = document.getElementById("ff-detail-panneau");
  if (panneauFf) {
    panneauFf.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      if (bouton.dataset.initialise) return;
      bouton.addEventListener("click", () => ffBasculerOngletDetail(bouton.dataset.detailOnglet));
      bouton.dataset.initialise = "1";
    });
  }
}

let ffDetailCourant = null;

const ffPanneau = creerPanneauDetail("ff", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/factures-fournisseurs/${encodeURIComponent(id)}/detail`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Facture introuvable.");
    const detail = await res.json();
    ffDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => ffRenduDetail(detail),
  chargerDocument: () => ffChargerDocumentDetail(),
});

function ffBasculerOngletDetail(nom) {
  ffEtat.detailOnglet = nom;
  ffPanneau.basculerOnglet(nom);
}

function ffOuvrirDetail(id, { retourFournisseurId } = {}) {
  ffEtat.detailId = id;
  ffEtat.detailOnglet = "details";
  // Present uniquement quand ce panneau est ouvert depuis la fiche
  // fournisseur (frnOuvrirFactureDetail) : ajoute un bouton "Retour" dans
  // ffRenduDetail ci-dessous, jamais present en ouvrant depuis l'ecran
  // "Factures fournisseurs" lui-meme.
  ffEtat.retourFournisseurId = retourFournisseurId || null;
  ffPanneau.ouvrir(id);
}
window.ffOuvrirDetail = ffOuvrirDetail;

function ffFermerDetail() {
  ffEtat.detailId = null;
  ffEtat.retourFournisseurId = null;
  ffDetailCourant = null;
  ffPanneau.fermer();
}

/** Bouton "Retour" affiche quand la facture a ete ouverte depuis la fiche fournisseur (voir ffOuvrirDetail) - rouvre cette fiche en restaurant la periode qui y etait choisie. */
function ffRetourFournisseur() {
  const fournisseurId = ffEtat.retourFournisseurId;
  ffFermerDetail();
  if (fournisseurId) frnOuvrirDetail(fournisseurId, { restaurerPeriode: true });
}
window.ffRetourFournisseur = ffRetourFournisseur;

function ffRenduDetail(detail) {
  document.getElementById("ff-detail-titre").textContent = detail.numero || detail.fichierNom || "Facture";
  const statutSpan = document.getElementById("ff-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = detail.statutDetail || LIBELLES_STATUT_FACTURE_UNIFIEE[detail.statut] || detail.statut;

  const lignes = [
    ["Fournisseur", renduFournisseurOuACompleter(detail.fournisseurNom)],
    ["Date de facture", renduDateFactureOuACompleter(detail.date)],
    ["Montant HT", detail.montantHT != null ? echapper(fmtMontant(detail.montantHT)) : "—"],
  ];
  document.getElementById("ff-detail-details").innerHTML = `
    ${lignes.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <div class="cab-detail-ligne cab-detail-ligne-forte"><span>Montant TTC</span><span>${detail.montantTTC != null ? echapper(fmtMontant(detail.montantTTC)) : "—"}</span></div>
    ${detail.rapprochementStatut === "rapproche" ? `<div class="cab-detail-ligne"><span>Rapprochement bancaire</span><span><span class="badge badge-rapproche">Rapprochée</span></span></div>` : ""}
    ${detail.categorie ? `<div class="cab-detail-ligne"><span>Catégorie</span><span>${echapper(detail.categorie)}</span></div>` : ""}
    ${
      detail.statut === "a_corriger"
        ? `<div class="cab-encart-ia"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.8 6.4L20 10l-6.2 1.6L12 18l-1.8-6.4L4 10l6.2-1.6z"/></svg><div><strong>À vérifier :</strong><ul><li>Informations manquantes ou incertaines, à corriger manuellement.</li></ul></div></div>`
        : ""
    }
    ${
      detail.statut === "a_traiter" && detail.source === "document_fournisseur"
        ? `<div class="cab-encart-ia"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.8 6.4L20 10l-6.2 1.6L12 18l-1.8-6.4L4 10l6.2-1.6z"/></svg><div><strong>À vérifier :</strong><ul><li>Facture reconnue, en attente d'envoi à Dext.</li></ul></div></div>`
        : ""
    }`;

  document.getElementById("ff-detail-historique").innerHTML = detail.historique.length
    ? `<ul class="rapprochement-historique">${detail.historique.map((h) => `<li>${echapper(fmtDate(h.date))} — ${echapper(h.libelle)}</li>`).join("")}</ul>`
    : `<p class="liste-vide">Aucun historique disponible.</p>`;

  const actions = document.getElementById("ff-detail-actions");
  actions.innerHTML = "";
  if (detail.statut === "a_traiter" && detail.source === "document_fournisseur") {
    actions.innerHTML = `<button type="button" id="ff-detail-btn-valider">✓ Envoyer à Dext</button><button type="button" class="ghost" onclick="ffBasculerOngletDetail('document')">Voir le document</button>`;
    document.getElementById("ff-detail-btn-valider").addEventListener("click", () => ffValiderDocument(detail.sourceId));
  } else if (detail.statut === "a_corriger" && detail.source === "archive_comptable") {
    actions.innerHTML = `<button type="button" id="ff-detail-btn-corriger">✏ Corriger</button><button type="button" class="ghost" onclick="ffBasculerOngletDetail('document')">Voir le document</button>`;
    document.getElementById("ff-detail-btn-corriger").addEventListener("click", () => {
      if (typeof ouvrirCorrectionArchive === "function") ouvrirCorrectionArchive(detail.sourceId);
    });
  } else if (detail.statut === "a_corriger" && detail.source === "document_fournisseur") {
    // Montant HT/TTC manquant sur une facture reçue par e-mail/Morgane ou
    // scannée (jamais d'archive_comptable, cas ci-dessus) : reprend tel quel
    // le PATCH .../montant déjà existant (saisirMontantFacture). Après
    // correction, le panneau se recharge et le statut recalculé côté serveur
    // affiche alors automatiquement, selon le cas, le bouton "Envoyer à
    // Dext" (document pas encore envoyé) ou plus aucune action de renvoi
    // (déjà envoyé - voir dejaEnvoyeeDext, aucun accès direct à Dext pour
    // corriger là-bas).
    actions.innerHTML = `<button type="button" id="ff-detail-btn-corriger">✏ Renseigner le(s) montant(s)</button><button type="button" class="ghost" onclick="ffBasculerOngletDetail('document')">Voir le document</button>`;
    document.getElementById("ff-detail-btn-corriger").addEventListener("click", (ev) =>
      ffSaisirMontant(detail.sourceId, ev.currentTarget, detail.montantHT, detail.montantTTC)
    );
  } else {
    actions.innerHTML = `<button type="button" class="ghost" onclick="ffBasculerOngletDetail('document')">Voir le document</button>`;
  }

  // "Supprimer" : uniquement pour un document issu de Gmail (source
  // "document_fournisseur") - jamais une archive comptable, qui a son
  // propre circuit de suppression dedie. Demande explicite de
  // l'utilisateur : des factures de VENTE (emises par Atelier Brochant a
  // ses propres clients, pas des achats) se retrouvaient a tort dans cette
  // liste sans aucun moyen de les retirer (voir estExpediteurLaBoiteConnectee
  // cote serveur, qui evite que ca se reproduise a l'avenir - ceci permet de
  // nettoyer les fiches deja creees avant ce correctif).
  if (detail.source === "document_fournisseur") {
    // insertAdjacentHTML (jamais actions.innerHTML += "...") : "+=" relit et
    // reconstruit TOUS les noeuds de actions, y compris les boutons ajoutes
    // juste au-dessus (#ff-detail-btn-valider / #ff-detail-btn-corriger),
    // ce qui detache silencieusement leur addEventListener - bug reel
    // trouve en testant ce correctif (le bouton "Envoyer à Dext" ne
    // repondait plus du tout une fois "Supprimer" ajoute a cote).
    actions.insertAdjacentHTML(
      "beforeend",
      `<button type="button" class="ghost" onclick="ffSupprimerDocument('${detail.sourceId}', ${detail.statut === "validee"}, this)">Supprimer</button>`
    );
  }

  // Bouton de retour : uniquement quand ce panneau a ete ouvert depuis la
  // fiche fournisseur (voir ffOuvrirDetail/frnOuvrirFactureDetail) - jamais
  // en ouvrant directement depuis l'ecran "Factures fournisseurs".
  if (ffEtat.retourFournisseurId) {
    actions.insertAdjacentHTML("afterbegin", `<button type="button" class="ghost" onclick="ffRetourFournisseur()">← Retour au fournisseur</button>`);
  }

  if (ffEtat.detailOnglet === "document") ffChargerDocumentDetail();
}

async function ffSupprimerDocument(documentId, dejaEnvoye, bouton) {
  const message = dejaEnvoye
    ? "Cette facture a deja ete envoyee a Dext. Cette suppression retire uniquement le suivi dans Copilote Atelier Brochant, PAS la facture dans Dext (l'application n'a pas d'acces direct a Dext, seulement a son adresse e-mail d'import) : si elle y a ete ajoutee par erreur, supprimez-la aussi directement dans Dext. Continuer ?"
    : "Supprimer ce document ? Cette action est definitive.";
  if (!confirm(message)) return;
  if (bouton) {
    bouton.disabled = true;
    bouton.textContent = "Suppression…";
  }
  try {
    const res = await fetch(`/api/documents-fournisseurs/${documentId}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Suppression impossible.");
    }
    ffFermerDetail();
    await chargerFacturesFournisseursUnifiees();
  } catch (err) {
    if (bouton) {
      bouton.disabled = false;
      bouton.textContent = "Supprimer";
    }
    alert(err.message);
  }
}
window.ffSupprimerDocument = ffSupprimerDocument;

function ffChargerDocumentDetail() {
  if (!ffDetailCourant) return;
  const conteneur = document.getElementById("ff-detail-document");
  const url =
    ffDetailCourant.source === "document_fournisseur"
      ? `/api/documents-fournisseurs/${ffDetailCourant.sourceId}/document`
      : `/api/archives-comptables/${ffDetailCourant.sourceId}/fichier`;
  if (ffDetailCourant.mimeType === "application/pdf") {
    afficherPdfDansConteneur(conteneur, url, ffDetailCourant.fichierNom);
  } else {
    conteneur.innerHTML = `<img src="${echapper(url)}" alt="Document" style="max-width:100%;border-radius:10px;border:1px solid var(--line);" />`;
  }
}

// Meme saisie (prompts + validation) que saisirMontantFacture ci-dessus,
// mais pour le panneau de detail "Factures fournisseurs" : au succes, on
// recharge le panneau (statut recalcule cote serveur) et la liste, plutot
// que de corriger des noeuds DOM specifiques a l'autre ecran.
async function ffSaisirMontant(documentId, bouton, montantHTActuel, montantTTCActuel) {
  const saisieHT = prompt(
    "Montant HT de cette facture (en euros, laissez vide pour ne pas le renseigner) :",
    montantHTActuel != null ? String(montantHTActuel).replace(".", ",") : ""
  );
  if (saisieHT === null) return;
  const saisieTTC = prompt(
    "Montant TTC de cette facture (en euros, laissez vide pour ne pas le renseigner) :",
    montantTTCActuel != null ? String(montantTTCActuel).replace(".", ",") : ""
  );
  if (saisieTTC === null) return;

  const montantHT = saisieHT.trim() === "" ? null : Number(saisieHT.replace(",", "."));
  const montantTTC = saisieTTC.trim() === "" ? null : Number(saisieTTC.replace(",", "."));
  if (montantHT == null && montantTTC == null) {
    alert("Indiquez au moins un des deux montants.");
    return;
  }
  if ((montantHT != null && (!Number.isFinite(montantHT) || montantHT <= 0)) || (montantTTC != null && (!Number.isFinite(montantTTC) || montantTTC <= 0))) {
    alert("Montant invalide : indiquez un nombre positif (ex. 123,45).");
    return;
  }
  if (bouton) {
    bouton.disabled = true;
    bouton.textContent = "Enregistrement…";
  }
  try {
    const res = await fetch(`/api/documents-fournisseurs/${documentId}/montant`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ montantHT, montantTTC }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Enregistrement impossible.");
    }
    await Promise.all([ffPanneau.ouvrir(`document:${documentId}`), chargerFacturesFournisseursUnifiees()]);
  } catch (err) {
    if (bouton) {
      bouton.disabled = false;
      bouton.textContent = "✏ Renseigner le(s) montant(s)";
    }
    alert(err.message);
  }
}

async function ffValiderDocument(documentId) {
  const bouton = document.getElementById("ff-detail-btn-valider");
  if (bouton) {
    bouton.disabled = true;
    bouton.textContent = "Envoi…";
  }
  try {
    const res = await fetch(`/api/documents-fournisseurs/${documentId}/envoyer`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Envoi impossible.");
    await Promise.all([chargerFacturesFournisseurs(), chargerFacturesDextEnvoyees(), chargerFacturesFournisseursUnifiees()]);
    ffFermerDetail();
  } catch (err) {
    if (bouton) {
      bouton.disabled = false;
      bouton.textContent = "✓ Envoyer à Dext";
    }
    alert(err.message);
  }
}

async function chargerFacturesDextEnvoyees() {
  const res = await fetch("/api/documents-fournisseurs?type=facture&statutDext=envoye");
  facturesDextEnvoyeesBrutes = await res.json();
  afficherFacturesDextEnvoyeesFiltrees();

  const champFiltre = document.getElementById("filtre-dext-fournisseur");
  if (champFiltre && !champFiltre.dataset.initialise) {
    champFiltre.addEventListener("input", afficherFacturesDextEnvoyeesFiltrees);
    champFiltre.dataset.initialise = "1";
  }
}

// Factures en cours (statutDext=a_valider) - meme pattern table+fiches+panneau
// que Factures fournisseurs/Comptabilite (voir creerPanneauDetail) ; chaque
// ecran garde son propre filtre serveur, jamais fusionne.
function encoursConstruireLigneTable(d) {
  const fournisseurNom = d.fournisseur ? d.fournisseur.nom : d.gmailExpediteur || "Expéditeur inconnu";
  const fournisseurAffiche = renduFournisseurOuACompleter(d.fournisseur?.nom || d.gmailExpediteur);
  return `
    <tr class="cab-ligne-cliquable" onclick="encoursOuvrirDetail('${d.id}')">
      <td>${fmtDate(d.dateReceptionMail || d.createdAt)}</td>
      <td><span class="cab-ligne-fournisseur"><span class="cab-avatar-cercle" style="background:${couleurAvatarFournisseur(fournisseurNom)}">${echapper(initialesFournisseur(fournisseurNom))}</span>${fournisseurAffiche}</span></td>
      <td>${echapper(d.numero || "—")}</td>
      <td class="num">${d.montantTTC != null ? fmtMontant(d.montantTTC) : "—"}</td>
      <td>${ffRenduStatutPoint("a_traiter", d.classifiePar === "ia" ? "Classé par IA, à vérifier" : undefined)}</td>
    </tr>`;
}

function encoursConstruireCarteLigne(d) {
  const fournisseurNom = d.fournisseur ? d.fournisseur.nom : d.gmailExpediteur || "Expéditeur inconnu";
  return construireCarteLigne({
    titre: renduFournisseurOuACompleter(d.fournisseur?.nom || d.gmailExpediteur),
    avatarTexte: initialesFournisseur(fournisseurNom),
    avatarCouleur: couleurAvatarFournisseur(fournisseurNom),
    montant: d.montantTTC != null ? echapper(fmtMontant(d.montantTTC)) : "—",
    metaGauche: `${echapper(fmtDate(d.dateReceptionMail || d.createdAt))}${d.numero ? ` · ${echapper(d.numero)}` : ""}`,
    statutHtml: ffRenduStatutPoint("a_traiter", d.classifiePar === "ia" ? "Classé par IA, à vérifier" : undefined),
    onclick: `encoursOuvrirDetail('${d.id}')`,
  });
}

async function chargerFacturesFournisseurs() {
  const res = await fetch("/api/documents-fournisseurs?type=facture&statutDext=a_valider");
  const documents = await res.json();
  const tbody = document.getElementById("encours-tbody");
  const cartes = document.getElementById("encours-cartes");
  const vide = document.getElementById("encours-vide");
  if (!tbody) return;

  etatIndicateurs.facturesFournisseurs = documents.length;
  mettreAJourBadges();

  if (documents.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    return;
  }
  vide.hidden = true;

  // Regroupement automatique par mois de reception (demande explicite de
  // l'utilisateur : retrouver facilement "les factures d'octobre" sans
  // classement manuel) : chaque document rejoint son mois des sa reception,
  // sans aucune action de l'utilisateur. Les documents arrivent deja tries
  // du plus recent au plus ancien (voir /documents-fournisseurs), donc les
  // groupes apparaissent eux aussi du plus recent au plus ancien dans
  // l'ordre ou Map les rencontre.
  const groupes = new Map();
  for (const d of documents) {
    const cle = libelleMoisAnnee(d.dateReceptionMail || d.createdAt);
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(d);
  }

  tbody.innerHTML = [...groupes.entries()]
    .map(
      ([mois, docs]) => `
    <tr class="archive-v2-ligne-groupe-mois"><td colspan="5">${echapper(mois)} <span class="groupe-mois-compte">${docs.length}</span></td></tr>
    ${docs.map((d) => encoursConstruireLigneTable(d)).join("")}`
    )
    .join("");
  cartes.innerHTML = [...groupes.entries()]
    .map(
      ([mois, docs]) => `
    <div class="cab-carte-ligne-entete-groupe">${echapper(mois)} <span class="groupe-mois-compte">${docs.length}</span></div>
    ${docs.map((d) => encoursConstruireCarteLigne(d)).join("")}`
    )
    .join("");
}

/**
 * Panneaux de detail Factures en cours / Envoyees a Dext - meme factory que
 * Factures fournisseurs/Comptabilite (creerPanneauDetail), jamais les memes
 * listes : chaque ecran garde son propre endpoint /api/documents-fournisseurs
 * filtre par statutDext ; seul le DETAIL d'une ligne individuelle reutilise
 * la route de detail unifiee deja existante (/api/factures-fournisseurs/
 * document:<id>/detail), deja capable de servir n'importe quel
 * DocumentFournisseur par id - aucune route nouvelle, aucune fusion de liste.
 */
let encoursDetailCourant = null;
let dextenvDetailCourant = null;

const encoursPanneau = creerPanneauDetail("encours", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/factures-fournisseurs/${encodeURIComponent(`document:${id}`)}/detail`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Facture introuvable.");
    const detail = await res.json();
    encoursDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => encoursRenduDetail(detail),
  chargerDocument: () => encoursChargerDocumentDetail(),
});

const dextenvPanneau = creerPanneauDetail("dextenv", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/factures-fournisseurs/${encodeURIComponent(`document:${id}`)}/detail`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Facture introuvable.");
    const detail = await res.json();
    dextenvDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => dextenvRenduDetail(detail),
  chargerDocument: () => dextenvChargerDocumentDetail(),
});

function encoursBasculerOngletDetail(nom) {
  encoursPanneau.basculerOnglet(nom);
}
window.encoursBasculerOngletDetail = encoursBasculerOngletDetail;

function encoursOuvrirDetail(id) {
  encoursPanneau.ouvrir(id);
}
window.encoursOuvrirDetail = encoursOuvrirDetail;

function encoursFermerDetail() {
  encoursDetailCourant = null;
  encoursPanneau.fermer();
}
window.encoursFermerDetail = encoursFermerDetail;

function dextenvBasculerOngletDetail(nom) {
  dextenvPanneau.basculerOnglet(nom);
}
window.dextenvBasculerOngletDetail = dextenvBasculerOngletDetail;

function dextenvOuvrirDetail(id) {
  dextenvPanneau.ouvrir(id);
}
window.dextenvOuvrirDetail = dextenvOuvrirDetail;

function dextenvFermerDetail() {
  dextenvDetailCourant = null;
  dextenvPanneau.fermer();
}
window.dextenvFermerDetail = dextenvFermerDetail;

// corrigerFournisseurDocument/saisirMontantFacture (definies plus bas,
// "function" hoisted) patchent le DOM via les classes/ids
// `.fournisseur-nom-resolu-${id}`/`#document-ligne-${id}` - absents de ce
// panneau generique : on les laisse agir (le nom se met a jour si une ligne
// correspondante existe ailleurs dans le DOM), puis on rafraichit
// explicitement la liste et on rouvre le panneau pour refleter le resultat,
// plutot que de dupliquer leur logique serveur.
async function encoursCorrigerFournisseur(id, bouton) {
  await corrigerFournisseurDocument(id, bouton);
  await chargerFacturesFournisseurs();
  // encoursPanneau.ouvrir() prefixe deja lui-meme l'id en "document:..."
  // (voir chargerDetail ci-dessous) - un id deja prefixe ici (bug reel
  // corrige au passage, trouve en testant le meme correctif sur l'ecran
  // "Envoyees a Dext") aurait fait echouer la reouverture ("Document
  // introuvable").
  if (!document.getElementById("encours-detail-panneau").hidden) encoursPanneau.ouvrir(id);
}
window.encoursCorrigerFournisseur = encoursCorrigerFournisseur;

async function encoursSaisirMontant(id, bouton, montantHTActuel, montantTTCActuel) {
  await saisirMontantFacture(id, bouton, montantHTActuel, montantTTCActuel);
  await chargerFacturesFournisseurs();
  if (!document.getElementById("encours-detail-panneau").hidden) encoursPanneau.ouvrir(`document:${id}`);
}
window.encoursSaisirMontant = encoursSaisirMontant;

async function dextenvSaisirMontant(id, bouton, montantHTActuel, montantTTCActuel) {
  await saisirMontantFacture(id, bouton, montantHTActuel, montantTTCActuel);
  await chargerFacturesDextEnvoyees();
  if (!document.getElementById("dextenv-detail-panneau").hidden) dextenvPanneau.ouvrir(`document:${id}`);
}
window.dextenvSaisirMontant = dextenvSaisirMontant;

function encoursRenduDetail(detail) {
  document.getElementById("encours-detail-titre").textContent = detail.numero || detail.fichierNom || "Facture";
  const statutSpan = document.getElementById("encours-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = detail.statutDetail || LIBELLES_STATUT_FACTURE_UNIFIEE[detail.statut] || detail.statut;

  const lignes = [
    ["Fournisseur", `<span class="fournisseur-nom-resolu-${detail.sourceId}">${renduFournisseurOuACompleter(detail.fournisseurNom)}</span>`],
    ["Reçue le", echapper(fmtDate(detail.dateReceptionMail || detail.date))],
  ];
  document.getElementById("encours-detail-details").innerHTML = `
    ${lignes.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <div class="cab-detail-ligne" id="document-ligne-${detail.sourceId}"><span>Montant</span><span>${renduMontantFacture({ type: "facture", id: detail.sourceId, montantHT: detail.montantHT, montantTTC: detail.montantTTC }).replace(/saisirMontantFacture\(/g, "encoursSaisirMontant(")}</span></div>`;

  document.getElementById("encours-detail-historique").innerHTML = detail.historique.length
    ? `<ul class="rapprochement-historique">${detail.historique.map((h) => `<li>${echapper(fmtDate(h.date))} — ${echapper(h.libelle)}</li>`).join("")}</ul>`
    : `<p class="liste-vide">Aucun historique disponible.</p>`;

  const actions = document.getElementById("encours-detail-actions");
  actions.innerHTML = `<button type="button" id="encours-detail-btn-envoyer">✓ Envoyer à Dext</button><button type="button" class="ghost" onclick="encoursBasculerOngletDetail('document')">Voir le document</button>`;
  // "Corriger le fournisseur" toujours propose, pas seulement quand le nom
  // est vide : un fournisseur resolu peut etre FAUX (ex. le nom d'une
  // plateforme d'envoi partagee - "e-Facture PA" - plutot que l'entreprise
  // reelle citee dans l'objet du mail), cas reel signale par l'utilisateur.
  actions.insertAdjacentHTML(
    "beforeend",
    `<button type="button" class="ghost bouton-lien" onclick="encoursCorrigerFournisseur('${detail.sourceId}', this)">Corriger le fournisseur</button>`
  );
  document.getElementById("encours-detail-btn-envoyer").addEventListener("click", (e) => envoyerFactureFournisseurVersDext(detail.sourceId, e.currentTarget));
}

function encoursChargerDocumentDetail() {
  if (!encoursDetailCourant) return;
  const conteneur = document.getElementById("encours-detail-document");
  const url = `/api/documents-fournisseurs/${encoursDetailCourant.sourceId}/document`;
  if (encoursDetailCourant.mimeType === "application/pdf") {
    afficherPdfDansConteneur(conteneur, url, encoursDetailCourant.fichierNom);
  } else {
    conteneur.innerHTML = `<img src="${echapper(url)}" alt="Document" style="max-width:100%;border-radius:10px;border:1px solid var(--line);" />`;
  }
}

function dextenvRenduDetail(detail) {
  document.getElementById("dextenv-detail-titre").textContent = detail.numero || detail.fichierNom || "Facture";
  const statutSpan = document.getElementById("dextenv-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = detail.statutDetail || LIBELLES_STATUT_FACTURE_UNIFIEE[detail.statut] || detail.statut;

  const lignes = [
    ["Fournisseur", renduFournisseurOuACompleter(detail.fournisseurNom || detail.gmailExpediteur)],
    ["Envoyée le", echapper(fmtDate(detail.createdAt))],
  ];
  document.getElementById("dextenv-detail-details").innerHTML = `
    ${lignes.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <div class="cab-detail-ligne" id="document-ligne-${detail.sourceId}"><span>Montant</span><span>${renduMontantFacture({ type: "facture", id: detail.sourceId, montantHT: detail.montantHT, montantTTC: detail.montantTTC }).replace(/saisirMontantFacture\(/g, "dextenvSaisirMontant(")}</span></div>`;

  document.getElementById("dextenv-detail-historique").innerHTML = detail.historique.length
    ? `<ul class="rapprochement-historique">${detail.historique.map((h) => `<li>${echapper(fmtDate(h.date))} — ${echapper(h.libelle)}</li>`).join("")}</ul>`
    : `<p class="liste-vide">Aucun historique disponible.</p>`;

  // "Corriger le fournisseur" : meme trou que sur "Factures en cours" avant
  // ce correctif (bouton absent), signale par l'utilisateur sur une facture
  // deja envoyee a Dext ("e-Facture PA" au lieu de "Leroy Merlin France",
  // nom de la plateforme d'envoi partagee plutot que l'entreprise reelle).
  // Toujours propose, jamais seulement quand le nom est vide : un nom
  // resolu peut etre FAUX, pas seulement absent.
  document.getElementById("dextenv-detail-actions").innerHTML = `
    <button type="button" class="ghost" onclick="dextenvBasculerOngletDetail('document')">Voir le document</button>
    <button type="button" class="ghost bouton-lien" id="dextenv-detail-btn-corriger-fournisseur">Corriger le fournisseur</button>`;
  document.getElementById("dextenv-detail-btn-corriger-fournisseur").addEventListener("click", (e) => dextenvCorrigerFournisseur(detail.sourceId, e.currentTarget));
}

async function dextenvCorrigerFournisseur(id, bouton) {
  await corrigerFournisseurDocument(id, bouton);
  await chargerFacturesDextEnvoyees();
  // dextenvPanneau.ouvrir() prefixe deja lui-meme l'id en "document:..."
  // (voir chargerDetail ci-dessus) - jamais le re-prefixer ici.
  if (!document.getElementById("dextenv-detail-panneau").hidden) dextenvPanneau.ouvrir(id);
}
window.dextenvCorrigerFournisseur = dextenvCorrigerFournisseur;

function dextenvChargerDocumentDetail() {
  if (!dextenvDetailCourant) return;
  const conteneur = document.getElementById("dextenv-detail-document");
  const url = `/api/documents-fournisseurs/${dextenvDetailCourant.sourceId}/document`;
  if (dextenvDetailCourant.mimeType === "application/pdf") {
    afficherPdfDansConteneur(conteneur, url, dextenvDetailCourant.fichierNom);
  } else {
    conteneur.innerHTML = `<img src="${echapper(url)}" alt="Document" style="max-width:100%;border-radius:10px;border:1px solid var(--line);" />`;
  }
}

(function initialiserPanneauxDetailFacturesEnCoursEtDext() {
  encoursPanneau.initialiserFermeture();
  document.getElementById("encours-detail-panneau")?.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
    bouton.addEventListener("click", () => encoursBasculerOngletDetail(bouton.dataset.detailOnglet));
  });
  dextenvPanneau.initialiserFermeture();
  document.getElementById("dextenv-detail-panneau")?.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
    bouton.addEventListener("click", () => dextenvBasculerOngletDetail(bouton.dataset.detailOnglet));
  });
})();

// --- Dépenses par fournisseur ----------------------------------------------
//
// Demande explicite de l'utilisateur : "connaître mes dépenses chez les
// fournisseurs... pour savoir ce que représente les dépenses autour de
// l'année chez mes différents fournisseurs", en HT comme en TTC. Fondé sur
// DocumentFournisseur.montantHT/montantTTC (voir depensesFournisseurs.ts) -
// une facture sans l'un de ces montants renseigné (extraction automatique
// infructueuse, pas encore saisie à la main) est explicitement exclue du
// total correspondant plutôt que comptée comme 0 €, pour ne jamais
// sous-estimer silencieusement une dépense réelle.

function libellePeriodeDepense(periode, granularite) {
  if (granularite === "annee") return periode;
  if (granularite === "mois") return libelleMoisAnnee(`${periode}-01`);
  return libelleJour(periode);
}

// Donnees de la derniere requete, mises en cache pour que la recherche par
// nom (demande explicite de l'utilisateur) filtre instantanement sans
// refaire d'appel reseau a chaque frappe.
let derniereDepensesLignes = [];
let derniereDepensesGranularite = "mois";

function rendreDepensesFournisseurs() {
  const resume = document.getElementById("depenses-fournisseurs-resume");
  const detail = document.getElementById("depenses-fournisseurs-detail");
  if (!resume || !detail) return;
  const granularite = derniereDepensesGranularite;
  const recherche = (document.getElementById("depenses-recherche")?.value || "").trim().toLowerCase();
  const lignes = recherche ? derniereDepensesLignes.filter((l) => l.fournisseurNom.toLowerCase().includes(recherche)) : derniereDepensesLignes;

  if (derniereDepensesLignes.length === 0) {
    resume.innerHTML = "";
    detail.innerHTML = `<p class="liste-vide">Aucune facture avec un montant renseigné pour le moment.</p>`;
    return;
  }
  if (lignes.length === 0) {
    resume.innerHTML = "";
    detail.innerHTML = `<p class="liste-vide">Aucun fournisseur ne correspond à "${echapper(recherche)}".</p>`;
    return;
  }

  // Resume : total toutes periodes confondues, par fournisseur, du plus
  // gros au plus petit (sur le TTC) - repond directement a "ce que
  // representent mes depenses chez mes differents fournisseurs".
  const totauxParFournisseur = new Map();
  for (const l of lignes) {
    const cle = l.fournisseurId || l.fournisseurNom;
    const existant = totauxParFournisseur.get(cle) || { nom: l.fournisseurNom, totalHT: 0, totalTTC: 0, nombreSansMontantHT: 0, nombreSansMontantTTC: 0 };
    existant.totalHT += l.totalHT;
    existant.totalTTC += l.totalTTC;
    existant.nombreSansMontantHT += l.nombreSansMontantHT;
    existant.nombreSansMontantTTC += l.nombreSansMontantTTC;
    totauxParFournisseur.set(cle, existant);
  }
  const tous = [...totauxParFournisseur.values()].sort((a, b) => b.totalTTC - a.totalTTC);
  // Separe les fournisseurs sans le moindre montant exploitable (ni HT ni
  // TTC sur toute la periode) - les afficher en tete, tous a "0,00 €",
  // noyait les vrais totaux dans un mur de zeros (signale par
  // l'utilisateur) sans rien apporter : releguees dans un repli replie
  // par defaut plutot que dans le classement principal.
  const avecMontant = tous.filter((f) => f.totalHT > 0 || f.totalTTC > 0);
  const sansMontant = tous.filter((f) => f.totalHT === 0 && f.totalTTC === 0);

  const ligneResume = (f) => `
      <div class="depense-ligne">
        <span class="depense-nom">${echapper(f.nom)}</span>
        <span class="depense-montants">
          <span class="depense-montant-ttc">${fmtMontant(f.totalTTC)}</span>
          <span class="depense-montant-ht">HT ${fmtMontant(f.totalHT)}</span>
          ${
            f.nombreSansMontantHT > 0 || f.nombreSansMontantTTC > 0
              ? `<span class="depense-anomalie">⚠️ ${Math.max(f.nombreSansMontantHT, f.nombreSansMontantTTC)} facture(s) incomplète(s)</span>`
              : ""
          }
        </span>
      </div>`;

  resume.innerHTML =
    (avecMontant.length > 0
      ? avecMontant.map(ligneResume).join("")
      : `<p class="liste-vide">Aucun montant exploitable sur cette période - voir "Récupérer les montants manquants" ci-dessus.</p>`) +
    (sansMontant.length > 0
      ? `<details class="depense-sans-montant">
             <summary>${sansMontant.length} fournisseur(s) sans aucun montant extrait</summary>
             ${sansMontant.map(ligneResume).join("")}
           </details>`
      : "");

  // Detail : par periode, du plus recent au plus ancien (l'API renvoie
  // deja trie du plus ancien au plus recent, regroupe par periode donc
  // inverse ici).
  const groupes = new Map();
  for (const l of lignes) {
    if (!groupes.has(l.periode)) groupes.set(l.periode, []);
    groupes.get(l.periode).push(l);
  }
  detail.innerHTML = [...groupes.entries()]
    .reverse()
    .map(
      ([periode, docs], index) => `
      <details class="fournisseur-documents"${index === 0 ? " open" : ""}>
        <summary>${echapper(libellePeriodeDepense(periode, granularite))}</summary>
        <div>
          ${docs
            .map(
              (l) => `
            <div class="depense-ligne">
              <span class="depense-nom">${echapper(l.fournisseurNom)} <span class="depense-montant-ht">· ${l.nombreFactures} facture(s)</span></span>
              <span class="depense-montants">
                <span class="depense-montant-ttc">${fmtMontant(l.totalTTC)}</span>
                <span class="depense-montant-ht">HT ${fmtMontant(l.totalHT)}</span>
              </span>
            </div>`
            )
            .join("")}
        </div>
      </details>`
    )
    .join("");
}
document.getElementById("depenses-recherche")?.addEventListener("input", rendreDepensesFournisseurs);

async function chargerDepensesFournisseurs() {
  const resume = document.getElementById("depenses-fournisseurs-resume");
  const detail = document.getElementById("depenses-fournisseurs-detail");
  if (!resume || !detail) return;
  const granularite = document.getElementById("depenses-granularite")?.value || "mois";
  try {
    const res = await fetch(`/api/depenses-fournisseurs?granularite=${granularite}`);
    const lignes = await res.json();
    if (!res.ok) throw new Error(lignes.erreur || "Chargement impossible.");
    derniereDepensesLignes = lignes;
    derniereDepensesGranularite = granularite;
    rendreDepensesFournisseurs();
  } catch (err) {
    resume.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
    detail.innerHTML = "";
  }
}
document.getElementById("depenses-granularite")?.addEventListener("change", chargerDepensesFournisseurs);

// Re-extrait les montants HT/TTC des factures deja en base qui n'en ont
// aucun (voir backfillMontantsFacturesSansMontant dans gmailSync.ts) -
// necessaire pour tout document recu AVANT l'introduction de cette
// extraction (la quasi-totalite des factures existantes au moment de ce
// module, signale par l'utilisateur : un mur de "0,00 €" sur chaque
// fournisseur). Ne bloque plus en attendant la fin (voir gmailSync.ts) :
// avec plusieurs centaines de documents et le filet IA (vision...) ajoute
// depuis, l'extraction peut desormais prendre plusieurs minutes, bien au
// dela de ce qu'une requete HTTP peut attendre de maniere fiable - le
// resultat exact (mise a jour/toujours sans montant/erreurs) n'arrive
// qu'a la fin, visible dans le Journal, pas dans cette reponse.
async function backfillMontantsFournisseurs(bouton) {
  const resultatConteneur = document.getElementById("depenses-backfill-resultat");
  bouton.disabled = true;
  const texteInitial = bouton.textContent;
  bouton.textContent = "Lancement…";
  if (resultatConteneur) resultatConteneur.innerHTML = "";
  try {
    const res = await fetch("/api/depenses-fournisseurs/backfill-montants", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Récupération impossible.");
    if (resultatConteneur) {
      resultatConteneur.innerHTML =
        data.traitees > 0
          ? `<p class="aide-inline">${data.traitees} facture(s) en cours de traitement en arrière-plan${data.ignorees > 0 ? ` (${data.ignorees} ignorée(s), document trop ancien ou sans pièce jointe retrouvable)` : ""} — peut prendre plusieurs minutes pour un gros volume, voir le Journal pour le résultat final.</p>`
          : `<p class="aide-inline">Aucune facture à retraiter${data.ignorees > 0 ? ` (${data.ignorees} ignorée(s), document trop ancien ou sans pièce jointe retrouvable)` : ""}.</p>`;
    }
  } catch (err) {
    if (resultatConteneur) resultatConteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  } finally {
    bouton.disabled = false;
    bouton.textContent = texteInitial;
  }
}
window.backfillMontantsFournisseurs = backfillMontantsFournisseurs;

// Rattache retroactivement le fournisseur des factures/avoirs qui n'en ont
// jamais eu (voir backfillFournisseurDocumentsSansFournisseur dans
// gmailSync.ts) - cas reel : un document reclasse en facture depuis le
// centre de validation des anomalies restait "fournisseur non identifie"
// meme quand l'expediteur permettait de le reconnaitre. Synchrone (aucun
// appel Gmail necessaire) : le resultat exact arrive directement dans la
// reponse, pas besoin de consulter le Journal.
async function backfillFournisseurManquant(bouton) {
  const resultatConteneur = document.getElementById("depenses-backfill-fournisseur-resultat");
  bouton.disabled = true;
  const texteInitial = bouton.textContent;
  bouton.textContent = "Lancement…";
  if (resultatConteneur) resultatConteneur.innerHTML = "";
  try {
    const res = await fetch("/api/documents-fournisseurs/backfill-fournisseur", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Rattachement impossible.");
    if (resultatConteneur) {
      resultatConteneur.innerHTML =
        data.total > 0
          ? `<p class="aide-inline">${data.resolues} document(s) sur ${data.total} désormais rattaché(s) à un fournisseur.</p>`
          : `<p class="aide-inline">Aucun document sans fournisseur à rattacher.</p>`;
    }
  } catch (err) {
    if (resultatConteneur) resultatConteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  } finally {
    bouton.disabled = false;
    bouton.textContent = texteInitial;
  }
}
window.backfillFournisseurManquant = backfillFournisseurManquant;

// --- Fournisseurs ---------------------------------------------------------

// Le nom seul ne permet pas de deviner si un expediteur est un vrai
// fournisseur (section 14 : jamais deviner) : la suppression manuelle
// laisse la decision a l'utilisateur, plutot qu'un filtre automatique qui
// se tromperait forcement dans un sens ou dans l'autre. Le serveur refuse
// toute suppression d'un fournisseur ayant deja de vraies factures
// rattachees (voir supprimerFournisseur) : le bouton n'est propose que
// pour les fiches sans facture, ou les documents restent consultables et
// traitables individuellement dans "Anomalies à valider" ci-dessus.
async function supprimerFournisseur(id, bouton) {
  if (!confirm("Supprimer cette fiche fournisseur ? Les documents deja recus ne sont pas supprimes, seul le rattachement disparait.")) return;
  bouton.disabled = true;
  bouton.textContent = "Suppression…";
  try {
    const res = await fetch(`/api/fournisseurs/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Suppression impossible.");
    }
    await chargerFournisseurs();
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = "Supprimer";
    alert(err.message);
  }
}
window.supprimerFournisseur = supprimerFournisseur;

// Corrige le nom d'une fiche (ex. le contact commercial individuel affiche
// a la place de la raison sociale) : fusionne automatiquement cote serveur
// si une fiche du nom cible existe deja, jamais de conflit a gerer ici.
async function renommerFournisseur(id, nomActuel) {
  const nouveauNom = prompt("Nouveau nom du fournisseur :", nomActuel);
  if (!nouveauNom || !nouveauNom.trim() || nouveauNom.trim() === nomActuel) return;
  try {
    const res = await fetch(`/api/fournisseurs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nom: nouveauNom.trim() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Renommage impossible.");
    await chargerFournisseurs();
  } catch (err) {
    alert(err.message);
  }
}
window.renommerFournisseur = renommerFournisseur;

// Libelles des types de document autres que "facture" (voir gmailClassify.ts) :
// avoir/bon_enlevement/releve/devis ne sont jamais transmis a Dext ni
// signales en anomalie (jamais ambigus, jamais a valider), donc totalement
// invisibles sans ce detail - une mauvaise classification (ex. le mot
// "avoir" present incidemment dans une vraie facture) passait inapercue
// jusqu'a ce que l'utilisateur constate qu'une facture recue avait disparu
// sans laisser de trace (signale en production).
const LIBELLE_TYPE_DOCUMENT = {
  facture: "Facture",
  avoir: "Avoir",
  bon_enlevement: "Bon d'enlèvement",
  releve: "Relevé",
  devis: "Devis",
  ambigu: "Non classé",
};

async function chargerDocumentsFournisseur(fournisseurId, conteneur) {
  conteneur.innerHTML = `<p class="aide-inline">Chargement…</p>`;
  try {
    const res = await fetch(`/api/fournisseurs/${fournisseurId}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Chargement impossible.");
    const documents = data.documents || [];
    conteneur.innerHTML =
      documents
        .map(
          (d) => `
      <div class="fournisseur-document-ligne" id="document-ligne-${d.id}">
        <span class="badge badge-palier-neutre">${echapper(LIBELLE_TYPE_DOCUMENT[d.type] || d.type)}</span>
        ${d.classifiePar === "ia" ? `<span class="badge badge-palier-ambre">classé par IA</span>` : ""}
        <span>${echapper(d.fichierNom || "Document")}</span>
        ${d.dateReceptionMail ? `<span class="anomalie-meta">reçu le ${fmtDate(d.dateReceptionMail)}</span>` : ""}
        ${renduMontantFacture(d)}
        <button type="button" class="ghost bouton-lien" onclick="voirDocument('/api/documents-fournisseurs/${d.id}/document')">Voir</button>
        <button type="button" class="ghost bouton-lien" onclick="supprimerDocumentFournisseur('${d.id}', this, ${d.statutDext === "envoye"})">Supprimer</button>
      </div>`
        )
        .join("") || `<p class="aide-inline">Aucun document.</p>`;
  } catch (err) {
    conteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  }
}
window.chargerDocumentsFournisseur = chargerDocumentsFournisseur;

// Supprime un document isole mal rattache a une fiche fournisseur (CV,
// photo, logo...), ou une facture envoyee a Dext par erreur. L'application
// n'a aucun acces a l'API de Dext (seulement a l'adresse e-mail d'import,
// voir envoyerVersDext dans gmailSync.ts) : la suppression ne retire donc
// QUE le suivi local, jamais le document lui-meme dans Dext si celui-ci l'a
// deja recu - d'ou l'avertissement explicite quand dejaEnvoye est vrai.
async function supprimerDocumentFournisseur(id, bouton, dejaEnvoye) {
  const message = dejaEnvoye
    ? "Cette facture a deja ete envoyee a Dext. Cette suppression retire uniquement le suivi dans Copilote Atelier Brochant, PAS la facture dans Dext (l'application n'a pas d'acces direct a Dext, seulement a son adresse e-mail d'import) : si elle y a ete ajoutee par erreur, supprimez-la aussi directement dans Dext. Continuer ?"
    : "Supprimer ce document ? Cette action est definitive.";
  if (!confirm(message)) return;
  bouton.disabled = true;
  bouton.textContent = "Suppression…";
  try {
    const res = await fetch(`/api/documents-fournisseurs/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Suppression impossible.");
    }
    // Retrait direct de la ligne, sans recharger toute la liste des
    // fournisseurs : un rechargement complet refermerait le "Voir les
    // documents" en cours de nettoyage, genant pour supprimer plusieurs
    // documents a la suite.
    document.getElementById(`document-ligne-${id}`)?.remove();
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = "Supprimer";
    alert(err.message);
  }
}
window.supprimerDocumentFournisseur = supprimerDocumentFournisseur;

// Correction manuelle du fournisseur (demande explicite de l'utilisateur :
// un document reclasse manuellement en facture - ex. une photo envoyee a
// soi-meme pour archivage - ne passe jamais par la resolution automatique
// par e-mail et reste "Expéditeur inconnu" indefiniment sans cette action).
async function corrigerFournisseurDocument(id, bouton) {
  const nom = prompt("Nom du fournisseur tel qu'il apparaît sur le document (créé s'il n'existe pas encore) :");
  if (nom === null || !nom.trim()) return;
  bouton.disabled = true;
  try {
    const res = await fetch(`/api/documents-fournisseurs/${id}/fournisseur`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nom: nom.trim() }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Enregistrement impossible.");
    }
    // Remplace le nom affiche et retire le bouton directement, sans
    // recharger toute la liste (meme raisonnement que supprimerDocumentFournisseur
    // ci-dessus) - un nouveau fournisseur peut avoir ete cree, donc
    // rafraichit aussi l'onglet Fournisseurs pour qu'il y apparaisse.
    document.querySelectorAll(`.fournisseur-nom-resolu-${id}`).forEach((el) => {
      el.textContent = nom.trim();
    });
    bouton.remove();
    await chargerFournisseurs();
  } catch (err) {
    bouton.disabled = false;
    alert(err.message);
  }
}
window.corrigerFournisseurDocument = corrigerFournisseurDocument;

// Affichage des montants HT et TTC d'une facture fournisseur (demande
// explicite de l'utilisateur : suivre les depenses par fournisseur, en HT
// comme en TTC) - uniquement pour le type "facture", jamais pour un
// devis/bon d'enlevement/releve ou autre type sans rapport avec une
// depense. Montant non trouve automatiquement (extraireMontantHTFacture/
// extraireMontantTTCFacture, mise en page atypique...) : alerte visible
// plutot qu'un silence qui laisserait croire a tort que cette facture
// represente 0 € de depense dans le module de suivi.
function renduMontantFacture(d) {
  if (d.type !== "facture") return "";
  const ht =
    d.montantHT != null
      ? `<span class="badge badge-ok">HT ${fmtMontant(d.montantHT)}</span>`
      : `<span class="alerte-montant-manquant montant-ht-manquant" title="Le montant HT n'a pas pu être extrait automatiquement de ce document">HT non renseigné</span>`;
  const ttc =
    d.montantTTC != null
      ? `<span class="badge badge-ok">TTC ${fmtMontant(d.montantTTC)}</span>`
      : `<span class="alerte-montant-manquant montant-ttc-manquant" title="Le montant TTC n'a pas pu être extrait automatiquement de ce document">TTC non renseigné</span>`;
  const boutonSaisie =
    d.montantHT == null || d.montantTTC == null
      ? `<button type="button" class="ghost bouton-lien" onclick="saisirMontantFacture('${d.id}', this, ${d.montantHT ?? "null"}, ${d.montantTTC ?? "null"})">Renseigner le(s) montant(s)</button>`
      : "";
  return `${ht} ${ttc} ${boutonSaisie}`;
}

async function saisirMontantFacture(id, bouton, montantHTActuel, montantTTCActuel) {
  const saisieHT = prompt(
    "Montant HT de cette facture (en euros, laissez vide pour ne pas le renseigner) :",
    montantHTActuel != null ? String(montantHTActuel).replace(".", ",") : ""
  );
  if (saisieHT === null) return;
  const saisieTTC = prompt(
    "Montant TTC de cette facture (en euros, laissez vide pour ne pas le renseigner) :",
    montantTTCActuel != null ? String(montantTTCActuel).replace(".", ",") : ""
  );
  if (saisieTTC === null) return;

  const montantHT = saisieHT.trim() === "" ? null : Number(saisieHT.replace(",", "."));
  const montantTTC = saisieTTC.trim() === "" ? null : Number(saisieTTC.replace(",", "."));
  if (montantHT == null && montantTTC == null) {
    alert("Indiquez au moins un des deux montants.");
    return;
  }
  if ((montantHT != null && (!Number.isFinite(montantHT) || montantHT <= 0)) || (montantTTC != null && (!Number.isFinite(montantTTC) || montantTTC <= 0))) {
    alert("Montant invalide : indiquez un nombre positif (ex. 123,45).");
    return;
  }
  bouton.disabled = true;
  try {
    const res = await fetch(`/api/documents-fournisseurs/${id}/montant`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ montantHT, montantTTC }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Enregistrement impossible.");
    }
    // Remplace l'alerte par le montant saisi, sans recharger toute la liste
    // (meme raisonnement que supprimerDocumentFournisseur ci-dessus).
    const ligne = document.getElementById(`document-ligne-${id}`);
    if (ligne) {
      if (montantHT != null) {
        const alerteHT = ligne.querySelector(".montant-ht-manquant");
        if (alerteHT) alerteHT.outerHTML = `<span class="badge badge-ok">HT ${fmtMontant(montantHT)}</span>`;
      }
      if (montantTTC != null) {
        const alerteTTC = ligne.querySelector(".montant-ttc-manquant");
        if (alerteTTC) alerteTTC.outerHTML = `<span class="badge badge-ok">TTC ${fmtMontant(montantTTC)}</span>`;
      }
      if (ligne.querySelector(".montant-ht-manquant") || ligne.querySelector(".montant-ttc-manquant")) {
        bouton.disabled = false;
      } else {
        bouton.remove();
      }
    }
  } catch (err) {
    bouton.disabled = false;
    alert(err.message);
  }
}
window.saisirMontantFacture = saisirMontantFacture;

// Etat de la liste Fournisseurs (recherche/filtre) - persiste tant que la
// page n'est pas rechargee, pour qu'ouvrir une fiche puis revenir en
// arriere (fermer le panneau) retrouve exactement la meme liste filtree
// (demande explicite de l'utilisateur, point 7 de la mission ergonomie).
const frnEtat = { recherche: "", filtre: "" };
let frnFournisseursBruts = [];

function frnConstruireLigneTable(f) {
  return `
    <tr class="cab-ligne-cliquable" onclick="frnOuvrirDetail('${f.id}')">
      <td><span class="cab-ligne-fournisseur"><span class="cab-avatar-cercle" style="background:${couleurAvatarFournisseur(f.nom)}">${echapper(initialesFournisseur(f.nom))}</span>${echapper(f.nom)}</span></td>
      <td class="num">${f.nbFactures}</td>
      <td class="num">${f.nbEnAttente > 0 ? `<span class="badge badge-palier-ambre">${f.nbEnAttente}</span>` : "—"}</td>
      <td>${f.dernierDocumentLe ? fmtDate(f.dernierDocumentLe) : "—"}</td>
    </tr>`;
}

function frnConstruireCarteLigne(f) {
  return construireCarteLigne({
    titre: echapper(f.nom),
    avatarTexte: initialesFournisseur(f.nom),
    avatarCouleur: couleurAvatarFournisseur(f.nom),
    montant: `${f.nbFactures} facture(s)`,
    metaGauche: f.dernierDocumentLe ? `Dernier document le ${fmtDate(f.dernierDocumentLe)}` : "Aucun document",
    statutHtml: f.nbEnAttente > 0 ? `<span class="badge badge-palier-ambre">${f.nbEnAttente} à traiter</span>` : "",
    onclick: `frnOuvrirDetail('${f.id}')`,
  });
}

function frnAfficherListeFiltree() {
  const recherche = frnEtat.recherche.toLowerCase();
  const fournisseurs = frnFournisseursBruts.filter((f) => {
    if (recherche && !f.nom.toLowerCase().includes(recherche)) return false;
    if (frnEtat.filtre === "a_traiter" && f.nbEnAttente === 0) return false;
    return true;
  });

  const tbody = document.getElementById("frn-tbody");
  const cartes = document.getElementById("frn-cartes");
  const vide = document.getElementById("frn-etat-vide");
  if (!tbody) return;

  if (fournisseurs.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    return;
  }
  vide.hidden = true;
  tbody.innerHTML = fournisseurs.map(frnConstruireLigneTable).join("");
  cartes.innerHTML = fournisseurs.map(frnConstruireCarteLigne).join("");
}

async function chargerFournisseurs() {
  const res = await fetch("/api/fournisseurs");
  const fournisseurs = await res.json();
  frnFournisseursBruts = fournisseurs;

  // Suggestions pour le champ "Fournisseur" du scanner de documents papier
  // (voir plus haut) : evite de retaper un nom deja connu, sans empecher
  // d'en saisir un nouveau.
  const datalistScan = document.getElementById("scan-liste-fournisseurs");
  if (datalistScan) datalistScan.innerHTML = fournisseurs.map((f) => `<option value="${echapper(f.nom)}"></option>`).join("");

  frnAfficherListeFiltree();

  const champRecherche = document.getElementById("frn-recherche");
  if (champRecherche && !champRecherche.dataset.initialise) {
    champRecherche.value = frnEtat.recherche;
    champRecherche.addEventListener("input", () => {
      frnEtat.recherche = champRecherche.value;
      frnAfficherListeFiltree();
    });
    champRecherche.dataset.initialise = "1";
  }
  const segments = document.getElementById("frn-segments");
  if (segments && !segments.dataset.initialise) {
    segments.querySelectorAll(".cab-segment").forEach((bouton) => {
      bouton.addEventListener("click", () => {
        frnEtat.filtre = bouton.dataset.filtre;
        segments.querySelectorAll(".cab-segment").forEach((b) => {
          b.classList.toggle("actif", b === bouton);
          b.setAttribute("aria-selected", b === bouton ? "true" : "false");
        });
        frnAfficherListeFiltree();
      });
    });
    segments.dataset.initialise = "1";
  }
}

// ===== Fiche fournisseur (panneau de detail, point 2/3 de la mission
// ergonomie) : deux vues (Factures et documents / Informations), sur le
// meme modele que les autres ecrans (creerPanneauDetail). Reutilise
// listerFacturesFournisseursUnifiees (filtre fournisseurId precis, voir
// facturesFournisseursUnifiees.ts) pour afficher TOUTES les factures du
// fournisseur (Gmail/scan ET import manuel) sans aucune duplication avec
// l'ecran "Factures fournisseurs" - cliquer sur une facture ouvre
// exactement le meme panneau de detail (ffOuvrirDetail), jamais une copie.
let frnDetailCourant = null;
let frnPeriodeSelecteur = null;

const frnPanneau = creerPanneauDetail("frn", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/fournisseurs/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Fournisseur introuvable.");
    const detail = await res.json();
    if (!detail) throw new Error("Fournisseur introuvable.");
    frnDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => frnRenduDetail(detail),
  chargerDocument: () => {},
});

function frnBasculerOngletDetail(nom) {
  frnPanneau.basculerOnglet(nom);
}
window.frnBasculerOngletDetail = frnBasculerOngletDetail;

function frnOuvrirDetail(id, { restaurerPeriode } = {}) {
  frnEtat.restaurerPeriodePour = restaurerPeriode ? id : null;
  frnPanneau.ouvrir(id);
}
window.frnOuvrirDetail = frnOuvrirDetail;

function frnFermerDetail() {
  frnDetailCourant = null;
  frnPeriodeSelecteur = null;
  frnPanneau.fermer();
}
window.frnFermerDetail = frnFermerDetail;

function frnRenduDetail(detail) {
  document.getElementById("frn-detail-titre").textContent = detail.nom;
  const statutSpan = document.getElementById("frn-detail-statut");
  const nbEnAttente = detail.documents.filter((d) => d.statutDext === "a_valider").length;
  statutSpan.innerHTML = nbEnAttente > 0 ? `<span class="badge badge-palier-ambre">${nbEnAttente} à traiter</span>` : "";

  // Vue "Factures et documents" (par defaut) : selecteur de periode commun
  // (meme composant que les autres ecrans) + la liste unifiee de ce seul
  // fournisseur + les documents non-facture (avoir/bon_enlevement/releve/
  // devis/ambigu, absents de l'ecran unifie - voir le commentaire en tete
  // de facturesFournisseursUnifiees.ts).
  const conteneurFactures = document.getElementById("frn-detail-factures");
  conteneurFactures.innerHTML = `
    <div class="cab-toolbar">
      <select id="frn-periode-type" title="Période" aria-label="Choisir la période"></select>
      <span id="frn-periode-secondaire" class="cab-periode-secondaire"></span>
    </div>
    <div id="frn-detail-factures-liste">Chargement…</div>
    <div id="frn-detail-documents-autres"></div>`;

  frnPeriodeSelecteur = creerSelecteurPeriode("frn", {
    defaut: "toutes",
    onChange: (periode) => frnChargerFactures(detail, periode),
  });
  if (frnEtat.restaurerPeriodePour === detail.id && frnEtat.dernierePeriodeEtat) {
    frnPeriodeSelecteur.restaurerEtat(frnEtat.dernierePeriodeEtat);
  }
  frnEtat.restaurerPeriodePour = null;
  frnChargerFactures(detail, frnPeriodeSelecteur ? frnPeriodeSelecteur.resoudre() : {});

  const documentsAutres = detail.documents.filter((d) => d.type !== "facture");
  document.getElementById("frn-detail-documents-autres").innerHTML = documentsAutres.length
    ? `<h4 class="cab-sous-titre">Autres documents (avoirs, bons d'enlèvement, relevés, devis…)</h4>
       <div class="cab-liste-compacte">${documentsAutres.map(frnConstruireLigneDocumentAutre).join("")}</div>`
    : "";

  // Vue "Informations" : donnees de fiche + actions de gestion existantes
  // (demande explicite : regrouper ici Renommer, et par extension la
  // suppression de la fiche elle-meme - jamais dans le pied persistant,
  // visible meme en consultant les factures, pour une action aussi rare
  // et sensible).
  const peutSupprimer = detail.documents.filter((d) => d.type === "facture").length === 0;
  document.getElementById("frn-detail-informations").innerHTML = `
    <div class="cab-detail-ligne"><span>Nom</span><span>${echapper(detail.nom)}</span></div>
    <div class="cab-detail-ligne"><span>Mode de réception</span><span>${echapper(detail.modeReception || "E-mail (Gmail)")}</span></div>
    <div class="cab-detail-ligne"><span>Factures</span><span>${detail.documents.filter((d) => d.type === "facture").length}</span></div>
    <div class="cab-detail-ligne"><span>Documents au total</span><span>${detail.documents.length}</span></div>
    <div class="cab-detail-actions-secondaires">
      <button type="button" class="ghost" id="frn-detail-btn-renommer">${icone("crayon")} Renommer le fournisseur</button>
      ${
        peutSupprimer
          ? `<button type="button" class="ghost" id="frn-detail-btn-supprimer">${icone("corbeille")} Supprimer la fiche</button>`
          : `<p class="aide-inline">Fiche non supprimable : au moins une facture réelle y est rattachée.</p>`
      }
    </div>`;
  document.getElementById("frn-detail-btn-renommer").addEventListener("click", async () => {
    await renommerFournisseurEtRafraichir(detail.id, detail.nom);
  });
  if (peutSupprimer) {
    document.getElementById("frn-detail-btn-supprimer").addEventListener("click", async (e) => {
      await supprimerFournisseur(detail.id, e.currentTarget);
      if (!document.getElementById("frn-detail-btn-supprimer")) frnFermerDetail();
    });
  }

  document.getElementById("frn-detail-actions").innerHTML = "";
}

/** Reutilise exactement le meme panneau de detail que l'ecran "Factures fournisseurs" (ffOuvrirDetail) - jamais de duplication de donnees/presentation. */
async function frnChargerFactures(fournisseurDetail, periode) {
  const conteneur = document.getElementById("frn-detail-factures-liste");
  if (!conteneur) return;
  conteneur.innerHTML = `<p class="aide-inline">Chargement…</p>`;
  try {
    const params = new URLSearchParams({ fournisseurId: fournisseurDetail.id, fournisseurNomExact: fournisseurDetail.nom });
    if (periode?.dateDebut) params.set("dateDebut", periode.dateDebut);
    if (periode?.dateFin) params.set("dateFin", periode.dateFin);
    const res = await fetch(`/api/factures-fournisseurs?${params.toString()}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Chargement impossible.");
    const resultat = await res.json();
    conteneur.innerHTML = resultat.factures.length
      ? `<div class="cab-liste-compacte">${resultat.factures
          .map(
            (f) => `
          <div class="cab-ligne-cliquable cab-liste-compacte-ligne" onclick="frnOuvrirFactureDetail('${f.id}', '${fournisseurDetail.id}')">
            <span>${f.date ? fmtDate(f.date) : "—"}</span>
            <span>${echapper(f.numero || f.fichierNom || "Facture")}</span>
            <span class="num">${f.montantTTC != null ? fmtMontant(f.montantTTC) : "—"}</span>
            ${ffRenduStatutPoint(f.statut, f.statutDetail)}
          </div>`
          )
          .join("")}</div>`
      : `<p class="liste-vide">Aucune facture pour cette période.</p>`;
  } catch (err) {
    conteneur.innerHTML = `<p class="liste-vide">Erreur : ${echapper(err.message)}</p>`;
  }
}

function frnConstruireLigneDocumentAutre(d) {
  return `
    <div class="cab-liste-compacte-ligne">
      <span class="badge badge-palier-neutre">${echapper(LIBELLE_TYPE_DOCUMENT[d.type] || d.type)}</span>
      <span>${echapper(d.fichierNom || "Document")}</span>
      ${d.dateReceptionMail ? `<span class="aide-inline">${fmtDate(d.dateReceptionMail)}</span>` : ""}
      <button type="button" class="ghost bouton-lien" onclick="voirDocument('/api/documents-fournisseurs/${d.id}/document')">Voir</button>
      <button type="button" class="ghost bouton-lien" onclick="frnMenuDocument('${d.id}', this)">⋮</button>
    </div>`;
}

/** Navigue de la fiche fournisseur vers le panneau de detail d'UNE facture, en conservant la periode choisie pour le retour (point 7 de la mission). */
function frnOuvrirFactureDetail(factureId, fournisseurId) {
  frnEtat.dernierePeriodeEtat = frnPeriodeSelecteur ? frnPeriodeSelecteur.obtenirEtat() : null;
  frnFermerDetail();
  ffOuvrirDetail(factureId, { retourFournisseurId: fournisseurId });
}
window.frnOuvrirFactureDetail = frnOuvrirFactureDetail;

// Menu contextuel "⋮" (point 4 de la mission, meme organisation appliquee
// aux documents non-facture de la fiche fournisseur) : regroupe Supprimer
// et toute action secondaire deja existante, jamais visible directement
// dans la liste et jamais declenche par un simple clic repete sur la ligne.
/**
 * Menu contextuel generique "⋮" (point 4 de la mission ergonomie) : regroupe
 * des actions secondaires jamais visibles directement dans une liste et
 * jamais declenchees par un simple clic repete - un seul bouton ⋮ ouvre le
 * menu, un clic en dehors le referme. `versLeHaut` : ancre le menu au-dessus
 * du bouton plutot qu'en dessous (pied de panneau, en bas de l'ecran).
 */
function ouvrirMenuContextuel(bouton, itemsHtml, { versLeHaut = false } = {}) {
  document.querySelectorAll(".cab-menu-contextuel").forEach((m) => m.remove());
  const menu = document.createElement("div");
  menu.className = `cab-menu-contextuel${versLeHaut ? " cab-menu-contextuel-haut" : ""}`;
  menu.innerHTML = itemsHtml;
  bouton.insertAdjacentElement("afterend", menu);
  const fermer = (e) => {
    if (!menu.contains(e.target) && e.target !== bouton) {
      menu.remove();
      document.removeEventListener("click", fermer, true);
    }
  };
  document.addEventListener("click", fermer, true);
  return menu;
}

function frnMenuDocument(documentId, bouton) {
  ouvrirMenuContextuel(bouton, `<button type="button" class="cab-menu-item-danger" onclick="frnSupprimerDocument('${documentId}')">${icone("corbeille")} Supprimer</button>`);
}
window.frnMenuDocument = frnMenuDocument;

async function frnSupprimerDocument(documentId) {
  document.querySelectorAll(".cab-menu-contextuel").forEach((m) => m.remove());
  const dejaEnvoye = frnDetailCourant?.documents.find((d) => d.id === documentId)?.statutDext === "envoye";
  const bidon = { disabled: false, textContent: "", remove() {} };
  await supprimerDocumentFournisseur(documentId, bidon, dejaEnvoye);
  if (frnDetailCourant) frnPanneau.ouvrir(frnDetailCourant.id);
}
window.frnSupprimerDocument = frnSupprimerDocument;

/** Renomme puis rafraichit a la fois la fiche ouverte et la liste Fournisseurs - reutilise renommerFournisseur tel quel (meme logique serveur). */
async function renommerFournisseurEtRafraichir(id, nomActuel) {
  await renommerFournisseur(id, nomActuel);
  if (frnDetailCourant && document.getElementById("frn-detail-panneau")?.classList.contains("ouvert")) {
    frnPanneau.ouvrir(id);
  }
}

(function initialiserPanneauDetailFournisseur() {
  frnPanneau.initialiserFermeture();
  const panneau = document.getElementById("frn-detail-panneau");
  if (panneau) {
    panneau.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      bouton.addEventListener("click", () => frnBasculerOngletDetail(bouton.dataset.detailOnglet));
    });
  }
})();

// --- Relances -----------------------------------------------------------

const LIBELLE_PALIER_CLASSE = { rappel: "neutre", relance: "ambre", mise_en_demeure: "critique" };

async function envoyerRelance(factureId, bouton) {
  const texteInitial = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = "Envoi…";
  try {
    const res = await fetch(`/api/relances/${factureId}/envoyer`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      bouton.textContent = "Erreur";
      alert(data.erreur || "Echec de l'envoi.");
      bouton.disabled = false;
      bouton.textContent = texteInitial;
      return;
    }
    await chargerRelances();
  } catch (err) {
    bouton.disabled = false;
    bouton.textContent = texteInitial;
    alert(err.message);
  }
}
window.envoyerRelance = envoyerRelance;

async function chargerRelances() {
  const res = await fetch("/api/relances");
  const relances = await res.json();
  const liste = document.getElementById("liste-relances");

  etatIndicateurs.relances = relances.length;
  mettreAJourBadges();

  if (relances.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucune relance à envoyer pour le moment.</p>`;
    return;
  }

  liste.innerHTML = relances
    .map((r) => {
      const classePalier = LIBELLE_PALIER_CLASSE[r.palier.id] || "neutre";
      const boutonEnvoi = r.clientEmail
        ? `<button type="button" class="ghost" onclick="envoyerRelance('${r.factureId}', this)">Envoyer</button>`
        : `<span class="aide-inline">E-mail client inconnu</span>`;
      return `
    <div class="relance-carte">
      <div class="relance-entete">
        <span class="badge badge-palier-${classePalier}">${echapper(r.palier.libelle)}</span>
        <span class="relance-retard">${r.joursRetard} j de retard</span>
      </div>
      <div class="relance-corps">
        <div class="relance-client">${echapper(r.clientNom)} — ${echapper(r.reference)}</div>
        <div class="anomalie-meta">${fmtMontant(r.resteAPercevoir)} restant · échéance ${fmtDate(r.dateEcheance)}</div>
      </div>
      <details class="relance-details">
        <summary>Voir le texte proposé</summary>
        <p><strong>${echapper(r.objet)}</strong></p>
        <p>${echapper(r.corps)}</p>
      </details>
      <div class="relance-actions">${boutonEnvoi}</div>
    </div>`;
    })
    .join("");
}

// --- Bilan de sante ---------------------------------------------------------

document.getElementById("btn-generer-bilan").addEventListener("click", async () => {
  const zone = document.getElementById("contenu-bilan");
  zone.hidden = false;
  zone.textContent = "Generation en cours…";
  try {
    const res = await fetch("/api/bilan-sante/apercu");
    zone.textContent = await res.text();
  } catch (err) {
    zone.textContent = `Erreur : ${err.message}`;
  }
});

document.getElementById("btn-envoyer-bilan").addEventListener("click", async (e) => {
  const bouton = e.currentTarget;
  bouton.disabled = true;
  const texteInitial = bouton.textContent;
  bouton.textContent = "Envoi…";
  try {
    const res = await fetch("/api/bilan-sante/envoyer", { method: "POST" });
    const data = await res.json();
    bouton.textContent = res.ok ? "Envoye !" : `Erreur : ${data.erreur}`;
  } catch (err) {
    bouton.textContent = `Erreur : ${err.message}`;
  } finally {
    setTimeout(() => {
      bouton.textContent = texteInitial;
      bouton.disabled = false;
    }, 2500);
  }
});

// --- Journal ---------------------------------------------------------------
//
// Les planificateurs automatiques (synchronisation Gmail, recapitulatif
// quotidien, synchronisation Stripe) journalisent desormais aussi leurs
// echecs en base (pas seulement dans les logs du serveur, inaccessibles
// sans acces SSH) : cette section les rend visibles directement dans
// l'application. Root cause reelle d'une panne silencieuse constatee en
// production (plus de recapitulatif depuis plusieurs jours, factures non
// traitees) : le jeton Google expire automatiquement au bout de 7 jours
// tant que l'ecran de consentement OAuth reste en statut "Testing" (voir
// docs/mise-en-service.md section 3) - jusqu'ici invisible car /api/gmail/status
// ne verifiait pas la validite reelle du jeton, seulement sa presence.

function classeJournal(evenement) {
  return /erreur|echec|non_envoye/.test(evenement) ? "badge-echec" : "badge-ok";
}

async function chargerJournal() {
  const res = await fetch("/api/journal");
  const journal = await res.json();
  const liste = document.getElementById("liste-journal");

  if (journal.length === 0) {
    liste.innerHTML = `<p class="liste-vide">Aucun evenement journalise.</p>`;
    return;
  }

  liste.innerHTML = journal
    .slice(0, 30)
    .map(
      (j) => `
    <div class="fournisseur-document-ligne">
      <span class="badge ${classeJournal(j.evenement)}">${echapper(j.evenement)}</span>
      <span class="anomalie-meta">${fmtDate(j.horodatage)}</span>
      ${j.action ? `<span>${echapper(j.action)}</span>` : ""}
      ${j.resultat ? `<span class="anomalie-meta">${echapper(j.resultat)}</span>` : ""}
    </div>`
    )
    .join("");
}

// --- Réalisations (galerie photos pour les prestataires externes) --------
//
// Demande explicite de l'utilisateur (novembre 2026) : il envoyait a la
// main par WhatsApp des photos de chantiers a deux prestataires externes
// (Google Maps/avis, site/referencement), en choisissant a chaque fois qui
// devait recevoir quoi. Remplace par un upload unique ici, avec le choix de
// l'activite (donc du prestataire) au moment de l'envoi - chaque lundi
// matin, un lien de galerie est envoye automatiquement au prestataire
// concerne si de nouvelles photos existent pour son activite (voir
// realisations.ts).

let activitesRealisationsCache = [];

// Compression cote client avant envoi (demande explicite de l'utilisateur :
// "ça met énormément de temps, c'est pas fluide du tout") : une photo de
// téléphone récent pèse souvent 5 à 15 Mo, jamais necessaire pour une
// galerie consultee a l'ecran - meme principe que la piece jointe envoyee a
// Morgane (voir morgane.js), limite de cote plus genereuse ici (2000px,
// contre 1800 pour un simple document de travail) car ces photos restent
// affichees en galerie, parfois ouvertes en grand par le prestataire.
// Retombe sur le fichier d'origine si la compression echoue pour une
// raison quelconque (format non decodable par le navigateur...) plutot que
// de bloquer tout l'envoi pour une seule photo.
const REALISATIONS_COTE_MAX = 2000;
function compresserPhotoRealisation(fichier) {
  return new Promise((resolve) => {
    const urlObjet = URL.createObjectURL(fichier);
    const image = new Image();
    image.onload = () => {
      let { width, height } = image;
      if (width > REALISATIONS_COTE_MAX || height > REALISATIONS_COTE_MAX) {
        const ratio = Math.min(REALISATIONS_COTE_MAX / width, REALISATIONS_COTE_MAX / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0, width, height);
      URL.revokeObjectURL(urlObjet);
      canvas.toBlob(
        (blob) => resolve(blob ? { blob, nom: fichier.name.replace(/\.[^.]+$/, "") + ".jpg" } : { blob: fichier, nom: fichier.name }),
        "image/jpeg",
        0.82
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(urlObjet);
      resolve({ blob: fichier, nom: fichier.name });
    };
    image.src = urlObjet;
  });
}

async function chargerActivitesRealisations() {
  const conteneur = document.getElementById("liste-activites-realisations");
  // Cases a cocher plutot qu'un <select> a choix unique (demande explicite
  // de l'utilisateur : pouvoir envoyer le meme lot de photos a plusieurs
  // destinataires - ex. Jonathan ET Stéphane - d'un seul coup, au lieu de
  // refaire tout l'envoi une seconde fois).
  const groupeDestinataires = document.getElementById("realisations-destinataires");
  if (!conteneur) return;
  try {
    const res = await fetch("/api/realisations/activites");
    const activites = await res.json();
    if (!res.ok) throw new Error(activites.erreur || "Chargement impossible.");
    activitesRealisationsCache = activites;

    conteneur.innerHTML = activites
      .map(
        (a) => `
      <div class="depense-ligne">
        <span class="depense-nom">${echapper(a.nom)} <span class="depense-montant-ht">· ${a._count.photos} photo(s)</span></span>
        <span class="depense-montants" style="align-items:flex-end">
          <button type="button" class="ghost bouton-lien" onclick="modifierEmailActiviteRealisation('${a.id}', '${echapper(a.email)}', this)">${echapper(a.email)}</button>
          <button type="button" class="ghost bouton-lien" onclick="copierLienGalerieRealisation('${a.tokenGalerie}', this)">Copier le lien de la galerie</button>
        </span>
      </div>`
      )
      .join("");

    // Rempli une seule fois (comme l'ancien <select>) : ne pas decocher les
    // choix de l'utilisateur si cette fonction est rappelee apres un envoi.
    if (groupeDestinataires && groupeDestinataires.querySelectorAll('input[type="checkbox"]').length === 0) {
      groupeDestinataires.insertAdjacentHTML(
        "beforeend",
        activites
          .map(
            (a) => `
        <label><input type="checkbox" name="realisations-destinataire" value="${a.id}" checked /> ${echapper(a.nom)}</label>`
          )
          .join("")
      );
    }
  } catch (err) {
    conteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  }
}

async function modifierEmailActiviteRealisation(id, emailActuel, bouton) {
  const nouvelEmail = prompt("Adresse e-mail du prestataire pour cette activité :", emailActuel);
  if (!nouvelEmail || !nouvelEmail.trim() || nouvelEmail.trim() === emailActuel) return;
  bouton.disabled = true;
  try {
    const res = await fetch(`/api/realisations/activites/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: nouvelEmail.trim() }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Enregistrement impossible.");
    }
    await chargerActivitesRealisations();
  } catch (err) {
    bouton.disabled = false;
    alert(err.message);
  }
}
window.modifierEmailActiviteRealisation = modifierEmailActiviteRealisation;

async function copierLienGalerieRealisation(token, bouton) {
  const lien = `${location.origin}/galerie-realisations/${token}`;
  try {
    await navigator.clipboard.writeText(lien);
    const texteInitial = bouton.textContent;
    bouton.textContent = "Lien copié !";
    setTimeout(() => (bouton.textContent = texteInitial), 2000);
  } catch {
    prompt("Copiez ce lien :", lien);
  }
}
window.copierLienGalerieRealisation = copierLienGalerieRealisation;

async function chargerPhotosRealisations() {
  const conteneur = document.getElementById("liste-photos-realisations");
  if (!conteneur) return;
  try {
    const res = await fetch("/api/realisations");
    const photos = await res.json();
    if (!res.ok) throw new Error(photos.erreur || "Chargement impossible.");
    conteneur.innerHTML =
      photos
        .map(
          (p) => `
      <div class="fournisseur-document-ligne" id="photo-realisation-${p.id}">
        <img src="/media-publics/realisations/${encodeURIComponent(p.fichierNom)}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:6px" />
        <span class="badge badge-palier-neutre">${echapper(p.activite.nom)}</span>
        ${p.chantierNom ? `<span>${echapper(p.chantierNom)}</span>` : ""}
        <span class="anomalie-meta">${fmtDate(p.createdAt)}</span>
        <button type="button" class="ghost bouton-lien" onclick="supprimerPhotoRealisation('${p.id}', this)">Supprimer</button>
      </div>`
        )
        .join("") || `<p class="aide-inline">Aucune photo pour le moment.</p>`;
  } catch (err) {
    conteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  }
}

async function supprimerPhotoRealisation(id, bouton) {
  if (!confirm("Supprimer cette photo ?")) return;
  bouton.disabled = true;
  try {
    const res = await fetch(`/api/realisations/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Suppression impossible.");
    }
    document.getElementById(`photo-realisation-${id}`)?.remove();
    await chargerActivitesRealisations();
  } catch (err) {
    bouton.disabled = false;
    alert(err.message);
  }
}
window.supprimerPhotoRealisation = supprimerPhotoRealisation;

// Envoie un lot de photos deja compressees (voir compresserPhotoRealisation)
// a UNE activite, avec suivi de progression - extrait de l'ancien gestionnaire
// de soumission pour etre rappele plusieurs fois (une fois par destinataire
// coche), sans dupliquer la compression a chaque appel.
function envoyerPhotosVersActivite(activiteId, photosCompressees, chantierNom, onProgression) {
  const donnees = new FormData();
  donnees.append("activiteId", activiteId);
  if (chantierNom) donnees.append("chantierNom", chantierNom);
  for (const { blob, nom } of photosCompressees) donnees.append("photos", blob, nom);

  // XMLHttpRequest plutot que fetch (demande explicite de l'utilisateur :
  // aucune indication de duree/avancement pendant l'envoi de plusieurs
  // photos, "extremement long" sans le moindre repere) - fetch n'expose
  // aucun evenement de progression sur l'envoi d'un corps de requete,
  // contrairement a XMLHttpRequest.upload.onprogress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/realisations");
    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable) onProgression(Math.round((e.loaded / e.total) * 100));
    });
    xhr.addEventListener("load", () => {
      let reponse;
      try {
        reponse = JSON.parse(xhr.responseText);
      } catch {
        return reject(new Error("Réponse invalide du serveur."));
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(reponse);
      else reject(new Error(reponse.erreur || "Échec de l'envoi."));
    });
    xhr.addEventListener("error", () => reject(new Error("Échec de l'envoi (connexion interrompue).")));
    xhr.send(donnees);
  });
}

const formRealisations = document.getElementById("form-realisations");
if (formRealisations) {
  formRealisations.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultatDiv = document.getElementById("resultat-realisations");
    const champFichiers = document.getElementById("realisations-fichiers");
    const chantierNom = document.getElementById("realisations-chantier").value.trim();
    const destinataires = [...document.querySelectorAll('input[name="realisations-destinataire"]:checked')].map((c) => ({
      id: c.value,
      nom: activitesRealisationsCache.find((a) => a.id === c.value)?.nom || "",
    }));
    if (!champFichiers.files.length) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> Choisissez au moins une photo.`;
      return;
    }
    if (destinataires.length === 0) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> Choisissez au moins un destinataire.`;
      return;
    }

    try {
      // Compression une seule fois pour tous les destinataires (jamais
      // refaite par envoi) : les photos compressees (blobs en memoire) sont
      // simplement reutilisees dans chaque FormData envoye ci-dessous.
      resultatDiv.innerHTML = `<div>Préparation de ${champFichiers.files.length} photo(s)…</div>`;
      const photosCompressees = await Promise.all([...champFichiers.files].map(compresserPhotoRealisation));

      let totalAjoutees = 0;
      for (const [index, destinataire] of destinataires.entries()) {
        const prefixe = destinataires.length > 1 ? `Destinataire ${index + 1}/${destinataires.length} (${echapper(destinataire.nom)}) — ` : "";
        const data = await envoyerPhotosVersActivite(destinataire.id, photosCompressees, chantierNom, (pourcentage) => {
          resultatDiv.innerHTML = `
            <div>${prefixe}Envoi en cours… ${pourcentage}% (${champFichiers.files.length} photo(s))</div>
            <div class="barre-progression-upload"><div class="barre-progression-upload-remplissage" style="width:${pourcentage}%"></div></div>`;
        });
        totalAjoutees += data.length;
      }
      resultatDiv.innerHTML = `${totalAjoutees} photo(s) ajoutée(s) pour ${destinataires.length} destinataire(s).`;
      formRealisations.reset();
      // reset() recoche les cases a leur etat "checked" d'origine (toutes,
      // voir chargerActivitesRealisations) - comportement voulu, pas besoin
      // de les re-sélectionner a chaque nouvel envoi.
      await Promise.all([chargerActivitesRealisations(), chargerPhotosRealisations()]);
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

// --- Visio (devis a distance) ----------------------------------------------
//
// Demande explicite de l'utilisateur : un client appelle sans rendez-vous
// sur place et veut un devis a distance, en voyant le client sans jamais
// etre vu. La video a sens unique n'est pas une simple convention de ce
// code : le jeton LiveKit de l'utilisateur ne PEUT publier que son micro
// (restriction posee cote serveur, voir genererJetonUtilisateur dans
// src/services/visio.ts) - ce fichier n'essaie donc jamais d'activer une
// camera locale, meme par erreur ca serait refuse par LiveKit. Aucun modele
// "Devis" n'existe dans cette base (les devis se font dans Synec,
// logiciel tiers) : le seul resultat durable d'un appel est le PDF
// recapitulatif des captures, telechargeable depuis l'historique.

let visioRoomActuelle = null;
let visioSessionActuelle = null;
let visioConteneurAudio = null;
let visioMesureEtat = null;

const visioEtat = { page: 1, parPage: 25, statut: "", recherche: "", dateDebut: "", dateFin: "", archive: false, detailId: null, detailOnglet: "details" };
let visioPeriodeSelecteur = null;
let visioDetailCourant = null;

const LIBELLES_STATUT_VISIO = { en_attente: "En attente", en_cours: "En cours", terminee: "Terminée" };

function visioRenduStatutPoint(statut) {
  return `<span class="cab-statut-point cab-statut-${statut}">${echapper(LIBELLES_STATUT_VISIO[statut] || statut)}</span>`;
}

async function chargerSessionsVisio() {
  if (!document.getElementById("visio-tbody")) return;
  const params = new URLSearchParams();
  if (visioEtat.statut) params.set("statut", visioEtat.statut);
  if (visioEtat.recherche) params.set("recherche", visioEtat.recherche);
  if (visioEtat.dateDebut) params.set("dateDebut", visioEtat.dateDebut);
  if (visioEtat.dateFin) params.set("dateFin", visioEtat.dateFin);
  if (visioEtat.archive) params.set("archive", "1");
  params.set("page", String(visioEtat.page));
  params.set("parPage", String(visioEtat.parPage));

  const res = await fetch(`/api/visio/sessions?${params.toString()}`);
  const resultat = await res.json();

  document.getElementById("visio-compte-toutes").textContent = `(${resultat.compteurs.enAttente + resultat.compteurs.enCours + resultat.compteurs.terminees})`;
  document.getElementById("visio-compte-en_attente").textContent = `(${resultat.compteurs.enAttente})`;
  document.getElementById("visio-compte-en_cours").textContent = `(${resultat.compteurs.enCours})`;
  document.getElementById("visio-compte-terminee").textContent = `(${resultat.compteurs.terminees})`;

  document.getElementById("visio-btn-archives").textContent = visioEtat.archive ? "← Historique actif" : "Archives";
  document.getElementById("visio-etat-vide-titre").textContent = visioEtat.archive ? "Aucune visite archivée" : "Aucune visite";

  const tbody = document.getElementById("visio-tbody");
  const cartes = document.getElementById("visio-cartes");
  const etatVide = document.getElementById("visio-etat-vide");
  if (resultat.sessions.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    etatVide.hidden = false;
  } else {
    etatVide.hidden = true;
    tbody.innerHTML = resultat.sessions
      .map(
        (s) => `
      <tr class="cab-ligne-cliquable${visioEtat.detailId === s.id ? " cab-ligne-selectionnee" : ""}" onclick="visioOuvrirDetail('${s.id}')">
        <td>${echapper(s.clientNom)}</td>
        <td>${fmtDate(s.createdAt)}</td>
        <td>${visioRenduStatutPoint(s.statut)}</td>
      </tr>`
      )
      .join("");
    cartes.innerHTML = resultat.sessions
      .map((s) =>
        construireCarteLigne({
          titre: echapper(s.clientNom),
          metaGauche: echapper(fmtDate(s.createdAt)),
          statutHtml: visioRenduStatutPoint(s.statut),
          onclick: `visioOuvrirDetail('${s.id}')`,
        })
      )
      .join("");
  }

  const pagination = document.getElementById("visio-pagination");
  const nbPages = Math.max(1, Math.ceil(resultat.total / resultat.parPage));
  if (resultat.total === 0) {
    pagination.hidden = true;
  } else {
    pagination.hidden = false;
    const debut = (resultat.page - 1) * resultat.parPage + 1;
    const fin = Math.min(resultat.page * resultat.parPage, resultat.total);
    document.getElementById("visio-pagination-info").textContent = `${debut}–${fin} sur ${resultat.total}`;
    const pagesHtml = [];
    pagesHtml.push(`<button type="button" ${resultat.page <= 1 ? "disabled" : ""} onclick="visioChangerPage(${resultat.page - 1})">‹</button>`);
    for (let p = 1; p <= nbPages; p++) {
      pagesHtml.push(`<button type="button" class="${p === resultat.page ? "actif" : ""}" onclick="visioChangerPage(${p})">${p}</button>`);
    }
    pagesHtml.push(`<button type="button" ${resultat.page >= nbPages ? "disabled" : ""} onclick="visioChangerPage(${resultat.page + 1})">›</button>`);
    document.getElementById("visio-pagination-pages").innerHTML = pagesHtml.join("");
  }
}
window.visioChangerPage = (page) => {
  visioEtat.page = page;
  chargerSessionsVisio();
};

function visioInitialiserControles() {
  const segments = document.getElementById("visio-segments");
  if (segments && !segments.dataset.initialise) {
    segments.querySelectorAll(".cab-segment").forEach((bouton) => {
      bouton.addEventListener("click", () => {
        segments.querySelectorAll(".cab-segment").forEach((b) => {
          b.classList.toggle("actif", b === bouton);
          b.setAttribute("aria-selected", b === bouton ? "true" : "false");
        });
        visioEtat.statut = bouton.dataset.statut;
        visioEtat.page = 1;
        chargerSessionsVisio();
      });
    });
    segments.dataset.initialise = "1";
  }

  const recherche = document.getElementById("visio-recherche");
  if (recherche && !recherche.dataset.initialise) {
    let minuteur;
    recherche.addEventListener("input", () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        visioEtat.recherche = recherche.value.trim();
        visioEtat.page = 1;
        chargerSessionsVisio();
      }, 300);
    });
    recherche.dataset.initialise = "1";
  }

  const periodeType = document.getElementById("visio-periode-type");
  if (periodeType && !periodeType.dataset.initialise) {
    visioPeriodeSelecteur = creerSelecteurPeriode("visio", {
      defaut: "toutes",
      onChange: (bornes) => {
        visioEtat.dateDebut = bornes?.dateDebut || "";
        visioEtat.dateFin = bornes?.dateFin || "";
        visioEtat.page = 1;
        chargerSessionsVisio();
      },
    });
    const bornesInitiales = visioPeriodeSelecteur?.resoudre();
    visioEtat.dateDebut = bornesInitiales?.dateDebut || "";
    visioEtat.dateFin = bornesInitiales?.dateFin || "";
    periodeType.dataset.initialise = "1";
  }

  const btnArchives = document.getElementById("visio-btn-archives");
  if (btnArchives && !btnArchives.dataset.initialise) {
    btnArchives.addEventListener("click", () => {
      visioEtat.archive = !visioEtat.archive;
      visioEtat.statut = "";
      visioEtat.page = 1;
      segments?.querySelectorAll(".cab-segment").forEach((b) => {
        b.classList.toggle("actif", b.dataset.statut === "");
        b.setAttribute("aria-selected", b.dataset.statut === "" ? "true" : "false");
      });
      chargerSessionsVisio();
    });
    btnArchives.dataset.initialise = "1";
  }

  visioPanneau.initialiserFermeture();
  const panneauVisio = document.getElementById("visio-detail-panneau");
  if (panneauVisio) {
    panneauVisio.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      if (bouton.dataset.initialise) return;
      bouton.addEventListener("click", () => visioBasculerOngletDetail(bouton.dataset.detailOnglet));
      bouton.dataset.initialise = "1";
    });
  }

  document.getElementById("visio-btn-nouvelle")?.addEventListener("click", () => {
    document.getElementById("visio-nouvelle-modal").hidden = false;
  });
  document.getElementById("visio-nouvelle-fermer")?.addEventListener("click", () => {
    document.getElementById("visio-nouvelle-modal").hidden = true;
  });
  document.getElementById("visio-aide-ouvrir")?.addEventListener("click", () => {
    document.getElementById("visio-aide-modal").hidden = false;
  });
  document.getElementById("visio-aide-fermer")?.addEventListener("click", () => {
    document.getElementById("visio-aide-modal").hidden = true;
  });
}

// --- Visio : fiche détail (panneau latéral, comme Factures fournisseurs) --

const visioPanneau = creerPanneauDetail("visio", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/visio/sessions/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Visite introuvable.");
    const detail = await res.json();
    visioDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => visioRenduDetail(detail),
  chargerDocument: () => visioChargerDocumentDetail(),
});

function visioBasculerOngletDetail(nom) {
  visioEtat.detailOnglet = nom;
  visioPanneau.basculerOnglet(nom);
}

function visioOuvrirDetail(id) {
  visioEtat.detailId = id;
  visioEtat.detailOnglet = "details";
  visioPanneau.ouvrir(id);
}
window.visioOuvrirDetail = visioOuvrirDetail;

function visioFermerDetail() {
  visioEtat.detailId = null;
  visioDetailCourant = null;
  visioPanneau.fermer();
}
window.visioFermerDetail = visioFermerDetail;

function visioRenduDetail(detail) {
  document.getElementById("visio-detail-titre").textContent = detail.clientNom;
  const statutSpan = document.getElementById("visio-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = LIBELLES_STATUT_VISIO[detail.statut] || detail.statut;

  const lignes = [
    ["Client", echapper(detail.clientNom)],
    ["Téléphone", echapper(detail.clientTelephone || "—")],
    ["Date", echapper(fmtDate(detail.createdAt))],
  ];
  const capturesHtml = detail.captures.length
    ? `<div class="visio-captures-grille">${detail.captures
        .map((c) => {
          const mesure = c.mesures ? (() => { try { return JSON.parse(c.mesures); } catch { return null; } })() : null;
          return `<div><img src="/api/visio/captures/${c.id}/image" alt="Capture" style="width:100%;border-radius:8px;border:1px solid var(--line);" />${mesure ? `<p class="aide-inline">${mesure.distanceCalculeeCm.toFixed(1)} cm</p>` : ""}</div>`;
        })
        .join("")}</div>`
    : `<p class="liste-vide">Aucune capture pour cette visite.</p>`;

  document.getElementById("visio-detail-details").innerHTML = `
    ${lignes.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    ${detail.archivee ? `<div class="cab-detail-ligne"><span>Archivée</span><span>${echapper(fmtDate(detail.archivedAt))}</span></div>` : ""}
    <h3 style="margin-top:16px">Captures</h3>
    ${capturesHtml}
    <h3 style="margin-top:16px">Notes</h3>
    <textarea id="visio-detail-notes" rows="3" style="width:100%" placeholder="Notes libres sur cette visite...">${echapper(detail.notes || "")}</textarea>
    <div class="cab-actions" style="margin-top:8px">
      <button type="button" class="ghost" id="visio-detail-btn-notes">Enregistrer les notes</button>
    </div>`;
  document.getElementById("visio-detail-btn-notes")?.addEventListener("click", () => visioEnregistrerNotes(detail.id));

  document.getElementById("visio-detail-historique").innerHTML = `
    <ul class="rapprochement-historique">
      <li>${echapper(fmtDate(detail.createdAt))} — Visite créée</li>
      ${detail.dateDebut ? `<li>${echapper(fmtDate(detail.dateDebut))} — Appel rejoint</li>` : ""}
      ${detail.dateFin ? `<li>${echapper(fmtDate(detail.dateFin))} — Appel terminé</li>` : ""}
      ${detail.archivee ? `<li>${echapper(fmtDate(detail.archivedAt))} — Archivée</li>` : ""}
    </ul>`;

  const actions = document.getElementById("visio-detail-actions");
  const boutons = [];
  if (detail.captures.length > 0) {
    boutons.push(`<button type="button" class="ghost" onclick="visioBasculerOngletDetail('document')">Voir le document</button>`);
  }
  if (detail.statut === "en_attente" && !detail.archivee) {
    boutons.push(`<button type="button" class="ghost" onclick="visioAnnuler('${detail.id}', this)">Annuler la visite</button>`);
  } else if (detail.statut === "terminee" && !detail.archivee) {
    // Archiver et Supprimer sont independants l'un de l'autre (demande
    // explicite de l'utilisateur : la suppression directe ne doit plus
    // passer obligatoirement par l'archive, qui reste juste un rangement
    // optionnel).
    boutons.push(`<button type="button" class="ghost" onclick="visioArchiver('${detail.id}', this)">Archiver</button>`);
    boutons.push(`<button type="button" class="ghost" onclick="visioSupprimer('${detail.id}', this)">Supprimer</button>`);
  } else if (detail.archivee) {
    boutons.push(`<button type="button" class="ghost" onclick="visioRestaurer('${detail.id}', this)">Restaurer</button>`);
    boutons.push(`<button type="button" class="ghost" onclick="visioSupprimer('${detail.id}', this)">Supprimer définitivement</button>`);
  } else if (detail.statut === "en_cours") {
    boutons.push(`<span class="aide-inline">Appel en cours — terminez-le avant d'archiver ou de supprimer.</span>`);
  }
  actions.innerHTML = boutons.join("");

  if (visioEtat.detailOnglet === "document") visioChargerDocumentDetail();
}

async function visioEnregistrerNotes(id) {
  const bouton = document.getElementById("visio-detail-btn-notes");
  const notes = document.getElementById("visio-detail-notes").value;
  if (bouton) {
    bouton.disabled = true;
    bouton.textContent = "Enregistrement…";
  }
  try {
    const res = await fetch(`/api/visio/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    if (!res.ok) throw new Error();
    if (bouton) bouton.textContent = "Enregistré ✓";
  } catch {
    if (bouton) bouton.textContent = "Erreur, réessayez";
  } finally {
    if (bouton) setTimeout(() => { bouton.disabled = false; bouton.textContent = "Enregistrer les notes"; }, 1500);
  }
}

function visioChargerDocumentDetail() {
  if (!visioDetailCourant) return;
  const conteneur = document.getElementById("visio-detail-document");
  if (!visioDetailCourant.captures.length) {
    conteneur.innerHTML = `<p class="liste-vide">Aucun document disponible (aucune capture prise pendant cette visite).</p>`;
    return;
  }
  afficherPdfDansConteneur(conteneur, `/api/visio/sessions/${visioDetailCourant.id}/pdf`, `visio-${visioDetailCourant.clientNom}.pdf`);
}

async function visioAnnuler(id, bouton) {
  if (!confirm("Annuler cette visite ? Elle n'a pas encore été rejointe par le client, elle sera définitivement supprimée.")) return;
  if (bouton) { bouton.disabled = true; bouton.textContent = "Annulation…"; }
  try {
    const res = await fetch(`/api/visio/sessions/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Annulation impossible.");
    visioFermerDetail();
    await chargerSessionsVisio();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Annuler la visite"; }
    alert(err.message);
  }
}
window.visioAnnuler = visioAnnuler;

async function visioArchiver(id, bouton) {
  if (bouton) { bouton.disabled = true; bouton.textContent = "Archivage…"; }
  try {
    const res = await fetch(`/api/visio/sessions/${id}/archiver`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Archivage impossible.");
    visioFermerDetail();
    await chargerSessionsVisio();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Archiver"; }
    alert(err.message);
  }
}
window.visioArchiver = visioArchiver;

async function visioRestaurer(id, bouton) {
  if (bouton) { bouton.disabled = true; bouton.textContent = "Restauration…"; }
  try {
    const res = await fetch(`/api/visio/sessions/${id}/restaurer`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Restauration impossible.");
    visioFermerDetail();
    await chargerSessionsVisio();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Restaurer"; }
    alert(err.message);
  }
}
window.visioRestaurer = visioRestaurer;

async function visioSupprimer(id, bouton) {
  if (!confirm("Supprimer définitivement cette visite ? Les captures et le récapitulatif associés seront perdus. Cette action est irréversible.")) return;
  if (bouton) { bouton.disabled = true; bouton.textContent = "Suppression…"; }
  try {
    const res = await fetch(`/api/visio/sessions/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Suppression impossible.");
    visioFermerDetail();
    await chargerSessionsVisio();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Supprimer définitivement"; }
    alert(err.message);
  }
}
window.visioSupprimer = visioSupprimer;

function visioAttacherPistesDistantes(room) {
  const videoEl = document.getElementById("visio-video-distante");
  room.on(LivekitClient.RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === "video") {
      track.attach(videoEl);
    } else if (track.kind === "audio") {
      const audioEl = track.attach();
      audioEl.hidden = true;
      visioConteneurAudio.appendChild(audioEl);
    }
  });
}

async function visioDemarrerAppel(session, jetonUtilisateur, livekitUrl) {
  visioSessionActuelle = session;
  if (!visioConteneurAudio) {
    visioConteneurAudio = document.createElement("div");
    visioConteneurAudio.hidden = true;
    document.body.appendChild(visioConteneurAudio);
  }
  const room = new LivekitClient.Room();
  visioAttacherPistesDistantes(room);
  await room.connect(livekitUrl, jetonUtilisateur);
  // Jamais setCameraEnabled : seul le micro est active cote utilisateur
  // (voir note en tete de section).
  await room.localParticipant.setMicrophoneEnabled(true);
  visioRoomActuelle = room;
  document.getElementById("visio-appel-en-cours").hidden = false;
  document.getElementById("visio-captures-liste").innerHTML = "";
  document.body.classList.add("visio-appel-actif");
}

async function visioTerminerAppel() {
  if (visioRoomActuelle) {
    visioRoomActuelle.disconnect();
    visioRoomActuelle = null;
  }
  if (visioSessionActuelle) {
    try {
      await fetch(`/api/visio/sessions/${visioSessionActuelle.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statut: "terminee" }),
      });
    } catch {
      // Echec non bloquant : l'appel est de toute facon deja raccroche cote navigateur.
    }
  }
  document.getElementById("visio-appel-en-cours").hidden = true;
  document.getElementById("visio-appel-notes-modal").hidden = true;
  document.body.classList.remove("visio-appel-actif");
  visioSessionActuelle = null;
  await chargerSessionsVisio();
}

document.getElementById("visio-btn-notes")?.addEventListener("click", () => {
  if (!visioSessionActuelle) return;
  document.getElementById("visio-appel-notes-texte").value = visioSessionActuelle.notes || "";
  document.getElementById("visio-appel-notes-modal").hidden = false;
});
document.getElementById("visio-appel-notes-fermer")?.addEventListener("click", () => {
  document.getElementById("visio-appel-notes-modal").hidden = true;
});
document.getElementById("visio-appel-notes-enregistrer")?.addEventListener("click", async () => {
  if (!visioSessionActuelle) return;
  const bouton = document.getElementById("visio-appel-notes-enregistrer");
  const notes = document.getElementById("visio-appel-notes-texte").value;
  bouton.disabled = true;
  bouton.textContent = "Enregistrement…";
  try {
    const res = await fetch(`/api/visio/sessions/${visioSessionActuelle.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    });
    if (!res.ok) throw new Error();
    visioSessionActuelle.notes = notes;
    bouton.textContent = "Enregistré ✓";
  } catch {
    bouton.textContent = "Erreur, réessayez";
  } finally {
    setTimeout(() => {
      bouton.disabled = false;
      bouton.textContent = "Enregistrer";
    }, 1200);
  }
});

function visioAjouterCaptureAffichage(capture) {
  const conteneur = document.getElementById("visio-captures-liste");
  const img = document.createElement("img");
  img.src = `/api/visio/captures/${capture.id}/image`;
  img.alt = "Capture de l'appel";
  img.title = "Cliquer pour mesurer";
  img.addEventListener("click", () => visioOuvrirMesure(capture.id));
  conteneur.appendChild(img);
}

function visioCapturer() {
  const videoEl = document.getElementById("visio-video-distante");
  const canvas = document.getElementById("visio-canvas-capture");
  if (!videoEl.videoWidth) {
    alert("Aucune vidéo du client à capturer pour le moment.");
    return;
  }
  canvas.width = videoEl.videoWidth;
  canvas.height = videoEl.videoHeight;
  canvas.getContext("2d").drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  canvas.toBlob(async (blob) => {
    const donnees = new FormData();
    donnees.append("image", blob, "capture.png");
    try {
      const res = await fetch(`/api/visio/sessions/${visioSessionActuelle.id}/captures`, { method: "POST", body: donnees });
      const capture = await res.json();
      if (!res.ok) throw new Error(capture.erreur || "Capture impossible.");
      visioAjouterCaptureAffichage(capture);
    } catch (err) {
      alert(err.message);
    }
  }, "image/png");
}

document.getElementById("visio-btn-capturer")?.addEventListener("click", visioCapturer);
document.getElementById("visio-btn-terminer")?.addEventListener("click", visioTerminerAppel);

const formVisioDemarrer = document.getElementById("form-visio-demarrer");
if (formVisioDemarrer) {
  formVisioDemarrer.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resultatDiv = document.getElementById("visio-resultat-demarrage");
    const clientNom = document.getElementById("visio-client-nom").value.trim();
    const clientTelephone = document.getElementById("visio-client-telephone").value.trim();
    if (!clientNom) return;
    resultatDiv.innerHTML = "Démarrage…";
    try {
      const res = await fetch("/api/visio/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientNom, clientTelephone: clientTelephone || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.erreur || "Démarrage impossible.");
      resultatDiv.innerHTML = `
        <p>Lien à transmettre au client : <a id="visio-lien-client" href="${echapper(data.lienClient)}" target="_blank" rel="noopener">${echapper(data.lienClient)}</a></p>
        <button type="button" class="ghost" id="visio-btn-copier-lien">Copier le lien</button>
        <p class="aide-inline">${data.smsEnvoye ? "Lien envoyé par SMS." : "SMS non envoyé (numéro absent ou échec) : transmettez le lien vous-même."}</p>`;
      document.getElementById("visio-btn-copier-lien")?.addEventListener("click", () => {
        navigator.clipboard.writeText(data.lienClient).catch(() => prompt("Copiez ce lien :", data.lienClient));
      });
      await visioDemarrerAppel(data.session, data.jetonUtilisateur, data.livekitUrl);
      formVisioDemarrer.reset();
      document.getElementById("visio-nouvelle-modal").hidden = true;
      resultatDiv.innerHTML = "";
      await chargerSessionsVisio();
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  });
}

// --- Visio : mesure par calibration manuelle sur une capture --------------
//
// Occasionnelle, pas systematique (demande explicite de l'utilisateur) :
// clic sur 2 points d'une reference de taille connue, saisie de sa
// longueur reelle, puis 2 points a mesurer - distance calculee par simple
// ratio de pixels (pas d'AR, peu fiable sur un telephone quelconque).

function visioDistance(p1, p2) {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

function visioDessinerPoint(x, y, couleur) {
  const ctx = document.getElementById("visio-mesure-canvas").getContext("2d");
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.fillStyle = couleur;
  ctx.fill();
}

function visioDessinerLigne(p1, p2, couleur) {
  const ctx = document.getElementById("visio-mesure-canvas").getContext("2d");
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.strokeStyle = couleur;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function visioOuvrirMesure(captureId) {
  const overlay = document.getElementById("visio-mesure-overlay");
  const img = document.getElementById("visio-mesure-image");
  const canvas = document.getElementById("visio-mesure-canvas");
  const saisie = document.getElementById("visio-mesure-saisie-longueur");

  visioMesureEtat = { captureId, phase: "reference", points: [], referencePoints: null, referenceLongueurCm: null, mesurePoints: null };
  saisie.hidden = true;
  document.getElementById("visio-mesure-resultat").innerHTML = "";
  document.getElementById("visio-mesure-instruction").textContent =
    "Cliquez les 2 extrémités d'un objet de taille connue sur la photo (une porte, un carreau...).";
  document.getElementById("visio-mesure-longueur-cm").value = "";

  img.onload = () => {
    canvas.width = img.clientWidth;
    canvas.height = img.clientHeight;
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  };
  img.src = `/api/visio/captures/${captureId}/image`;
  overlay.hidden = false;
}

async function visioMesureCalculerEtEnregistrer() {
  const etat = visioMesureEtat;
  const pixelsReference = visioDistance(etat.referencePoints[0], etat.referencePoints[1]);
  const pixelsMesure = visioDistance(etat.mesurePoints[0], etat.mesurePoints[1]);
  const cmParPixel = etat.referenceLongueurCm / pixelsReference;
  const distanceCalculeeCm = pixelsMesure * cmParPixel;

  const mesures = {
    referencePoints: etat.referencePoints,
    referenceLongueurCm: etat.referenceLongueurCm,
    mesurePoints: etat.mesurePoints,
    distanceCalculeeCm,
  };

  document.getElementById("visio-mesure-resultat").innerHTML = `
    <strong>Mesure approximative : ${distanceCalculeeCm.toFixed(1)} cm</strong>
    <p class="aide-inline">Suppose un plan similaire entre la référence et la zone mesurée.</p>`;

  try {
    const res = await fetch(`/api/visio/captures/${etat.captureId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mesures }),
    });
    if (!res.ok) throw new Error();
  } catch {
    document.getElementById("visio-mesure-resultat").innerHTML +=
      `<p class="aide-inline">Non enregistrée (problème réseau) - la mesure reste affichée ici seulement.</p>`;
  }
  etat.phase = "terminee";
}

document.getElementById("visio-mesure-canvas")?.addEventListener("click", (e) => {
  if (!visioMesureEtat || (visioMesureEtat.phase !== "reference" && visioMesureEtat.phase !== "mesure")) return;
  const rect = e.target.getBoundingClientRect();
  const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const couleur = visioMesureEtat.phase === "reference" ? "#3E72CE" : "#C43B54";

  visioMesureEtat.points.push(point);
  visioDessinerPoint(point.x, point.y, couleur);
  if (visioMesureEtat.points.length !== 2) return;
  visioDessinerLigne(visioMesureEtat.points[0], visioMesureEtat.points[1], couleur);

  if (visioMesureEtat.phase === "reference") {
    visioMesureEtat.referencePoints = visioMesureEtat.points;
    visioMesureEtat.points = [];
    document.getElementById("visio-mesure-instruction").textContent =
      "Indiquez la longueur réelle de cette référence, puis cliquez les 2 points à mesurer.";
    document.getElementById("visio-mesure-saisie-longueur").hidden = false;
    visioMesureEtat.phase = "attente-longueur";
  } else {
    visioMesureEtat.mesurePoints = visioMesureEtat.points;
    visioMesureCalculerEtEnregistrer();
  }
});

document.getElementById("visio-mesure-valider-longueur")?.addEventListener("click", () => {
  const valeur = parseFloat(document.getElementById("visio-mesure-longueur-cm").value);
  if (!valeur || valeur <= 0) {
    alert("Indiquez une longueur valide.");
    return;
  }
  visioMesureEtat.referenceLongueurCm = valeur;
  document.getElementById("visio-mesure-saisie-longueur").hidden = true;
  document.getElementById("visio-mesure-instruction").textContent = "Cliquez les 2 points à mesurer.";
  visioMesureEtat.phase = "mesure";
});

document.getElementById("visio-mesure-fermer")?.addEventListener("click", () => {
  document.getElementById("visio-mesure-overlay").hidden = true;
  visioMesureEtat = null;
});

// --- Comptabilité : archive de factures (independante de Dext) ------------
//
// Module distinct du circuit "Factures fournisseurs" (demande explicite de
// l'utilisateur, novembre 2026 : archive de secours apres suppression des
// factures sur Dext par l'ancien comptable). L'ensemble des archives est
// recupere une seule fois puis filtre cote client (meme principe que
// chargerFacturesImpayees ci-dessus) : pas de nouvel appel reseau a chaque
// frappe dans les filtres.
let archivesComptablesBrutes = [];
// Derniere liste affichee (apres tous les filtres, y compris "Doublons
// uniquement") - alimentee par afficherArchivesComptablesFiltrees, lue par
// exporterArchivesComptablesCsv pour n'exporter que ce qui est visible.
let archivesComptablesFiltreesCourantes = [];
// Categories comptables fixes (voir CATEGORIES_FACTURE cote serveur,
// archiveComptableIA.ts) - chargees une fois depuis le serveur pour que le
// filtre et la correction manuelle restent toujours synchronises avec la
// liste reellement utilisee par l'IA, sans la dupliquer en dur ici.
let categoriesFactureDisponibles = [];

const ID_FILTRES_ARCHIVE_COMPTABLE = [
  "filtre-archive-fournisseur",
  "filtre-archive-montant-min",
  "filtre-archive-montant-max",
  "filtre-archive-categorie",
];

// Etat du selecteur de periode commun des Archives (Fondation B) - defaut
// "toutes les periodes" pour conserver exactement le comportement actuel
// (aucun filtre de date par defaut, contrairement a "Mois en cours" ci-
// dessous qui, lui, demarre bien sur le mois en cours).
const archv2Etat = { dateDebut: "", dateFin: "" };
let archv2PeriodeSelecteur = null;

function archv2InitialiserPeriode() {
  const periodeType = document.getElementById("archv2-periode-type");
  if (!periodeType || periodeType.dataset.initialise) return;
  archv2PeriodeSelecteur = creerSelecteurPeriode("archv2", {
    defaut: "toutes",
    onChange: (bornes) => {
      archv2Etat.dateDebut = bornes?.dateDebut || "";
      archv2Etat.dateFin = bornes?.dateFin || "";
      afficherArchivesComptablesFiltrees();
    },
  });
  periodeType.dataset.initialise = "1";
}

// Etat du selecteur de periode commun de "Factures en cours" (Mois en cours
// par defaut, coherent avec le comportement actuel de cette vue).
const archvmcEtat = { dateDebut: "", dateFin: "" };
let archvmcPeriodeSelecteur = null;

function archvmcInitialiserPeriode() {
  const periodeType = document.getElementById("archvmc-periode-type");
  if (!periodeType || periodeType.dataset.initialise) return;
  archvmcPeriodeSelecteur = creerSelecteurPeriode("archvmc", {
    defaut: "mois_courant",
    onChange: (bornes) => {
      archvmcEtat.dateDebut = bornes?.dateDebut || "";
      archvmcEtat.dateFin = bornes?.dateFin || "";
      chargerArchivesMoisCourant();
    },
  });
  const bornesInitiales = archvmcPeriodeSelecteur?.resoudre();
  archvmcEtat.dateDebut = bornesInitiales?.dateDebut || "";
  archvmcEtat.dateFin = bornesInitiales?.dateFin || "";
  periodeType.dataset.initialise = "1";
}

/**
 * Detecte les doublons probables parmi TOUTES les archives (pas seulement
 * celles deja filtrees par date/montant/fournisseur) - demande explicite de
 * l'utilisateur. Deux signaux, jamais devines : meme fournisseur + meme
 * numero de facture (quasi certain), ou meme fournisseur + meme date + meme
 * montant TTC (tres probable). Retourne l'ensemble des id d'archives
 * appartenant a un groupe de 2 archives ou plus partageant l'une de ces cles.
 */
function detecterIdsDoublonsArchives(archives) {
  const groupes = new Map();
  const ajouter = (cle, id) => {
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(id);
  };
  for (const a of archives) {
    const fournisseur = (a.fournisseurNom || "").trim().toLowerCase();
    if (!fournisseur) continue;
    if (a.numero && a.numero.trim()) {
      ajouter(`numero:${fournisseur}:${a.numero.trim().toLowerCase()}`, a.id);
    }
    if (a.dateFacture && a.montantTTC != null) {
      ajouter(`montant:${fournisseur}:${a.dateFacture.slice(0, 10)}:${a.montantTTC}`, a.id);
    }
  }
  const idsDoublons = new Set();
  for (const liste of groupes.values()) {
    if (liste.length > 1) liste.forEach((id) => idsDoublons.add(id));
  }
  return idsDoublons;
}

/**
 * Markup d'une carte facture, partage entre les 3 sous-vues (Mois en cours,
 * Archives, A verifier) - evite de dupliquer 3 fois le meme gabarit. La
 * raison affichee en plus du badge "a verifier"/"doublon possible" habituel
 * (idsDoublons) est optionnelle : fournie uniquement par la sous-vue
 * "A verifier" (voir listerArchivesAVerifier cote serveur).
 */
// Petites icones vectorielles (traits, 24x24, currentColor) - alignees sur la
// maquette fournie par l'utilisateur, qui demande des icones nettes plutot
// que des emojis (rendu couleur incoherent d'un appareil a l'autre). Une
// seule fonction centralise les tracés pour eviter de les dupliquer a
// chaque carte.
function icone(nom, taille = 14) {
  const TRACES = {
    oeil: '<circle cx="12" cy="12" r="3"></circle><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"></path>',
    crayon:
      '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>',
    corbeille:
      '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line>',
    calendrier:
      '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
    "lien-casse":
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path><line x1="3" y1="3" x2="21" y2="21"></line>',
    fichier: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline>',
    pile: '<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>',
    archive: '<polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line>',
    "cercle-coche": '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>',
    // Demande explicite de l'utilisateur : un bouclier vert pour signaler
    // qu'une facture est bien rattachee a un mouvement du compte en banque
    // (remplace l'icone "lien" pour le cas rapproche - "non rapproche"
    // garde l'icone de lien casse, inchangee).
    bouclier:
      '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><polyline points="9 12 11 14 15 10"></polyline>',
  };
  const trace = TRACES[nom];
  if (!trace) return "";
  return `<svg class="archive-v2-icone" width="${taille}" height="${taille}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trace}</svg>`;
}

/**
 * Statut compact affiche sur chaque ligne/fiche (jamais plus que ca sur la
 * ligne - le detail complet, dont le rapprochement bancaire, vit dans le
 * panneau de detail, voir archv2RenduDetail). Reutilise les classes
 * cab-statut-* deja partagees par l'ecran Factures fournisseurs plutot que
 * d'en inventer de nouvelles : "validee" (vert) pour une facture complete,
 * "a_verifier" (orange) pour une information manquante ou un doublon
 * probable.
 */
function archv2InfosStatut(a, doublon) {
  if (doublon) return { classe: "a_verifier", label: "Doublon possible" };
  if (a.statut === "a_verifier") return { classe: "a_verifier", label: "À vérifier" };
  return { classe: "validee", label: "Complète" };
}

function archv2ConstruireLigneTable(a, { doublon = false } = {}) {
  const { classe, label } = archv2InfosStatut(a, doublon);
  return `
    <tr class="cab-ligne-cliquable" onclick="archv2OuvrirDetail('${a.id}')">
      <td>${renduDateFactureOuACompleter(a.dateFacture)}</td>
      <td><span class="cab-ligne-fournisseur"><span class="cab-avatar-cercle" style="background:${couleurAvatarFournisseur(a.fournisseurNom)}">${echapper(initialesFournisseur(a.fournisseurNom))}</span>${renduFournisseurOuACompleter(a.fournisseurNom)}</span></td>
      <td>${echapper(a.numero || "—")}</td>
      <td class="num">${a.montantTTC != null ? fmtMontant(a.montantTTC) : "—"}</td>
      <td><span class="cab-statut-point cab-statut-${classe}">${echapper(label)}</span></td>
    </tr>`;
}

function archv2ConstruireCarteLigne(a, { doublon = false } = {}) {
  const { classe, label } = archv2InfosStatut(a, doublon);
  return construireCarteLigne({
    titre: renduFournisseurOuACompleter(a.fournisseurNom),
    avatarTexte: initialesFournisseur(a.fournisseurNom),
    avatarCouleur: couleurAvatarFournisseur(a.fournisseurNom),
    montant: a.montantTTC != null ? echapper(fmtMontant(a.montantTTC)) : "—",
    metaGauche: `${renduDateFactureOuACompleter(a.dateFacture)}${a.numero ? ` · ${echapper(a.numero)}` : ""}`,
    statutHtml: `<span class="cab-statut-point cab-statut-${classe}">${echapper(label)}</span>`,
    onclick: `archv2OuvrirDetail('${a.id}')`,
  });
}

/**
 * Panneau de detail des factures Comptabilite - meme factory que l'ecran
 * Factures fournisseurs (creerPanneauDetail), jamais les memes donnees :
 * la liste reste toujours chargee via les routes archives-comptables
 * dediees (mois-courant/archives/a-verifier) ; seul le DETAIL d'une ligne
 * individuelle reutilise la route de detail unifiee deja existante
 * (/api/factures-fournisseurs/archive:<id>/detail, deja ecrite pour
 * l'ecran Factures fournisseurs et deja capable de servir n'importe quelle
 * ArchiveComptable par id - aucune route nouvelle, aucune fusion de liste).
 */
let archv2DetailCourant = null;

const archv2Panneau = creerPanneauDetail("archv2", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/factures-fournisseurs/${encodeURIComponent(`archive:${id}`)}/detail`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Archive introuvable.");
    const detail = await res.json();
    archv2DetailCourant = detail;
    return detail;
  },
  rendu: (detail) => archv2RenduDetail(detail),
  chargerDocument: () => archv2ChargerDocumentDetail(),
});

function archv2BasculerOngletDetail(nom) {
  archv2Panneau.basculerOnglet(nom);
}
window.archv2BasculerOngletDetail = archv2BasculerOngletDetail;

function archv2OuvrirDetail(id) {
  archv2Panneau.ouvrir(id);
}
window.archv2OuvrirDetail = archv2OuvrirDetail;

function archv2FermerDetail() {
  archv2DetailCourant = null;
  archv2Panneau.fermer();
}
window.archv2FermerDetail = archv2FermerDetail;

function archv2RenduDetail(detail) {
  document.getElementById("archv2-detail-titre").textContent = detail.numero || detail.fichierNom || "Facture";
  const statutSpan = document.getElementById("archv2-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = detail.statutDetail || detail.statut;

  const lignes = [
    ["Fournisseur", renduFournisseurOuACompleter(detail.fournisseurNom)],
    ["Date de facture", renduDateFactureOuACompleter(detail.date)],
    ["Montant HT", detail.montantHT != null ? echapper(fmtMontant(detail.montantHT)) : "—"],
  ];
  document.getElementById("archv2-detail-details").innerHTML = `
    ${lignes.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <div class="cab-detail-ligne cab-detail-ligne-forte"><span>Montant TTC</span><span>${detail.montantTTC != null ? echapper(fmtMontant(detail.montantTTC)) : "—"}</span></div>
    ${detail.rapprochementStatut === "rapproche" ? `<div class="cab-detail-ligne"><span>Rapprochement bancaire</span><span><span class="badge badge-rapproche">Rapprochée</span></span></div>` : ""}
    ${detail.categorie ? `<div class="cab-detail-ligne"><span>Catégorie</span><span>${echapper(detail.categorie)}</span></div>` : ""}
    ${
      detail.statut === "a_corriger"
        ? `<div class="cab-encart-ia"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.8 6.4L20 10l-6.2 1.6L12 18l-1.8-6.4L4 10l6.2-1.6z"/></svg><div><strong>À vérifier :</strong><ul><li>Informations manquantes ou incertaines, à corriger manuellement.</li></ul></div></div>`
        : ""
    }`;

  document.getElementById("archv2-detail-historique").innerHTML = detail.historique.length
    ? `<ul class="rapprochement-historique">${detail.historique.map((h) => `<li>${echapper(fmtDate(h.date))} — ${echapper(h.libelle)}</li>`).join("")}</ul>`
    : `<p class="liste-vide">Aucun historique disponible.</p>`;

  // "Supprimer" (et "Corriger" si applicable) regroupes dans un menu "⋮" -
  // jamais directement dans la liste principale ni meme dans le pied du
  // panneau comme bouton a part entiere (point 4 de la mission ergonomie :
  // bug reel signale - un bouton Supprimer restait affiche au milieu de la
  // liste en changeant d'onglet, voir basculerOnglet plus haut). "Voir le
  // document" reste seul bouton principal, toujours directement accessible.
  const actions = document.getElementById("archv2-detail-actions");
  actions.innerHTML = `
    <button type="button" class="ghost" onclick="archv2BasculerOngletDetail('document')">${icone("oeil")} Voir le document</button>
    <button type="button" class="cab-detail-pied-menu" id="archv2-detail-btn-menu" aria-label="Autres actions" aria-haspopup="true">⋮</button>`;

  document.getElementById("archv2-detail-btn-menu").addEventListener("click", (e) => {
    const items = [
      detail.statut === "a_corriger" ? `<button type="button" onclick="archv2CorrigerDepuisMenu('${detail.sourceId}')">${icone("crayon")} Corriger</button>` : "",
      `<button type="button" class="cab-menu-item-danger" id="archv2-menu-item-supprimer">${icone("corbeille")} Supprimer</button>`,
    ].join("");
    const menu = ouvrirMenuContextuel(e.currentTarget, items, { versLeHaut: true });
    menu.querySelector("#archv2-menu-item-supprimer").addEventListener("click", async (ev) => {
      // supprimerArchiveComptable() redemande confirmation elle-meme (confirm()),
      // jamais declenchee par le seul clic sur ⋮ : il faut d'abord ouvrir le
      // menu, puis cliquer explicitement "Supprimer", puis confirmer.
      await supprimerArchiveComptable(detail.sourceId, ev.currentTarget);
      if (!archivesComptablesBrutes.some((a) => a.id === detail.sourceId)) archv2FermerDetail();
    });
  });
}

function archv2CorrigerDepuisMenu(archiveId) {
  document.querySelectorAll(".cab-menu-contextuel").forEach((m) => m.remove());
  if (typeof ouvrirCorrectionArchive === "function") ouvrirCorrectionArchive(archiveId);
}
window.archv2CorrigerDepuisMenu = archv2CorrigerDepuisMenu;

function archv2ChargerDocumentDetail() {
  if (!archv2DetailCourant) return;
  const conteneur = document.getElementById("archv2-detail-document");
  const url = `/api/archives-comptables/${archv2DetailCourant.sourceId}/fichier`;
  if (archv2DetailCourant.mimeType === "application/pdf") {
    afficherPdfDansConteneur(conteneur, url, archv2DetailCourant.fichierNom);
  } else {
    conteneur.innerHTML = `<img src="${echapper(url)}" alt="Document" style="max-width:100%;border-radius:10px;border:1px solid var(--line);" />`;
  }
}

(function initialiserPanneauDetailArchiveComptable() {
  archv2Panneau.initialiserFermeture();
  const panneau = document.getElementById("archv2-detail-panneau");
  if (panneau) {
    panneau.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      bouton.addEventListener("click", () => archv2BasculerOngletDetail(bouton.dataset.detailOnglet));
    });
  }
})();

function afficherArchivesComptablesFiltrees() {
  const tbody = document.getElementById("archive-v2-archives-tbody");
  const cartes = document.getElementById("archive-v2-archives-cartes");
  const vide = document.getElementById("archive-v2-archives-vide");
  if (!tbody) return;

  const dateDebut = archv2Etat.dateDebut;
  const dateFin = archv2Etat.dateFin;
  const fournisseurRecherche = document.getElementById("filtre-archive-fournisseur").value.trim().toLowerCase();
  const montantMinBrut = document.getElementById("filtre-archive-montant-min").value;
  const montantMaxBrut = document.getElementById("filtre-archive-montant-max").value;
  const montantMin = montantMinBrut === "" ? null : Number(montantMinBrut);
  const montantMax = montantMaxBrut === "" ? null : Number(montantMaxBrut);
  const doublonsUniquement = document.getElementById("filtre-archive-doublons-uniquement").checked;
  const categorieChoisie = document.getElementById("filtre-archive-categorie").value;
  const idsDoublons = detecterIdsDoublonsArchives(archivesComptablesBrutes);

  const archives = archivesComptablesBrutes.filter((a) => {
    const date = a.dateFacture ? a.dateFacture.slice(0, 10) : null;
    if (dateDebut && (!date || date < dateDebut)) return false;
    if (dateFin && (!date || date > dateFin)) return false;
    if (fournisseurRecherche && !(a.fournisseurNom || "").toLowerCase().includes(fournisseurRecherche)) return false;
    // Un montant filtre peut correspondre au HT ou au TTC (l'utilisateur ne
    // sait pas forcement lequel il cherche) - meme principe que le filtre
    // serveur de listerArchivesComptables.
    if (montantMin !== null && !(a.montantHT >= montantMin || a.montantTTC >= montantMin)) return false;
    if (montantMax !== null && !(a.montantHT <= montantMax || a.montantTTC <= montantMax)) return false;
    if (doublonsUniquement && !idsDoublons.has(a.id)) return false;
    if (categorieChoisie && a.categorie !== categorieChoisie) return false;
    return true;
  });
  archivesComptablesFiltreesCourantes = archives;

  document.getElementById("compte-archives-filtrees").textContent =
    archives.length === archivesComptablesBrutes.length
      ? `${archivesComptablesBrutes.length} archive(s)`
      : `${archives.length} sur ${archivesComptablesBrutes.length} archive(s)`;

  if (archives.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    vide.querySelector(".cab-etat-titre").textContent =
      archivesComptablesBrutes.length > 0 ? "Aucune archive ne correspond à ces filtres." : "Aucune archive pour le moment.";
    return;
  }
  vide.hidden = true;

  // Deja triees du plus recent au plus ancien par le serveur (voir
  // listerArchivesComptables) : les groupes par mois apparaissent eux aussi
  // du plus recent au plus ancien dans l'ordre ou Map les rencontre. Les
  // archives sans date lisible (echec d'extraction) rejoignent un groupe a
  // part, en dernier, plutot que de fausser le mois le plus recent.
  const groupes = new Map();
  for (const a of archives) {
    const cle = a.dateFacture ? libelleMoisAnnee(a.dateFacture) : "Date inconnue";
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(a);
  }
  if (groupes.has("Date inconnue")) {
    const sansDate = groupes.get("Date inconnue");
    groupes.delete("Date inconnue");
    groupes.set("Date inconnue", sansDate);
  }

  tbody.innerHTML = [...groupes.entries()]
    .map(
      ([mois, docs]) => `
    <tr class="archive-v2-ligne-groupe-mois"><td colspan="5">${echapper(mois)} <span class="groupe-mois-compte">${docs.length}</span></td></tr>
    ${docs.map((a) => archv2ConstruireLigneTable(a, { doublon: idsDoublons.has(a.id) })).join("")}`
    )
    .join("");
  cartes.innerHTML = [...groupes.entries()]
    .map(
      ([mois, docs]) => `
    <div class="cab-carte-ligne-entete-groupe">${echapper(mois)} <span class="groupe-mois-compte">${docs.length}</span></div>
    ${docs.map((a) => archv2ConstruireCarteLigne(a, { doublon: idsDoublons.has(a.id) })).join("")}`
    )
    .join("");
}

async function chargerArchivesComptables() {
  const conteneur = document.getElementById("archive-v2-archives-tbody");
  if (!conteneur) return;

  const selectCategorie = document.getElementById("filtre-archive-categorie");
  if (selectCategorie && categoriesFactureDisponibles.length === 0) {
    try {
      const resCategories = await fetch("/api/archives-comptables/categories");
      categoriesFactureDisponibles = await resCategories.json();
      const valeurActuelle = selectCategorie.value;
      selectCategorie.innerHTML =
        `<option value="">Toutes catégories</option>` +
        categoriesFactureDisponibles.map((c) => `<option value="${echapper(c)}">${echapper(c)}</option>`).join("");
      selectCategorie.value = valeurActuelle;
    } catch {
      // Liste de categories indisponible : le filtre reste simplement vide,
      // sans bloquer l'affichage des archives elles-memes.
    }
  }

  try {
    const res = await fetch("/api/archives-comptables");
    archivesComptablesBrutes = await res.json();
    if (!res.ok) throw new Error(archivesComptablesBrutes.erreur || "Chargement impossible.");
    afficherArchivesComptablesFiltrees();
  } catch (err) {
    const vide = document.getElementById("archive-v2-archives-vide");
    conteneur.innerHTML = "";
    document.getElementById("archive-v2-archives-cartes").innerHTML = "";
    if (vide) {
      vide.hidden = false;
      vide.querySelector(".cab-etat-titre").textContent = `Erreur : ${err.message}`;
    }
    return;
  }

  // Ecouteurs attaches une seule fois (chargerArchivesComptables est rappelee
  // toutes les 2 minutes par rafraichirTout) : re-filtre a la volee a chaque
  // changement, sans bouton "Appliquer" a cliquer - meme principe que les
  // filtres de factures impayees ci-dessus.
  if (!document.getElementById("filtre-archive-fournisseur").dataset.initialise) {
    ID_FILTRES_ARCHIVE_COMPTABLE.forEach((id) => {
      document.getElementById(id).addEventListener("input", afficherArchivesComptablesFiltrees);
    });
    document.getElementById("filtre-archive-doublons-uniquement").addEventListener("input", afficherArchivesComptablesFiltrees);
    document.getElementById("btn-reinitialiser-filtres-archive").addEventListener("click", () => {
      ID_FILTRES_ARCHIVE_COMPTABLE.forEach((id) => {
        document.getElementById(id).value = "";
      });
      document.getElementById("filtre-archive-doublons-uniquement").checked = false;
      archv2PeriodeSelecteur?.restaurerEtat({ type: "toutes" });
      archv2Etat.dateDebut = "";
      archv2Etat.dateFin = "";
      afficherArchivesComptablesFiltrees();
    });
    document.getElementById("filtre-archive-fournisseur").dataset.initialise = "1";
  }

  const boutonReextraire = document.getElementById("btn-reextraire-archives");
  if (boutonReextraire && !boutonReextraire.dataset.initialise) {
    boutonReextraire.addEventListener("click", () => reextraireArchivesComptables(boutonReextraire));
    boutonReextraire.dataset.initialise = "1";
  }

  const boutonExporterCsv = document.getElementById("btn-exporter-archives-csv");
  if (boutonExporterCsv && !boutonExporterCsv.dataset.initialise) {
    boutonExporterCsv.addEventListener("click", exporterArchivesComptablesCsv);
    boutonExporterCsv.dataset.initialise = "1";
  }
}

// --- Comptabilite : sous-vues Mois en cours / Archives / A verifier -------
//
// Restructuration demandee par l'utilisateur : le mois en cours par defaut,
// un onglet Archives classe par annee/mois, un espace dedie "A verifier"
// (doublons + infos manquantes) - voir le plan greedy-puzzling-quail.
// basculerOnglet (plus haut) gere les onglets de PREMIER niveau ; ces
// sous-onglets sont internes au panneau Comptabilite, geres separement.

function basculerSousVueComptabilite(nom) {
  // Meme raisonnement que basculerOnglet ci-dessus : changer de sous-vue
  // (Mois en cours/Archives/A verifier) sans fermer le panneau de detail
  // laisserait son calque fixe affiche par-dessus la sous-vue suivante.
  if (document.getElementById("archv2-detail-panneau")?.classList.contains("ouvert")) archv2FermerDetail();
  document.querySelectorAll(".archive-v2-sousonglet").forEach((b) => {
    const actif = b.dataset.sousvue === nom;
    b.classList.toggle("actif", actif);
    b.setAttribute("aria-selected", actif ? "true" : "false");
  });
  document.querySelectorAll(".archive-v2-sousvue").forEach((p) => {
    p.hidden = p.dataset.sousvuePanneau !== nom;
  });
}
window.basculerSousVueComptabilite = basculerSousVueComptabilite;

document.querySelectorAll(".archive-v2-sousonglet").forEach((b) => {
  b.addEventListener("click", () => basculerSousVueComptabilite(b.dataset.sousvue));
});

/**
 * Vue par defaut du module : uniquement les factures dont la date de
 * FACTURATION (dateFacture, pas la date d'import) tombe dans le mois en
 * cours - demande explicite de l'utilisateur. Un mois qui se termine
 * disparait de cette vue de lui-meme au changement de mois (nouvel appel
 * avec un anneeMois different), sans aucun deplacement de fichier : il
 * reste consultable via l'onglet Archives (meme donnees, filtre different).
 */
async function chargerArchivesMoisCourant() {
  const tbody = document.getElementById("archive-v2-mois-courant-tbody");
  const cartes = document.getElementById("archive-v2-mois-courant-cartes");
  const vide = document.getElementById("archive-v2-mois-courant-vide");
  if (!tbody) return;

  const params = new URLSearchParams();
  if (archvmcEtat.dateDebut) params.set("dateDebut", archvmcEtat.dateDebut);
  if (archvmcEtat.dateFin) params.set("dateFin", archvmcEtat.dateFin);

  try {
    const res = await fetch(`/api/archives-comptables?${params.toString()}`);
    const archives = await res.json();
    if (!res.ok) throw new Error(archives.erreur || "Chargement impossible.");
    const idsDoublons = detecterIdsDoublonsArchives(archives);
    if (archives.length === 0) {
      tbody.innerHTML = "";
      cartes.innerHTML = "";
      vide.hidden = false;
      vide.querySelector(".cab-etat-titre").textContent = "Aucune facture sur cette période.";
    } else {
      vide.hidden = true;
      tbody.innerHTML = archives.map((a) => archv2ConstruireLigneTable(a, { doublon: idsDoublons.has(a.id) })).join("");
      cartes.innerHTML = archives.map((a) => archv2ConstruireCarteLigne(a, { doublon: idsDoublons.has(a.id) })).join("");
    }
  } catch (err) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    vide.querySelector(".cab-etat-titre").textContent = `Erreur : ${err.message}`;
  }
}

/**
 * Raccourci "Aller à un mois" de l'onglet Archives - menu deroulant compact
 * (pas un mur de boutons, demande explicite de l'utilisateur : "j'aime pas
 * le pavé... plutôt mettre quelque chose avec un filtre où on peut chercher
 * les dates qu'on veut"). Choisir un mois ici n'est qu'un raccourci qui
 * renseigne les memes champs Du/au que l'utilisateur peut aussi remplir
 * lui-meme a la main - la recherche par dates libres (barre-filtres)
 * reste le moyen principal, jamais remplace.
 */
async function chargerArchivesAnnees() {
  const select = document.getElementById("archive-v2-mois-select");
  if (!select) return;
  try {
    const res = await fetch("/api/archives-comptables/mois-disponibles");
    const mois = await res.json();
    if (!res.ok) throw new Error(mois.erreur || "Chargement impossible.");
    const valeurActuelle = select.value;
    select.innerHTML =
      `<option value="">— choisir —</option>` +
      mois.map((m) => `<option value="${echapper(m.periode)}">${echapper(m.libelle)} (${m.nombre})</option>`).join("");
    select.value = valeurActuelle;

    if (!select.dataset.initialise) {
      select.addEventListener("change", () => {
        if (!select.value) return;
        const [annee, moisNum] = select.value.split("-").map(Number);
        const dernierJour = new Date(annee, moisNum, 0).getDate();
        archv2Etat.dateDebut = `${select.value}-01`;
        archv2Etat.dateFin = `${select.value}-${String(dernierJour).padStart(2, "0")}`;
        archv2PeriodeSelecteur?.restaurerEtat({ type: "personnalisee", dateDebut: archv2Etat.dateDebut, dateFin: archv2Etat.dateFin });
        afficherArchivesComptablesFiltrees();
      });
      select.dataset.initialise = "1";
    }
  } catch {
    // Raccourci indisponible : la recherche par dates libres reste possible.
  }
}

/**
 * Espace "A verifier" (doublons probables + informations manquantes) -
 * demande explicite de l'utilisateur, espace dedie plutot qu'une simple
 * case a cocher perdue dans les filtres de l'onglet Archives.
 */
// Cache en memoire de la derniere liste "a verifier" chargee - reutilise
// par le filtre client (fournisseur + rapprochement) sans refaire d'appel
// reseau a chaque changement de filtre (demande explicite de l'utilisateur :
// impossible jusqu'ici de chercher les factures rapprochees/non rapprochees
// dans cet espace).
let archivesAVerifierCache = [];

async function chargerArchivesAVerifier() {
  const tbody = document.getElementById("archive-v2-a-verifier-tbody");
  if (!tbody) return;
  try {
    const res = await fetch("/api/archives-comptables/a-verifier");
    const archives = await res.json();
    if (!res.ok) throw new Error(archives.erreur || "Chargement impossible.");
    definirBadge("archive-a-verifier", archives.length);
    archivesAVerifierCache = archives;
    appliquerFiltreArchivesAVerifier();
  } catch (err) {
    tbody.innerHTML = "";
    document.getElementById("archive-v2-a-verifier-cartes").innerHTML = "";
    const vide = document.getElementById("archive-v2-a-verifier-vide");
    vide.hidden = false;
    vide.querySelector(".cab-etat-titre").textContent = `Erreur : ${err.message}`;
  }
}

function appliquerFiltreArchivesAVerifier() {
  const tbody = document.getElementById("archive-v2-a-verifier-tbody");
  const cartes = document.getElementById("archive-v2-a-verifier-cartes");
  const vide = document.getElementById("archive-v2-a-verifier-vide");
  if (!tbody) return;
  const fournisseurRecherche = document.getElementById("filtre-a-verifier-fournisseur")?.value.trim().toLowerCase() || "";
  const filtreRapprochement = document.getElementById("filtre-a-verifier-rapprochement")?.value || "";

  const archives = archivesAVerifierCache.filter((a) => {
    if (fournisseurRecherche && !(a.fournisseurNom || "").toLowerCase().includes(fournisseurRecherche)) return false;
    if (filtreRapprochement === "rapproche" && !a.rapproche) return false;
    if (filtreRapprochement === "non_rapproche" && a.rapproche) return false;
    return true;
  });

  if (archives.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    vide.hidden = false;
    vide.querySelector(".cab-etat-titre").textContent =
      archivesAVerifierCache.length === 0 ? "Rien à vérifier pour le moment." : "Aucune facture ne correspond à ce filtre.";
  } else {
    vide.hidden = true;
    tbody.innerHTML = archives.map((a) => archv2ConstruireLigneTable(a, { doublon: a.raisonAVerifier.startsWith("doublon") })).join("");
    cartes.innerHTML = archives.map((a) => archv2ConstruireCarteLigne(a, { doublon: a.raisonAVerifier.startsWith("doublon") })).join("");
  }
}

document.getElementById("filtre-a-verifier-fournisseur")?.addEventListener("input", appliquerFiltreArchivesAVerifier);
document.getElementById("filtre-a-verifier-rapprochement")?.addEventListener("change", appliquerFiltreArchivesAVerifier);
document.getElementById("btn-reinitialiser-filtre-a-verifier")?.addEventListener("click", () => {
  const fournisseur = document.getElementById("filtre-a-verifier-fournisseur");
  const rapprochement = document.getElementById("filtre-a-verifier-rapprochement");
  if (fournisseur) fournisseur.value = "";
  if (rapprochement) rapprochement.value = "";
  appliquerFiltreArchivesAVerifier();
});

/**
 * Exporte en CSV les archives actuellement affichees (apres tous les
 * filtres en cours, y compris "Doublons uniquement"/categorie) - demande
 * explicite de l'utilisateur. Genere entierement cote client : les donnees
 * sont deja en memoire (archivesComptablesFiltreesCourantes), pas besoin
 * d'un nouvel appel au serveur.
 */
function exporterArchivesComptablesCsv() {
  if (archivesComptablesFiltreesCourantes.length === 0) {
    alert("Aucune archive à exporter avec les filtres actuels.");
    return;
  }

  const echapperCsv = (valeur) => `"${String(valeur ?? "").replace(/"/g, '""')}"`;
  const lignes = [["Fournisseur", "Date", "Numéro", "Catégorie", "Montant HT", "Montant TTC", "Statut"].map(echapperCsv).join(";")];
  for (const a of archivesComptablesFiltreesCourantes) {
    lignes.push(
      [
        a.fournisseurNom || "",
        a.dateFacture ? a.dateFacture.slice(0, 10) : "",
        a.numero || "",
        a.categorie || "",
        a.montantHT != null ? String(a.montantHT).replace(".", ",") : "",
        a.montantTTC != null ? String(a.montantTTC).replace(".", ",") : "",
        a.statut === "a_verifier" ? "À vérifier" : "Complète",
      ]
        .map(echapperCsv)
        .join(";")
    );
  }
  // BOM UTF-8 en tete : sans lui, Excel (Windows) affiche les caracteres
  // accentues de travers a l'ouverture du CSV.
  const contenu = "﻿" + lignes.join("\r\n");
  const lien = document.createElement("a");
  lien.href = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8;" }));
  lien.download = `archives-comptables-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  URL.revokeObjectURL(lien.href);
}

/**
 * Attend la fin reelle d'un traitement Comptabilite en arriere-plan (import
 * ou re-extraction) en interrogeant le Journal (deja utilise partout dans ce
 * module), puis affiche le resultat exact - demande explicite de
 * l'utilisateur : actuellement, apres un import, rien ne confirme jamais si
 * les factures ont bien ete enregistrees ou non ("je sais pas si c'est bon
 * ou pas"). Ne bloque jamais l'interface (boucle d'attente asynchrone, sans
 * await de l'appelant) - juste une mise a jour differee du message affiche.
 */
async function attendreResultatTraitementArchiveComptable(resultatConteneur, evenementSucces, evenementErreur, depuis) {
  const limite = Date.now() + 10 * 60 * 1000; // 10 minutes : largement au-dessus du temps reel observe, meme pour plusieurs centaines de fichiers.
  while (Date.now() < limite) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    try {
      const res = await fetch("/api/journal");
      const journal = await res.json();
      const evenement = journal.find(
        (e) => (e.evenement === evenementSucces || e.evenement === evenementErreur) && new Date(e.horodatage) >= depuis
      );
      if (evenement) {
        if (resultatConteneur) {
          resultatConteneur.innerHTML =
            evenement.evenement === evenementErreur
              ? `<span class="badge badge-echec">Erreur</span> ${echapper(evenement.resultat || "Échec du traitement.")}`
              : `<span class="badge badge-ok">Terminé</span> ${echapper(evenement.resultat || "")}`;
        }
        await chargerArchivesComptables();
        return;
      }
    } catch {
      // Panne reseau passagere lors d'un sondage : on reessaie au prochain
      // tour plutot que d'abandonner l'attente pour si peu.
    }
  }
  if (resultatConteneur) {
    resultatConteneur.innerHTML += ` <span class="aide-inline">(toujours en cours après 10 minutes — actualisez la page plus tard pour voir le résultat.)</span>`;
  }
}

// Relance l'extraction sur les archives restees "a verifier" (voir
// demarrerReextractionArchivesIncompletes dans archiveComptable.ts) - utile
// apres un correctif de l'extraction pour que les archives deja importees
// en beneficient sans tout re-deposer. Ne bloque pas en attendant la fin
// (meme principe que backfillMontantsFournisseurs), mais affiche bien le
// resultat exact des qu'il est connu (voir attendreResultatTraitementArchiveComptable).
async function reextraireArchivesComptables(bouton) {
  const resultatConteneur = document.getElementById("resultat-reextraction-archives");
  bouton.disabled = true;
  const texteInitial = bouton.textContent;
  bouton.textContent = "Lancement…";
  if (resultatConteneur) resultatConteneur.innerHTML = "";
  const depuis = new Date();
  try {
    const res = await fetch("/api/archives-comptables/reextraire", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erreur || "Relance impossible.");
    if (resultatConteneur) {
      resultatConteneur.innerHTML =
        data.total > 0
          ? `<p class="aide-inline">${data.total} archive(s) en cours de re-traitement en arrière-plan…</p>`
          : `<p class="aide-inline">Aucune archive à re-traiter pour le moment.</p>`;
    }
    if (data.total > 0) {
      attendreResultatTraitementArchiveComptable(resultatConteneur, "archive_comptable_reextraction_terminee", "archive_comptable_reextraction_erreur", depuis);
    }
  } catch (err) {
    if (resultatConteneur) resultatConteneur.innerHTML = `<p class="aide-inline">Erreur : ${echapper(err.message)}</p>`;
  } finally {
    bouton.disabled = false;
    bouton.textContent = texteInitial;
  }
}

// --- Formulaire de correction d'une facture (modale) -----------------------
//
// Remplace l'ancienne chaine de prompt() natifs (demande explicite : "une
// fenêtre de correction parfaitement utilisable sur smartphone" - un prompt()
// natif a la chaine reste utilisable mais n'est pas un vrai formulaire).
// Memes champs, meme endpoint PATCH, meme validation qu'avant - uniquement
// l'interface change.
let archiveEnCoursDeCorrectionId = null;

function ouvrirCorrectionArchive(id) {
  const archive = archivesComptablesBrutes.find((a) => a.id === id);
  if (!archive) return;
  archiveEnCoursDeCorrectionId = id;

  document.getElementById("archive-v2-correction-fournisseur").value = archive.fournisseurNom || "";
  document.getElementById("archive-v2-correction-numero").value = archive.numero || "";
  document.getElementById("archive-v2-correction-date").value = archive.dateFacture ? archive.dateFacture.slice(0, 10) : "";
  document.getElementById("archive-v2-correction-ht").value = archive.montantHT != null ? archive.montantHT : "";
  document.getElementById("archive-v2-correction-ttc").value = archive.montantTTC != null ? archive.montantTTC : "";

  const selectCategorie = document.getElementById("archive-v2-correction-categorie");
  if (selectCategorie.options.length <= 1 && categoriesFactureDisponibles.length > 0) {
    selectCategorie.innerHTML =
      `<option value="">— Aucune —</option>` + categoriesFactureDisponibles.map((c) => `<option value="${echapper(c)}">${echapper(c)}</option>`).join("");
  }
  selectCategorie.value = archive.categorie || "";

  const erreurDiv = document.getElementById("archive-v2-correction-erreur");
  erreurDiv.hidden = true;
  erreurDiv.textContent = "";

  document.getElementById("archive-v2-correction-modal").hidden = false;
}
window.ouvrirCorrectionArchive = ouvrirCorrectionArchive;

function fermerCorrectionArchive() {
  const modal = document.getElementById("archive-v2-correction-modal");
  if (modal) modal.hidden = true;
  archiveEnCoursDeCorrectionId = null;
}

(function initialiserCorrectionArchiveModal() {
  const modal = document.getElementById("archive-v2-correction-modal");
  const form = document.getElementById("archive-v2-correction-form");
  if (!modal || !form) return;

  document.getElementById("archive-v2-correction-annuler")?.addEventListener("click", fermerCorrectionArchive);
  document.getElementById("archive-v2-correction-fermer")?.addEventListener("click", fermerCorrectionArchive);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) fermerCorrectionArchive();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) fermerCorrectionArchive();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!archiveEnCoursDeCorrectionId) return;
    const erreurDiv = document.getElementById("archive-v2-correction-erreur");
    erreurDiv.hidden = true;

    const fournisseurNom = document.getElementById("archive-v2-correction-fournisseur").value.trim();
    const numero = document.getElementById("archive-v2-correction-numero").value.trim();
    const dateSaisie = document.getElementById("archive-v2-correction-date").value; // input type=date : deja AAAA-MM-JJ ou vide
    const htBrut = document.getElementById("archive-v2-correction-ht").value;
    const ttcBrut = document.getElementById("archive-v2-correction-ttc").value;
    const categorie = document.getElementById("archive-v2-correction-categorie").value;

    const montantHT = htBrut === "" ? null : Number(htBrut);
    const montantTTC = ttcBrut === "" ? null : Number(ttcBrut);
    if ((montantHT != null && (!Number.isFinite(montantHT) || montantHT <= 0)) || (montantTTC != null && (!Number.isFinite(montantTTC) || montantTTC <= 0))) {
      erreurDiv.textContent = "Montant invalide : indiquez un nombre positif.";
      erreurDiv.hidden = false;
      return;
    }

    const boutonValider = form.querySelector('button[type="submit"]');
    boutonValider.disabled = true;
    try {
      const res = await fetch(`/api/archives-comptables/${archiveEnCoursDeCorrectionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fournisseurNom: fournisseurNom === "" ? null : fournisseurNom,
          numero: numero === "" ? null : numero,
          dateFacture: dateSaisie === "" ? null : dateSaisie,
          montantHT,
          montantTTC,
          categorie: categorie === "" ? null : categorie,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.erreur || "Enregistrement impossible.");
      const index = archivesComptablesBrutes.findIndex((a) => a.id === archiveEnCoursDeCorrectionId);
      if (index !== -1) archivesComptablesBrutes[index] = data;
      afficherArchivesComptablesFiltrees();
      // Une correction peut faire sortir/entrer l'archive de "Factures en
      // cours" (date modifiee) ou de "A verifier" (champ complete) - les 2
      // autres sous-vues doivent refleter ca tout de suite.
      chargerArchivesMoisCourant();
      chargerArchivesAVerifier();
      chargerFacturesFournisseursUnifiees();
      if (typeof ffFermerDetail === "function") ffFermerDetail();
      if (typeof archv2FermerDetail === "function") archv2FermerDetail();
      fermerCorrectionArchive();
    } catch (err) {
      erreurDiv.textContent = err.message;
      erreurDiv.hidden = false;
    } finally {
      boutonValider.disabled = false;
    }
  });
})();

// Import de l'archive Comptabilite en feuille/modale (bouton "+ Importer"
// du header) - demande explicite de l'utilisateur : factures visibles
// immediatement a l'arrivee sur l'ecran, plus precedees du bloc d'import
// permanent. Contenu et comportement du formulaire inchanges, seule son
// ouverture/fermeture est nouvelle (meme idiome que les modales existantes
// de ce module : bouton, Echap, clic exterieur).
function ouvrirImportArchiveComptable() {
  document.getElementById("archive-v2-import-modal").hidden = false;
}
function fermerImportArchiveComptable() {
  document.getElementById("archive-v2-import-modal").hidden = true;
}
(function initialiserImportArchiveModal() {
  const modal = document.getElementById("archive-v2-import-modal");
  const bouton = document.getElementById("btn-ouvrir-import-archive-comptable");
  if (!modal || !bouton) return;
  bouton.addEventListener("click", ouvrirImportArchiveComptable);
  document.getElementById("archive-v2-import-fermer")?.addEventListener("click", fermerImportArchiveComptable);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) fermerImportArchiveComptable();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) fermerImportArchiveComptable();
  });
})();

async function supprimerArchiveComptable(id, bouton) {
  if (!confirm("Supprimer définitivement cette archive ?")) return;
  bouton.disabled = true;
  try {
    const res = await fetch(`/api/archives-comptables/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.erreur || "Suppression impossible.");
    }
    archivesComptablesBrutes = archivesComptablesBrutes.filter((a) => a.id !== id);
    afficherArchivesComptablesFiltrees();
    chargerArchivesMoisCourant();
    chargerArchivesAVerifier();
  } catch (err) {
    bouton.disabled = false;
    alert(err.message);
  }
}
window.supprimerArchiveComptable = supprimerArchiveComptable;

// Zone de depot unique (glisser-deposer + clic) pour l'import de l'archive
// Comptabilite - demande explicite de l'utilisateur ("une importation plus
// ergonomique"). Remplace les deux anciens formulaires separes (ZIP / fichiers
// individuels) : un seul ZIP depose -> /import (deballage cote serveur),
// n'importe quelle autre combinaison de PDF/JPEG/PNG -> /import-fichiers.
// Resout aussi de lui-meme le piege Windows signale en video (double-cliquer
// un ZIP dans la boite de depot NATIVE l'ouvre parfois comme un dossier) :
// un glisser-deposer ne passe jamais par cette boite de dialogue.
let fichiersArchiveComptableSelectionnes = [];

function rendreSelectionArchiveComptable() {
  const liste = document.getElementById("zone-depot-archive-comptable-liste");
  const boutonImporter = document.getElementById("btn-lancer-import-archive-comptable");
  const boutonVider = document.getElementById("btn-vider-import-archive-comptable");
  if (!liste) return;
  liste.innerHTML = fichiersArchiveComptableSelectionnes.map((f) => `<li>${echapper(f.name)}</li>`).join("");
  const vide = fichiersArchiveComptableSelectionnes.length === 0;
  boutonImporter.disabled = vide;
  boutonVider.disabled = vide;
  boutonImporter.textContent = vide ? "Importer" : `Importer (${fichiersArchiveComptableSelectionnes.length} fichier${fichiersArchiveComptableSelectionnes.length > 1 ? "s" : ""})`;
}

function ajouterFichiersArchiveComptable(fileList) {
  const resultatDiv = document.getElementById("resultat-import-archive-comptable");
  const EXTENSIONS_AUTORISEES = [".zip", ".pdf", ".jpg", ".jpeg", ".png"];
  const retenus = [...fileList].filter((f) => EXTENSIONS_AUTORISEES.some((ext) => f.name.toLowerCase().endsWith(ext)));
  if (retenus.length < fileList.length && resultatDiv) {
    resultatDiv.innerHTML = `<p class="aide-inline">${fileList.length - retenus.length} fichier(s) ignoré(s) (format non reconnu, seuls PDF/JPEG/PNG/ZIP sont acceptés).</p>`;
  }
  fichiersArchiveComptableSelectionnes = fichiersArchiveComptableSelectionnes.concat(retenus);
  rendreSelectionArchiveComptable();
}

const zoneDepotArchiveComptable = document.getElementById("zone-depot-archive-comptable");
if (zoneDepotArchiveComptable) {
  const entreeFichiers = document.getElementById("archive-comptable-entree");
  zoneDepotArchiveComptable.addEventListener("click", () => entreeFichiers.click());
  zoneDepotArchiveComptable.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      entreeFichiers.click();
    }
  });
  entreeFichiers.addEventListener("change", () => {
    ajouterFichiersArchiveComptable(entreeFichiers.files);
    entreeFichiers.value = "";
  });
  ["dragenter", "dragover"].forEach((evt) =>
    zoneDepotArchiveComptable.addEventListener(evt, (e) => {
      e.preventDefault();
      zoneDepotArchiveComptable.classList.add("zone-depot-survol");
    })
  );
  ["dragleave", "drop"].forEach((evt) =>
    zoneDepotArchiveComptable.addEventListener(evt, (e) => {
      e.preventDefault();
      zoneDepotArchiveComptable.classList.remove("zone-depot-survol");
    })
  );
  zoneDepotArchiveComptable.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) ajouterFichiersArchiveComptable(e.dataTransfer.files);
  });

  document.getElementById("btn-vider-import-archive-comptable").addEventListener("click", () => {
    fichiersArchiveComptableSelectionnes = [];
    rendreSelectionArchiveComptable();
  });

  document.getElementById("btn-lancer-import-archive-comptable").addEventListener("click", async () => {
    const resultatDiv = document.getElementById("resultat-import-archive-comptable");
    const boutonImporter = document.getElementById("btn-lancer-import-archive-comptable");
    const fichiers = fichiersArchiveComptableSelectionnes;
    if (fichiers.length === 0) return;

    // Un unique .zip -> deballage cote serveur ; toute autre combinaison
    // (un ou plusieurs PDF/JPEG/PNG, meme un seul) -> depot direct.
    const estUnZipSeul = fichiers.length === 1 && fichiers[0].name.toLowerCase().endsWith(".zip");
    const donnees = new FormData();
    if (estUnZipSeul) {
      donnees.append("archive", fichiers[0]);
    } else {
      for (const f of fichiers) {
        if (f.name.toLowerCase().endsWith(".zip")) continue; // melange zip + fichiers : le zip seul n'est pas deballe ici, ignore plutot que mal interprete.
        donnees.append("fichiers", f);
      }
    }

    boutonImporter.disabled = true;
    resultatDiv.textContent = "Envoi en cours… (peut prendre un moment pour plusieurs centaines de fichiers)";
    const depuis = new Date();
    try {
      const res = await fetch(estUnZipSeul ? "/api/archives-comptables/import" : "/api/archives-comptables/import-fichiers", {
        method: "POST",
        body: donnees,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.erreur || "Échec de l'import.");
      resultatDiv.innerHTML = `${data.total} fichier(s) reçu(s), analyse en cours en arrière-plan…`;
      fichiersArchiveComptableSelectionnes = [];
      rendreSelectionArchiveComptable();
      attendreResultatTraitementArchiveComptable(resultatDiv, "archive_comptable_import_termine", "archive_comptable_import_erreur", depuis);
    } catch (err) {
      resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
      boutonImporter.disabled = fichiersArchiveComptableSelectionnes.length === 0;
    }
  });
}

// --- Module natif devis/facture/planning (Phase 1 : devis) ----------------
//
// Remplace progressivement Synec (logiciel externe sans API, voir
// src/services/synecDevis.ts) : creation de devis directement dans l'app,
// numerotation legale sequentielle par societe (src/services/numerotation.ts),
// meme pattern CRUD que Visio (creerPanneauDetail, modale de creation).

const LIBELLES_STATUT_DEVIS = {
  brouillon: "Brouillon",
  envoye: "Envoyé",
  accepte: "Accepté",
  refuse: "Refusé",
  expire: "Expiré",
  transforme_en_facture: "Transformé en facture",
};
const TVA_OPTIONS_DEVIS = [
  ["20", "20%"],
  ["10", "10%"],
  ["5.5", "5,5%"],
  ["2.1", "2,1%"],
  ["8.5", "8,5%"],
  ["non_applicable", "Non applicable"],
  ["non_defini", "Non défini"],
];

const devisEtat = { page: 1, parPage: 25, statut: "", recherche: "", societeId: "", detailId: null };
let devisDetailCourant = null;
let devisSocietes = [];

function devisRenduStatutPoint(statut) {
  return `<span class="cab-statut-point cab-statut-${statut}">${echapper(LIBELLES_STATUT_DEVIS[statut] || statut)}</span>`;
}
function fmtMontantDevis(n) {
  return `${Number(n).toFixed(2).replace(".", ",")} €`;
}

async function chargerSocietesDevis() {
  const selectFiltre = document.getElementById("devis-filtre-societe");
  const selectCreation = document.getElementById("devis-creer-societe");
  if (!selectFiltre && !selectCreation) return;
  const res = await fetch("/api/societes");
  devisSocietes = await res.json();
  if (selectFiltre) {
    selectFiltre.innerHTML =
      `<option value="">Toutes les sociétés</option>` + devisSocietes.map((s) => `<option value="${s.id}">${echapper(s.nom)}</option>`).join("");
  }
  if (selectCreation) {
    selectCreation.innerHTML = `<option value="">Société...</option>` + devisSocietes.map((s) => `<option value="${s.id}">${echapper(s.nom)}</option>`).join("");
  }
}

async function chargerDevis() {
  if (!document.getElementById("devis-tbody")) return;
  const params = new URLSearchParams();
  if (devisEtat.statut) params.set("statut", devisEtat.statut);
  if (devisEtat.recherche) params.set("recherche", devisEtat.recherche);
  if (devisEtat.societeId) params.set("societeId", devisEtat.societeId);
  params.set("page", String(devisEtat.page));
  params.set("parPage", String(devisEtat.parPage));

  const res = await fetch(`/api/devis?${params.toString()}`);
  const resultat = await res.json();

  const tbody = document.getElementById("devis-tbody");
  const cartes = document.getElementById("devis-cartes");
  const etatVide = document.getElementById("devis-etat-vide");
  if (resultat.devis.length === 0) {
    tbody.innerHTML = "";
    cartes.innerHTML = "";
    etatVide.hidden = false;
  } else {
    etatVide.hidden = true;
    tbody.innerHTML = resultat.devis
      .map(
        (d) => `
      <tr class="cab-ligne-cliquable${devisEtat.detailId === d.id ? " cab-ligne-selectionnee" : ""}" onclick="devisOuvrirDetail('${d.id}')">
        <td>${echapper(d.numero)}</td>
        <td>${echapper(d.clientNom)}</td>
        <td>${echapper(d.societe?.nom || "—")}</td>
        <td>${fmtDate(d.dateEmission)}</td>
        <td>${devisRenduStatutPoint(d.statut)}</td>
        <td>${fmtMontantDevis(d.montantTTC)}</td>
      </tr>`
      )
      .join("");
    cartes.innerHTML = resultat.devis
      .map((d) =>
        construireCarteLigne({
          titre: echapper(d.numero),
          montant: fmtMontantDevis(d.montantTTC),
          metaGauche: echapper(d.clientNom),
          statutHtml: devisRenduStatutPoint(d.statut),
          onclick: `devisOuvrirDetail('${d.id}')`,
        })
      )
      .join("");
  }

  const pagination = document.getElementById("devis-pagination");
  const nbPages = Math.max(1, Math.ceil(resultat.total / resultat.parPage));
  if (resultat.total === 0) {
    pagination.hidden = true;
  } else {
    pagination.hidden = false;
    const debut = (resultat.page - 1) * resultat.parPage + 1;
    const fin = Math.min(resultat.page * resultat.parPage, resultat.total);
    document.getElementById("devis-pagination-info").textContent = `${debut}–${fin} sur ${resultat.total}`;
    const pagesHtml = [];
    pagesHtml.push(`<button type="button" ${resultat.page <= 1 ? "disabled" : ""} onclick="devisChangerPage(${resultat.page - 1})">‹</button>`);
    for (let p = 1; p <= nbPages; p++) {
      pagesHtml.push(`<button type="button" class="${p === resultat.page ? "actif" : ""}" onclick="devisChangerPage(${p})">${p}</button>`);
    }
    pagesHtml.push(`<button type="button" ${resultat.page >= nbPages ? "disabled" : ""} onclick="devisChangerPage(${resultat.page + 1})">›</button>`);
    document.getElementById("devis-pagination-pages").innerHTML = pagesHtml.join("");
  }
}
window.devisChangerPage = (page) => {
  devisEtat.page = page;
  chargerDevis();
};

function devisCreerLigneHtml() {
  return `
    <div class="devis-ligne-form">
      <input type="text" class="devis-ligne-nom" placeholder="Désignation" required />
      <input type="text" class="devis-ligne-description" placeholder="Description (optionnel)" />
      <input type="number" class="devis-ligne-quantite" placeholder="Qté" value="1" min="0" step="0.01" />
      <input type="number" class="devis-ligne-prix" placeholder="Prix U. HT" min="0" step="0.01" required />
      <select class="devis-ligne-tva">${TVA_OPTIONS_DEVIS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
      <button type="button" class="ghost" onclick="this.closest('.devis-ligne-form').remove()">✕</button>
    </div>`;
}

function devisInitialiserControles() {
  const segments = document.getElementById("devis-segments");
  if (segments && !segments.dataset.initialise) {
    segments.querySelectorAll(".cab-segment").forEach((bouton) => {
      bouton.addEventListener("click", () => {
        segments.querySelectorAll(".cab-segment").forEach((b) => {
          b.classList.toggle("actif", b === bouton);
          b.setAttribute("aria-selected", b === bouton ? "true" : "false");
        });
        devisEtat.statut = bouton.dataset.statut;
        devisEtat.page = 1;
        chargerDevis();
      });
    });
    segments.dataset.initialise = "1";
  }

  const recherche = document.getElementById("devis-recherche");
  if (recherche && !recherche.dataset.initialise) {
    let minuteur;
    recherche.addEventListener("input", () => {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        devisEtat.recherche = recherche.value.trim();
        devisEtat.page = 1;
        chargerDevis();
      }, 300);
    });
    recherche.dataset.initialise = "1";
  }

  const filtreSociete = document.getElementById("devis-filtre-societe");
  if (filtreSociete && !filtreSociete.dataset.initialise) {
    filtreSociete.addEventListener("change", () => {
      devisEtat.societeId = filtreSociete.value;
      devisEtat.page = 1;
      chargerDevis();
    });
    filtreSociete.dataset.initialise = "1";
  }

  devisPanneau.initialiserFermeture();
  const panneauDevis = document.getElementById("devis-detail-panneau");
  if (panneauDevis) {
    panneauDevis.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      if (bouton.dataset.initialise) return;
      bouton.addEventListener("click", () => devisPanneau.basculerOnglet(bouton.dataset.detailOnglet));
      bouton.dataset.initialise = "1";
    });
  }

  const btnNouveau = document.getElementById("devis-btn-nouveau");
  if (btnNouveau && !btnNouveau.dataset.initialise) {
    btnNouveau.addEventListener("click", () => {
      const lignesConteneur = document.getElementById("devis-creer-lignes");
      lignesConteneur.innerHTML = devisCreerLigneHtml();
      document.getElementById("devis-creer-resultat").innerHTML = "";
      document.getElementById("devis-nouveau-modal").hidden = false;
    });
    btnNouveau.dataset.initialise = "1";
  }
  document.getElementById("devis-nouveau-fermer")?.addEventListener("click", () => {
    document.getElementById("devis-nouveau-modal").hidden = true;
  });
  document.getElementById("devis-creer-ajouter-ligne")?.addEventListener("click", () => {
    document.getElementById("devis-creer-lignes").insertAdjacentHTML("beforeend", devisCreerLigneHtml());
  });

  const formCreer = document.getElementById("form-devis-creer");
  if (formCreer && !formCreer.dataset.initialise) {
    formCreer.addEventListener("submit", async (e) => {
      e.preventDefault();
      const resultatDiv = document.getElementById("devis-creer-resultat");
      const lignes = Array.from(document.querySelectorAll("#devis-creer-lignes .devis-ligne-form")).map((ligne) => ({
        nom: ligne.querySelector(".devis-ligne-nom").value,
        description: ligne.querySelector(".devis-ligne-description").value || undefined,
        quantite: Number(ligne.querySelector(".devis-ligne-quantite").value) || 1,
        prixUnitaireHT: Number(ligne.querySelector(".devis-ligne-prix").value),
        tva: ligne.querySelector(".devis-ligne-tva").value,
      }));
      const corps = {
        societeId: document.getElementById("devis-creer-societe").value,
        clientNom: document.getElementById("devis-creer-client-nom").value,
        adresseChantier: document.getElementById("devis-creer-adresse-chantier").value || undefined,
        validiteJours: Number(document.getElementById("devis-creer-validite-jours").value) || 30,
        acompteDemandeEuros: document.getElementById("devis-creer-acompte").value ? Number(document.getElementById("devis-creer-acompte").value) : undefined,
        heureArrivee: document.getElementById("devis-creer-heure-arrivee").value || undefined,
        signataire: document.getElementById("devis-creer-signataire").value || undefined,
        noteInternePrimaire: document.getElementById("devis-creer-note-primaire").value || undefined,
        noteInterneSecondaire: document.getElementById("devis-creer-note-secondaire").value || undefined,
        lignes,
      };
      try {
        const res = await fetch("/api/devis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corps),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Création impossible.");
        formCreer.reset();
        document.getElementById("devis-nouveau-modal").hidden = true;
        devisEtat.page = 1;
        await chargerDevis();
      } catch (err) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
      }
    });
    formCreer.dataset.initialise = "1";
  }
}

// --- Devis : fiche détail (panneau latéral, comme Visio) -------------------

const devisPanneau = creerPanneauDetail("devis", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/devis/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Devis introuvable.");
    const detail = await res.json();
    devisDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => devisRenduDetail(detail),
  chargerDocument: () => devisChargerDocumentDetail(),
});

function devisBasculerOngletDetail(nom) {
  devisPanneau.basculerOnglet(nom);
}
window.devisBasculerOngletDetail = devisBasculerOngletDetail;

function devisOuvrirDetail(id) {
  devisEtat.detailId = id;
  devisPanneau.ouvrir(id);
}
window.devisOuvrirDetail = devisOuvrirDetail;

function devisFermerDetail() {
  devisEtat.detailId = null;
  devisDetailCourant = null;
  devisPanneau.fermer();
}
window.devisFermerDetail = devisFermerDetail;

function devisRenduDetail(detail) {
  document.getElementById("devis-detail-titre").textContent = detail.numero;
  const statutSpan = document.getElementById("devis-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = LIBELLES_STATUT_DEVIS[detail.statut] || detail.statut;

  const lignesHtml = detail.lignes
    .map(
      (l) => `
      <tr>
        <td>${echapper(l.nom)}${l.description ? `<br><span class="aide-inline">${echapper(l.description)}</span>` : ""}</td>
        <td>${l.quantite}</td>
        <td>${fmtMontantDevis(l.prixUnitaireHT)}</td>
        <td>${fmtMontantDevis(l.totalHT)}</td>
      </tr>`
    )
    .join("");

  const lignesInfo = [
    ["Société", echapper(detail.societe?.nom || "—")],
    ["Client", echapper(detail.clientNom)],
    ["Émis le", echapper(fmtDate(detail.dateEmission))],
    ["Valide jusqu'au", echapper(detail.dateValiditeLimite ? fmtDate(detail.dateValiditeLimite) : "—")],
  ];
  if (detail.adresseChantier) lignesInfo.push(["Adresse chantier", echapper(detail.adresseChantier)]);
  if (detail.acompteDemandeEuros) lignesInfo.push(["Acompte demandé", fmtMontantDevis(detail.acompteDemandeEuros)]);
  if (detail.motifRefus) lignesInfo.push(["Motif du refus", echapper(detail.motifRefus)]);

  document.getElementById("devis-detail-details").innerHTML = `
    ${lignesInfo.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <h3 style="margin-top:16px">Lignes</h3>
    <div class="table-scroll"><table><thead><tr><th>Désignation</th><th>Qté</th><th>Prix U. HT</th><th>Total HT</th></tr></thead><tbody>${lignesHtml}</tbody></table></div>
    <div class="cab-detail-ligne" style="margin-top:8px"><span>Total HT</span><span>${fmtMontantDevis(detail.montantHT)}</span></div>
    <div class="cab-detail-ligne"><span>TVA</span><span>${fmtMontantDevis(detail.montantTVA)}</span></div>
    <div class="cab-detail-ligne"><span><strong>Total TTC</strong></span><span><strong>${fmtMontantDevis(detail.montantTTC)}</strong></span></div>`;

  const actions = document.getElementById("devis-detail-actions");
  const boutons = [`<button type="button" class="ghost" onclick="devisBasculerOngletDetail('document')">Voir le document</button>`];
  if (detail.statut === "brouillon") {
    boutons.push(`<button type="button" onclick="devisChangerStatut('${detail.id}', 'envoye', this)">Envoyer</button>`);
    boutons.push(`<button type="button" class="ghost" onclick="devisSupprimer('${detail.id}', this)">Supprimer</button>`);
  } else if (detail.statut === "envoye") {
    boutons.push(`<button type="button" onclick="devisChangerStatut('${detail.id}', 'accepte', this)">Marquer accepté</button>`);
    boutons.push(`<button type="button" class="ghost" onclick="devisRefuser('${detail.id}', this)">Marquer refusé</button>`);
  } else if (detail.statut === "accepte") {
    boutons.push(`<button type="button" onclick="devisTransformerEnFacture('${detail.id}', this)">Transformer en facture</button>`);
  }
  actions.innerHTML = boutons.join("");
}

async function devisTransformerEnFacture(id, bouton) {
  if (!confirm("Transformer ce devis en facture ? Cette action attribue un numéro de facture définitif et ne peut pas être annulée.")) return;
  if (bouton) { bouton.disabled = true; bouton.textContent = "Transformation…"; }
  try {
    const res = await fetch(`/api/devis/${id}/transformer-en-facture`, { method: "POST" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Transformation impossible.");
    devisFermerDetail();
    await chargerDevis();
    await chargerFacturesImpayees();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Transformer en facture"; }
    alert(err.message);
  }
}
window.devisTransformerEnFacture = devisTransformerEnFacture;

function devisChargerDocumentDetail() {
  if (!devisDetailCourant) return;
  const conteneur = document.getElementById("devis-detail-document");
  afficherPdfDansConteneur(conteneur, `/api/devis/${devisDetailCourant.id}/pdf`, `${devisDetailCourant.numero}.pdf`);
}

async function devisChangerStatut(id, statut, bouton, motifRefus) {
  if (bouton) bouton.disabled = true;
  try {
    const res = await fetch(`/api/devis/${id}/statut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statut, motifRefus }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Changement de statut impossible.");
    devisPanneau.ouvrir(id);
    await chargerDevis();
  } catch (err) {
    if (bouton) bouton.disabled = false;
    alert(err.message);
  }
}
window.devisChangerStatut = devisChangerStatut;

function devisRefuser(id, bouton) {
  const motifRefus = prompt("Motif du refus (optionnel) :") || undefined;
  devisChangerStatut(id, "refuse", bouton, motifRefus);
}
window.devisRefuser = devisRefuser;

async function devisSupprimer(id, bouton) {
  if (!confirm("Supprimer ce devis (brouillon) ? Cette action est définitive.")) return;
  if (bouton) { bouton.disabled = true; bouton.textContent = "Suppression…"; }
  try {
    const res = await fetch(`/api/devis/${id}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Suppression impossible.");
    devisFermerDetail();
    await chargerDevis();
  } catch (err) {
    if (bouton) { bouton.disabled = false; bouton.textContent = "Supprimer"; }
    alert(err.message);
  }
}
window.devisSupprimer = devisSupprimer;

// --- Module natif devis/facture/planning (Phase 2 : factures natives) ----
//
// Upgrade de l'ecran "Factures impayees" (jusqu'ici 100% lecture seule,
// aucun clic de ligne) en panneau de detail cliquable (pattern Visio/Devis).
// Les factures d'origine "synec" restent en lecture seule (pas de lignes,
// pas d'edition, pas de PDF natif) ; les factures "native" sont editables
// et peuvent recevoir un encaissement manuel.

let tfDetailCourant = null;

function tfCreerLigneHtml() {
  return `
    <div class="devis-ligne-form">
      <input type="text" class="devis-ligne-nom" placeholder="Désignation" required />
      <input type="text" class="devis-ligne-description" placeholder="Description (optionnel)" />
      <input type="number" class="devis-ligne-quantite" placeholder="Qté" value="1" min="0" step="0.01" />
      <input type="number" class="devis-ligne-prix" placeholder="Prix U. HT" min="0" step="0.01" required />
      <select class="devis-ligne-tva">${TVA_OPTIONS_DEVIS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
      <button type="button" class="ghost" onclick="this.closest('.devis-ligne-form').remove()">✕</button>
    </div>`;
}

function tfLignesDepuisFormulaire(conteneurId) {
  return Array.from(document.querySelectorAll(`#${conteneurId} .devis-ligne-form`)).map((ligne) => ({
    nom: ligne.querySelector(".devis-ligne-nom").value,
    description: ligne.querySelector(".devis-ligne-description").value || undefined,
    quantite: Number(ligne.querySelector(".devis-ligne-quantite").value) || 1,
    prixUnitaireHT: Number(ligne.querySelector(".devis-ligne-prix").value),
    tva: ligne.querySelector(".devis-ligne-tva").value,
  }));
}

function tfInitialiserControles() {
  tfPanneau.initialiserFermeture();
  const panneauTf = document.getElementById("tf-detail-panneau");
  if (panneauTf) {
    panneauTf.querySelectorAll(".cab-detail-onglet").forEach((bouton) => {
      if (bouton.dataset.initialise) return;
      bouton.addEventListener("click", () => tfPanneau.basculerOnglet(bouton.dataset.detailOnglet));
      bouton.dataset.initialise = "1";
    });
  }

  const btnNouvelle = document.getElementById("tf-btn-nouvelle");
  if (btnNouvelle && !btnNouvelle.dataset.initialise) {
    btnNouvelle.addEventListener("click", async () => {
      const selectSociete = document.getElementById("tf-creer-societe");
      if (devisSocietes.length === 0) await chargerSocietesDevis();
      selectSociete.innerHTML = `<option value="">Société...</option>` + devisSocietes.map((s) => `<option value="${s.id}">${echapper(s.nom)}</option>`).join("");
      document.getElementById("tf-creer-lignes").innerHTML = tfCreerLigneHtml();
      document.getElementById("tf-creer-resultat").innerHTML = "";
      document.getElementById("tf-nouvelle-modal").hidden = false;
    });
    btnNouvelle.dataset.initialise = "1";
  }
  document.getElementById("tf-nouvelle-fermer")?.addEventListener("click", () => {
    document.getElementById("tf-nouvelle-modal").hidden = true;
  });
  document.getElementById("tf-creer-ajouter-ligne")?.addEventListener("click", () => {
    document.getElementById("tf-creer-lignes").insertAdjacentHTML("beforeend", tfCreerLigneHtml());
  });

  const formCreer = document.getElementById("form-tf-creer");
  if (formCreer && !formCreer.dataset.initialise) {
    formCreer.addEventListener("submit", async (e) => {
      e.preventDefault();
      const resultatDiv = document.getElementById("tf-creer-resultat");
      const corps = {
        societeId: document.getElementById("tf-creer-societe").value,
        clientNom: document.getElementById("tf-creer-client-nom").value,
        joursEcheance: Number(document.getElementById("tf-creer-jours-echeance").value) || 30,
        lignes: tfLignesDepuisFormulaire("tf-creer-lignes"),
      };
      try {
        const res = await fetch("/api/factures-natives", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corps),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Création impossible.");
        formCreer.reset();
        document.getElementById("tf-nouvelle-modal").hidden = true;
        await chargerFacturesImpayees();
      } catch (err) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
      }
    });
    formCreer.dataset.initialise = "1";
  }

  document.getElementById("tf-encaissement-fermer")?.addEventListener("click", () => {
    document.getElementById("tf-encaissement-modal").hidden = true;
  });
  const formEncaissement = document.getElementById("form-tf-encaissement");
  if (formEncaissement && !formEncaissement.dataset.initialise) {
    formEncaissement.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!tfDetailCourant) return;
      const resultatDiv = document.getElementById("tf-encaissement-resultat");
      const corps = {
        montant: Number(document.getElementById("tf-encaissement-montant").value),
        mode: document.getElementById("tf-encaissement-mode").value,
        date: document.getElementById("tf-encaissement-date").value || undefined,
        note: document.getElementById("tf-encaissement-note").value || undefined,
      };
      try {
        const res = await fetch(`/api/factures/${tfDetailCourant.id}/encaissements`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corps),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Enregistrement impossible.");
        formEncaissement.reset();
        document.getElementById("tf-encaissement-modal").hidden = true;
        tfPanneau.ouvrir(tfDetailCourant.id);
        await chargerFacturesImpayees();
      } catch (err) {
        resultatDiv.innerHTML = `<span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
      }
    });
    formEncaissement.dataset.initialise = "1";
  }
}

const tfPanneau = creerPanneauDetail("tf", {
  chargerDetail: async (id) => {
    const res = await fetch(`/api/factures/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.erreur || "Facture introuvable.");
    const detail = await res.json();
    tfDetailCourant = detail;
    return detail;
  },
  rendu: (detail) => tfRenduDetail(detail),
  chargerDocument: () => tfChargerDocumentDetail(),
});

function tfOuvrirDetail(id) {
  tfPanneau.ouvrir(id);
}
window.tfOuvrirDetail = tfOuvrirDetail;

function tfFermerDetail() {
  tfDetailCourant = null;
  tfPanneau.fermer();
}
window.tfFermerDetail = tfFermerDetail;

function tfBasculerOngletDetail(nom) {
  tfPanneau.basculerOnglet(nom);
}
window.tfBasculerOngletDetail = tfBasculerOngletDetail;

function tfRenduDetail(detail) {
  document.getElementById("tf-detail-titre").textContent = detail.reference;
  const statutSpan = document.getElementById("tf-detail-statut");
  statutSpan.className = `cab-statut-point cab-statut-${detail.statut}`;
  statutSpan.textContent = LIBELLE_STATUT_FACTURE[detail.statut] || detail.statut;

  const estNative = detail.origine === "native";
  const lignesInfo = [
    ["Origine", estNative ? "Native" : "Synec (import)"],
    ["Société", echapper(detail.societe?.nom || "—")],
    ["Client", echapper(detail.clientNom)],
    ["Émis le", echapper(fmtDate(detail.dateEmission))],
    ["Échéance", echapper(detail.dateEcheance ? fmtDate(detail.dateEcheance) : "—")],
  ];

  const lignesTableHtml = detail.lignes?.length
    ? `<h3 style="margin-top:16px">Lignes</h3>
       <div class="table-scroll"><table><thead><tr><th>Désignation</th><th>Qté</th><th>Prix U. HT</th><th>Total HT</th></tr></thead><tbody>
       ${detail.lignes
         .map(
           (l) => `<tr><td>${echapper(l.nom)}${l.description ? `<br><span class="aide-inline">${echapper(l.description)}</span>` : ""}</td><td>${l.quantite}</td><td>${fmtMontant(l.prixUnitaireHT)}</td><td>${fmtMontant(l.totalHT)}</td></tr>`
         )
         .join("")}
       </tbody></table></div>`
    : "";

  const encaissementsHtml = detail.encaissements?.length
    ? `<h3 style="margin-top:16px">Encaissements</h3>
       <ul class="rapprochement-historique">
       ${detail.encaissements.map((e) => `<li>${echapper(fmtDate(e.date))} — ${fmtMontant(e.montant)} (${echapper(e.mode)})${e.note ? ` — ${echapper(e.note)}` : ""}</li>`).join("")}
       </ul>`
    : `<p class="liste-vide" style="margin-top:16px">Aucun encaissement enregistré.</p>`;

  document.getElementById("tf-detail-details").innerHTML = `
    ${lignesInfo.map(([label, valeur]) => `<div class="cab-detail-ligne"><span>${label}</span><span>${valeur}</span></div>`).join("")}
    <div class="cab-detail-ligne"><span>Montant HT</span><span>${fmtMontant(detail.montantHT || 0)}</span></div>
    <div class="cab-detail-ligne"><span><strong>Montant TTC</strong></span><span><strong>${fmtMontant(detail.montantTTC)}</strong></span></div>
    <div class="cab-detail-ligne"><span>Réglé</span><span>${fmtMontant(detail.montantRegle || 0)}</span></div>
    ${lignesTableHtml}
    ${encaissementsHtml}`;

  const actions = document.getElementById("tf-detail-actions");
  const boutons = [];
  if (estNative) {
    boutons.push(`<button type="button" class="ghost" onclick="tfBasculerOngletDetail('document')">Voir le document</button>`);
    if (detail.statut !== "payee") {
      boutons.push(`<button type="button" onclick="tfOuvrirEncaissement()">Enregistrer un encaissement</button>`);
    }
  }
  actions.innerHTML = boutons.join("");
}

function tfOuvrirEncaissement() {
  document.getElementById("form-tf-encaissement").reset();
  document.getElementById("tf-encaissement-resultat").innerHTML = "";
  document.getElementById("tf-encaissement-modal").hidden = false;
}
window.tfOuvrirEncaissement = tfOuvrirEncaissement;

function tfChargerDocumentDetail() {
  if (!tfDetailCourant) return;
  const conteneur = document.getElementById("tf-detail-document");
  if (tfDetailCourant.origine !== "native") {
    conteneur.innerHTML = `<p class="liste-vide">Document PDF disponible uniquement pour une facture native (une facture Synec n'a pas de PDF généré par l'app).</p>`;
    return;
  }
  afficherPdfDansConteneur(conteneur, `/api/factures/${tfDetailCourant.id}/pdf`, `${tfDetailCourant.reference}.pdf`);
}

// Force un nouveau calcul de mise en page/peinture sur tout le document -
// tentative supplementaire contre le "fondu" assombri persistant signale
// par l'utilisateur sur Accueil et Factures fournisseurs : rien dans le
// DOM/CSS ne l'explique (overlay verifie ferme, aucune regle de couleur
// correspondante), et il apparait precisement sur les cartes mises a jour
// PENDANT la rafale de ~30 chargements paralleles ci-dessous - compatible
// avec un calque de peinture reste "fige" cote navigateur tant qu'aucun
// evenement de mise en page ulterieur ne le force a se recalculer (un
// changement d'onglet, qui masque/affiche via display plutot que de
// recalculer le contenu deja peint, ne suffit pas). Inoffensif si ce n'est
// pas la cause : un reflow force ne change rien visuellement quand tout
// est deja correct.
function forcerNouveauCalqueAffichage() {
  const corps = document.body;
  corps.style.display = "none";
  void corps.offsetHeight;
  corps.style.display = "";
}

async function rafraichirTout() {
  ffInitialiserControles();
  visioInitialiserControles();
  devisInitialiserControles();
  tfInitialiserControles();
  trInitialiserSynthesePeriode();
  mouvInitialiserPeriode();
  mouvPanneau.initialiserFermeture();
  suivimoisPanneau.initialiserFermeture();
  archvmcInitialiserPeriode();
  archv2InitialiserPeriode();
  initialiserSousNav("factures");
  initialiserSousNav("tresorerie");
  initialiserSousNav("marketing");
  await Promise.all([chargerCockpit(), chargerGraphiqueCa(), chargerImports(), chargerMouvementsBancaires(), chargerTresorerieSynthese(), chargerFacturesImpayees(), chargerStatutGmail(), chargerStatutStripe(), chargerStatutSynec(), chargerStatutOvh(), chargerCentreSynchronisation(), chargerStatutGoogleAds(), chargerPropositionsAds(), chargerStatutReseauxSociaux(), chargerPropositionsReseauxSociaux(), chargerStatutGoogleBusiness(), chargerPropositionsPagesJaunes(), chargerAnomalies(), chargerRelances(), chargerFacturesFournisseurs(), chargerFacturesDextEnvoyees(), chargerFacturesFournisseursUnifiees(), chargerFournisseurs(), chargerDepensesFournisseurs(), chargerDecisions(), chargerJournal(), chargerActivitesRealisations(), chargerPhotosRealisations(), chargerSessionsVisio(), chargerSocietesDevis(), chargerDevis(), chargerArchivesComptables(), chargerArchivesMoisCourant(), chargerArchivesAnnees(), chargerArchivesAVerifier(), chargerSuiviMensuel()]);
  requestAnimationFrame(forcerNouveauCalqueAffichage);
}

document.getElementById("form-import").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-fichier");
  const resultatDiv = document.getElementById("resultat-import");
  const fichiers = Array.from(input.files || []);
  if (fichiers.length === 0) return;

  // Un fichier a la fois vers /api/import (le serveur ne lit qu'un fichier
  // par appel) - une ligne de resultat par fichier, affichee au fur et a
  // mesure plutot que d'attendre la fin de tous les envois.
  const lignes = fichiers.map((f) => `<li>${echapper(f.name)} — en cours…</li>`);
  resultatDiv.innerHTML = `<ul class="zone-depot-liste">${lignes.join("")}</ul>`;
  const items = resultatDiv.querySelectorAll("li");

  for (let i = 0; i < fichiers.length; i++) {
    const formData = new FormData();
    formData.append("fichier", fichiers[i]);
    try {
      const res = await fetch("/api/import", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) {
        items[i].innerHTML = `${echapper(fichiers[i].name)} — <span class="badge badge-echec">Erreur</span> ${echapper(data.erreur)}`;
        continue;
      }
      items[i].innerHTML = `
        ${echapper(fichiers[i].name)} —
        <span class="badge badge-${data.statut}">${data.statut}</span>
        Type détecté : <strong>${echapper(data.typeDetecte)}</strong> —
        ${data.nbNouveaux} nouveau(x), ${data.nbDoublons} doublon(s), ${data.nbErreurs} erreur(s) sur ${data.nbLignes} ligne(s).
      `;
    } catch (err) {
      items[i].innerHTML = `${echapper(fichiers[i].name)} — <span class="badge badge-echec">Erreur</span> ${echapper(err.message)}`;
    }
  }

  input.value = "";
  await rafraichirTout();
});

rafraichirTout();

// Rafraichissement automatique ("plus dynamique", demande explicite) : toutes
// les 2 minutes, uniquement si l'onglet du navigateur est au premier plan -
// inutile de solliciter le serveur pendant que la page est en arriere-plan,
// et surtout d'interrompre une saisie en cours dans le formulaire Morgane ou
// la selection d'anomalies (rafraichirTout() ne touche a aucun champ de
// formulaire, uniquement a des listes en lecture).
setInterval(() => {
  if (document.visibilityState === "visible") rafraichirTout();
}, 120000);
