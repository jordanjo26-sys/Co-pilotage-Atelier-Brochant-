const fmtMontant = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n || 0);

function definirMeta(id, texte) {
  const span = document.getElementById(id);
  if (span) span.textContent = texte;
}

/**
 * Accueil V2 (maquette validee par l'utilisateur, decembre 2026) : un pole
 * dont la statistique signale une VRAIE action a faire (facture impayee,
 * demande a saisir, archive a verifier...) est retire de la grille compacte
 * et clone dans la section "A traiter" en haut de page, pour ne plus se
 * perdre parmi les poles purement informatifs (connexions, derniers
 * imports...). Chaque chargerX() n'appelle ceci qu'une fois au chargement de
 * la page (pas de rafraichissement periodique ici) : pas besoin de gerer un
 * retour a l'etat "non urgent".
 */
function definirEtatPole(poleId, { urgent, metaTexte }) {
  definirMeta(`meta-${poleId}`, metaTexte);
  if (!urgent) return;
  const tuile = document.getElementById(`pole-${poleId}`);
  const conteneurUrgent = document.getElementById("section-a-traiter");
  if (!tuile || !conteneurUrgent) return;
  tuile.hidden = true;
  const alerte = tuile.cloneNode(true);
  alerte.removeAttribute("id");
  alerte.className = "carte-pole-urgente";
  alerte.hidden = false;
  conteneurUrgent.appendChild(alerte);
  conteneurUrgent.hidden = false;
}

// Chaque pole affiche un vrai chiffre issu des API existantes (jamais une
// valeur inventee) : si un appel echoue, sa carte garde juste sa description
// sans statistique plutot que d'afficher une erreur qui casse les autres.

async function chargerGestion() {
  try {
    const res = await fetch("/api/dashboard/summary");
    if (!res.ok) return;
    const data = await res.json();
    definirEtatPole("gestion", {
      urgent: data.impayes.nombre > 0,
      metaTexte:
        data.impayes.nombre > 0 ? `${data.impayes.nombre} facture(s) impayée(s) · ${fmtMontant(data.impayes.montantTotal)}` : "Aucun impayé en cours",
    });
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerProspection() {
  try {
    const res = await fetch("/api/prospection/relances-dues");
    if (!res.ok) return;
    const relances = await res.json();
    definirEtatPole("prospection", {
      urgent: relances.length > 0,
      metaTexte: relances.length > 0 ? `${relances.length} relance(s) due(s)` : "Aucune relance due",
    });
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerDemandes() {
  try {
    const res = await fetch("/api/demandes-intervention?statut=a_saisir");
    if (!res.ok) return;
    const demandes = await res.json();
    definirEtatPole("demandes", {
      urgent: demandes.length > 0,
      metaTexte: demandes.length > 0 ? `${demandes.length} demande(s) à saisir` : "Rien à saisir",
    });
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerAds() {
  try {
    const res = await fetch("/api/google-ads/dernier-import");
    if (!res.ok) return;
    const dernier = await res.json();
    definirMeta("meta-ads", dernier ? `Dernier import : ${new Date(dernier.importeLe).toLocaleDateString("fr-FR")}` : "Aucun import encore déposé");
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerReseauxSociaux() {
  try {
    const res = await fetch("/api/reseaux-sociaux/connexion");
    if (!res.ok) return;
    const data = await res.json();
    definirMeta("meta-reseaux-sociaux", data.connecte ? `Connecté — Page « ${data.pageNom} »` : "Non connecté");
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerRealisations() {
  try {
    const res = await fetch("/api/realisations/activites");
    if (!res.ok) return;
    const activites = await res.json();
    const total = activites.reduce((somme, a) => somme + a._count.photos, 0);
    definirMeta("meta-realisations", total > 0 ? `${total} photo(s) au total` : "Aucune photo pour le moment");
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerResultat() {
  try {
    const res = await fetch("/api/dashboard/ca-serie?granularite=mois");
    if (!res.ok) return;
    const serie = await res.json();
    const moisEnCours = serie[serie.length - 1];
    if (moisEnCours) definirMeta("meta-resultat", `CA du mois : ${fmtMontant(moisEnCours.montant)}`);
  } catch {
    // carte conservee sans statistique
  }
}

async function chargerComptabilite() {
  try {
    const res = await fetch("/api/archives-comptables");
    if (!res.ok) return;
    const archives = await res.json();
    if (archives.length === 0) {
      definirMeta("meta-comptabilite", "Aucune archive importée");
      return;
    }
    const aVerifier = archives.filter((a) => a.statut === "a_verifier").length;
    definirEtatPole("comptabilite", {
      urgent: aVerifier > 0,
      metaTexte: aVerifier > 0 ? `${archives.length} archive(s) · ${aVerifier} à vérifier` : `${archives.length} archive(s)`,
    });
  } catch {
    // carte conservee sans statistique
  }
}

chargerGestion();
chargerProspection();
chargerDemandes();
chargerAds();
chargerReseauxSociaux();
chargerResultat();
chargerRealisations();
chargerComptabilite();
