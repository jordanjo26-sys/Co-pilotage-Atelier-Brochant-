import { Router, Request } from "express";
import multer from "multer";
import { PrismaClient } from "@prisma/client";
import { receiveCsv } from "../services/importService";
import {
  creerDevis,
  modifierDevis,
  changerStatutDevis,
  listerDevis,
  obtenirDevis,
  supprimerDevis,
  genererPdfDevis,
  DevisValidationError,
  DevisTransitionError,
} from "../services/devis";
import {
  creerFactureNative,
  transformerDevisEnFacture,
  modifierFactureNative,
  enregistrerEncaissementFacture,
  genererPdfFactureNative,
  FactureNativeValidationError,
  FactureNativeTransitionError,
} from "../services/facturesNatives";
import { logEvenement } from "../services/journalService";
import { getDashboardSummary, getCaSerieTemporelle, getImpayesSerieTemporelle, GranulariteCa } from "../services/dashboardService";
import {
  synchroniserGmail,
  resumerErreurs,
  envoyerDocumentFournisseurVersDext,
  DocumentFournisseurEnvoiError,
  classerAnomalieCommeFacture,
  AnomalieClassificationError,
  extrairePiecesJointes,
  extraireEntete,
  backfillMontantsFacturesSansMontant,
  backfillFournisseurDocumentsSansFournisseur,
} from "../services/gmailSync";
import { envoyerRecapQuotidien, construireRecapQuotidien } from "../services/dailyRecap";
import { envoyerBilanSante, construireBilanSante } from "../services/bilanSante";
import { repondreMorgane, MessageMorgane, PieceJointeMorgane, MIME_PIECES_JOINTES_AUTORISEES } from "../services/morgane";
import { transcrireAudio, TranscriptionAudioError } from "../services/transcriptionAudio";
import { listerComptesBusinessProfile, listerFichesBusinessProfile, GoogleBusinessProfileError } from "../services/googleBusinessProfile";
import { listerFacturesARelancer, envoyerRelance } from "../services/relances";
import { obtenirDepensesFournisseurs, GranulariteDepense } from "../services/depensesFournisseurs";
import {
  listerFournisseurs,
  obtenirFournisseur,
  supprimerFournisseur,
  renommerFournisseur,
  corrigerNomsFournisseursDepuisExpediteur,
  FournisseurAvecFacturesError,
  supprimerDocumentFournisseur,
  saisirMontantDocumentFournisseur,
  MontantDocumentFournisseurError,
  assignerFournisseurDocument,
  FournisseurDocumentError,
  enregistrerFournisseur,
} from "../services/fournisseurs";
import { enregistrerDocumentScanne, DocumentScanneError } from "../services/documentsScannes";
import {
  creerSession as creerSessionVisio,
  listerSessions as listerSessionsVisio,
  obtenirSession as obtenirSessionVisio,
  changerStatutSession as changerStatutSessionVisio,
  genererJetonUtilisateur as genererJetonUtilisateurVisio,
  enregistrerCapture as enregistrerCaptureVisio,
  genererPdfRecapitulatif as genererPdfRecapitulatifVisio,
  mettreAJourMesuresCapture,
  cheminCaptureVisio,
  diagnostiquerLivekit,
  mettreAJourNotes as mettreAJourNotesVisio,
  archiverSession as archiverSessionVisio,
  restaurerSession as restaurerSessionVisio,
  supprimerSessionDefinitivement as supprimerSessionVisioDefinitivement,
  VisioError,
  MesuresCapture,
} from "../services/visio";
import { cheminDocumentGenere, nomFichierGenereValide } from "../services/documentsGeneres";
import { listerDecisions, terminerDecision } from "../services/decisions";
import {
  executerRapprochementBancaire,
  validerRapprochementManuel,
  annulerRapprochementManuel,
  obtenirDetailMouvement,
  obtenirCandidatsMouvement,
} from "../services/rapprochementBancaire";
import { listerDocumentsRemiseCheques } from "../services/remisesChequesDocuments";
import { obtenirStatutMoisBancaire, validerMoisComptable, invaliderMoisComptable } from "../services/suiviMensuel";
import { synchroniserStripe, stripeEstConnecte, derniereSynchroStripe, verifierConnexionStripe } from "../services/stripeSync";
import { synchroniserSynec, synecEstConfigure, derniereSynchroSynec, verifierConnexionSynec, CHEMIN_CAPTURE_ECHEC } from "../services/synecSync";
import { ovhEstConfigure, verifierConnexionOvh, obtenirFacturesBrutesOvh, synchroniserOvh, derniereSynchroOvh } from "../services/ovhFacturation";
import {
  listerFacturesFournisseursUnifiees,
  obtenirDetailFactureFournisseurUnifiee,
  reconcilierDoublonsHistoriquesDext,
  FactureFournisseurUnifieeError,
  StatutFactureUnifiee,
} from "../services/facturesFournisseursUnifiees";
import { existsSync } from "fs";
import fs from "node:fs/promises";
import { getGmailClient } from "../services/googleAuth";
import { gmailEnPause, signalerLimiteGmail, reinitialiserLimiteGmail } from "../services/gmailRateLimit";
import { typeMimePourAffichage } from "../services/fileType";
import { genererPdfFacturesImpayees } from "../services/facturesPdf";
import { genererPdfPaiements } from "../services/paiementsPdf";
import {
  creerDemandeIntervention,
  listerDemandesIntervention,
  marquerDemandeInterventionSaisie,
  modifierDemandeIntervention,
  supprimerDemandeIntervention,
  DemandeInterventionValidationError,
} from "../services/demandesIntervention";
import { envoyerDemandeVersSynec, SynecEcritureError } from "../services/synecEcriture";
import {
  explorerFormulaireDevis,
  explorerDetailDevis,
  listerDevisPourClient,
  creerDevisSynec,
  SynecDevisError,
  CHEMIN_CAPTURE_EXPLORATION as CHEMIN_CAPTURE_EXPLORATION_DEVIS,
} from "../services/synecDevis";
import {
  publierActualite,
  republierActualiteExistante,
  atelierBrochantAdminEstConfigure,
  AtelierBrochantActualiteError,
  CHEMIN_CAPTURE_ECHEC as CHEMIN_CAPTURE_ECHEC_ATELIER_BROCHANT,
} from "../services/atelierBrochantActualites";
import { importerCampagnesAds, dernieresCampagnesImportees } from "../services/googleAdsImport";
import { listerPropositionsAds, accepterPropositionAds, refuserPropositionAds, creerPropositionAds } from "../services/googleAdsActions";
import {
  listerCampagnesAds,
  verifierPolitiqueAnnonces,
  verifierPolitiqueAssets,
  listerActionsConversion,
  diagnosticConfigurationAds,
  diagnosticScopesJeton,
  diagnosticLienGestionnaire,
  listerObjectifsConversionCampagne,
  obtenirForceAnnoncesCampagne,
  listerMotsClesConfigures,
} from "../services/googleAds";
import { diagnostiquerRejetsDext, listerRejetsDext } from "../services/dextDiagnostic";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export function buildRouter(prisma: PrismaClient): Router {
  const router = Router();

  // --- Reception des CSV ------------------------------------------------

  router.post("/import", upload.single("fichier"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ erreur: "Aucun fichier recu (champ attendu : 'fichier')." });
    }
    try {
      const summary = await receiveCsv(prisma, req.file.originalname, req.file.buffer);
      res.status(200).json(summary);
    } catch (err) {
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.get("/imports", async (_req, res) => {
    const imports = await prisma.importBatch.findMany({ orderBy: { dateImport: "desc" }, take: 100 });
    res.json(imports);
  });

  // --- Consultation des donnees normalisees ------------------------------

  router.get("/clients", async (_req, res) => {
    const clients = await prisma.client.findMany({ orderBy: { nom: "asc" }, take: 1000 });
    res.json(clients);
  });

  // 'statut' accepte une liste separee par des virgules (ex.
  // "impayee,partiellement_payee") depuis l'onglet Factures, qui regroupe
  // desormais les deux dans la meme vue filtrable - retro-compatible avec
  // un statut unique (export PDF, etc.).
  router.get("/factures", async (req, res) => {
    const statutBrut = typeof req.query.statut === "string" ? req.query.statut : undefined;
    const statuts = statutBrut ? statutBrut.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    // Tri par date d'EMISSION, pas d'echeance (toujours nulle en pratique,
    // voir getImpayesSerieTemporelle) : la plus ancienne facture impayee
    // en premier, la plus urgente a relancer.
    const factures = await prisma.facture.findMany({
      where: statuts ? { statut: statuts.length > 1 ? { in: statuts } : statuts[0] } : undefined,
      orderBy: { dateEmission: "asc" },
      take: 500,
    });
    res.json(factures);
  });

  // Detail d'une facture, native ou Synec (lignes natives seulement si
  // origine="native" ; encaissements/relances toujours presents dans les
  // deux cas - voir le module natif devis/facture/planning, Phase 2).
  router.get("/factures/:id", async (req, res) => {
    const facture = await prisma.facture.findUnique({
      where: { id: req.params.id },
      include: {
        lignes: { orderBy: { ordre: "asc" } },
        societe: true,
        client: true,
        encaissements: { orderBy: { date: "asc" } },
        relances: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!facture) return res.status(404).json({ erreur: "Facture introuvable." });
    res.json(facture);
  });

  router.post("/factures-natives", async (req, res) => {
    try {
      const facture = await creerFactureNative(prisma, req.body);
      res.status(201).json(facture);
    } catch (err) {
      if (err instanceof FactureNativeValidationError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.patch("/factures/:id", async (req, res) => {
    try {
      const facture = await modifierFactureNative(prisma, req.params.id, req.body);
      res.json(facture);
    } catch (err) {
      if (err instanceof FactureNativeValidationError) return res.status(400).json({ erreur: err.message });
      if (err instanceof FactureNativeTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(404).json({ erreur: "Facture introuvable." });
    }
  });

  router.post("/factures/:id/encaissements", async (req, res) => {
    try {
      const facture = await enregistrerEncaissementFacture(prisma, req.params.id, req.body);
      res.status(201).json(facture);
    } catch (err) {
      if (err instanceof FactureNativeValidationError) return res.status(400).json({ erreur: err.message });
      if (err instanceof FactureNativeTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(404).json({ erreur: "Facture introuvable." });
    }
  });

  router.get("/factures/:id/pdf", async (req, res) => {
    try {
      const pdf = await genererPdfFactureNative(prisma, req.params.id);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="facture-${req.params.id}.pdf"`);
      res.send(pdf);
    } catch (err) {
      if (err instanceof FactureNativeValidationError) return res.status(404).json({ erreur: err.message });
      if (err instanceof FactureNativeTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.post("/devis/:id/transformer-en-facture", async (req, res) => {
    const joursEcheance = req.body?.joursEcheance ? Number(req.body.joursEcheance) : undefined;
    try {
      const facture = await transformerDevisEnFacture(prisma, req.params.id, joursEcheance);
      res.status(201).json(facture);
    } catch (err) {
      if (err instanceof FactureNativeValidationError) return res.status(404).json({ erreur: err.message });
      if (err instanceof FactureNativeTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Consultation des encaissements (detail ligne a ligne des reglements
  // Synec, voir Encaissement) - utile pour diagnostiquer un rapprochement
  // de remise (CB ou cheques) qui ne trouve pas de correspondance : permet
  // de verifier reellement ce qui a ete encaisse a une date donnee plutot
  // que de supposer (section 14). Filtres optionnels mode/depuis/jusqua.
  router.get("/encaissements", async (req, res) => {
    const mode = typeof req.query.mode === "string" ? req.query.mode : undefined;
    const depuisStr = typeof req.query.depuis === "string" ? req.query.depuis : undefined;
    const jusquaStr = typeof req.query.jusqua === "string" ? req.query.jusqua : undefined;
    const depuis = depuisStr ? new Date(depuisStr) : undefined;
    const jusqua = jusquaStr ? new Date(jusquaStr) : undefined;
    const encaissements = await prisma.encaissement.findMany({
      where: {
        ...(mode ? { mode } : {}),
        ...(depuis || jusqua ? { date: { ...(depuis ? { gte: depuis } : {}), ...(jusqua ? { lte: jusqua } : {}) } } : {}),
      },
      include: { facture: { select: { reference: true, clientNom: true } } },
      orderBy: { date: "asc" },
      take: 2000,
    });
    res.json(encaissements);
  });

  // Export PDF des factures impayees (demande explicite de l'utilisateur,
  // apres avoir constate que Morgane ne peut pas generer de document - son
  // jeu d'outils est volontairement limite a des actions/requetes precises).
  // Par defaut "impayee" seule (pas "partiellement_payee" ni "cloturee") :
  // c'est la demande initiale ("toutes les factures impayees"), le parametre
  // reste ajustable si besoin plus tard sans changer la route.
  router.get("/factures/export-pdf", async (req, res) => {
    const statut = typeof req.query.statut === "string" ? req.query.statut : "impayee";
    const factures = await prisma.facture.findMany({
      where: { statut },
      orderBy: { dateEmission: "asc" },
      take: 500,
    });
    const pdf = await genererPdfFacturesImpayees(factures);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="factures-impayees-${new Date().toISOString().slice(0, 10)}.pdf"`);
    res.send(pdf);
  });

  router.get("/paiements", async (_req, res) => {
    const paiements = await prisma.paiement.findMany({ orderBy: { date: "desc" }, take: 500 });
    res.json(paiements);
  });

  router.get("/payouts", async (_req, res) => {
    const payouts = await prisma.payout.findMany({ orderBy: { date: "desc" }, take: 500 });
    res.json(payouts);
  });

  // Ventilation d'un payout : quelles factures / paiements le composent.
  router.get("/payouts/:payoutRef/ventilation", async (req, res) => {
    const { payoutRef } = req.params;
    const payout = await prisma.payout.findUnique({ where: { payoutRef } });
    if (!payout) return res.status(404).json({ erreur: "Payout introuvable." });

    const paiements = await prisma.paiement.findMany({ where: { payoutRef } });
    const brutTotal = paiements.reduce((s, p) => s + p.brut, 0);
    const fraisTotal = paiements.reduce((s, p) => s + p.frais, 0);
    const mouvementBancaire = payout.mouvementBancaireId
      ? await prisma.mouvementBancaire.findUnique({ where: { id: payout.mouvementBancaireId } })
      : null;

    res.json({ payout, paiements, brutTotal, fraisTotal, netTotal: brutTotal - fraisTotal, mouvementBancaire });
  });

  // Relance manuelle du rapprochement (section 5) : utile apres correction
  // d'une donnee (ex. date de payout ajustee) sans avoir a redeposer un
  // fichier pour redeclencher le calcul.
  router.post("/rapprochement-bancaire/executer", async (_req, res) => {
    res.json(await executerRapprochementBancaire(prisma));
  });

  // --- Stripe : synchronisation directe par API (remplace l'import CSV) ---

  router.get("/stripe/status", async (_req, res) => {
    const verification = await verifierConnexionStripe();
    res.json(
      verification.ok
        ? { connecte: true, derniereSynchro: await derniereSynchroStripe(prisma) }
        : { connecte: false, motif: verification.motif }
    );
  });

  // Corps optionnel {"depuis": "AAAA-MM-JJ"} : synchronisation historique
  // ponctuelle au-dela de la fenetre glissante habituelle de 30 jours
  // (voir synchroniserStripe) - trouve en diagnostiquant un export
  // incomplet signale par l'utilisateur, la base ne contenant aucun
  // paiement avant la date de premiere connexion de l'API Stripe.
  router.post("/stripe/sync", async (req, res) => {
    try {
      const brutDepuis = typeof req.body?.depuis === "string" ? req.body.depuis : "";
      const depuisDate = brutDepuis ? new Date(`${brutDepuis}T00:00:00`) : null;
      if (brutDepuis && (!depuisDate || Number.isNaN(depuisDate.getTime()))) {
        return res.status(400).json({ erreur: `Date "depuis" invalide : "${brutDepuis}".` });
      }
      const depuisUnix = depuisDate ? Math.floor(depuisDate.getTime() / 1000) : undefined;
      res.json(await synchroniserStripe(prisma, depuisUnix));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Detail des paiements/payouts effectivement captes par la synchronisation
  // (par API ou par depot CSV, les deux alimentant les memes tables) :
  // jusqu'ici seuls des compteurs agreges etaient visibles au moment d'un
  // clic sur "Synchroniser maintenant", sans aucune liste consultable
  // ensuite - impossible de verifier si un paiement precis a bien ete recu
  // ou non (signale par l'utilisateur en production). Rappel important :
  // ces tables alimentent le rapprochement bancaire (Payout <-> releve),
  // jamais directement le statut payee/impayee d'une Facture client - celui-ci
  // vient exclusivement du champ reglements de l'export Synec (section 4.4).
  // Periode optionnelle (?depuis=AAAA-MM-JJ&jusqua=AAAA-MM-JJ) : demande
  // explicite de l'utilisateur, qui n'avait jusqu'ici aucun moyen de
  // filtrer/exporter les paiements captes sur une plage de dates precise
  // (ex. "du 1er janvier au 30 octobre 2026"). jusqua est inclusif
  // (23:59:59) pour couvrir toute la journee choisie, pas seulement minuit.
  function periodePaiementsDepuisRequete(req: Request): { depuis?: Date; jusqua?: Date } {
    const brutDepuis = typeof req.query.depuis === "string" ? req.query.depuis : "";
    const brutJusqua = typeof req.query.jusqua === "string" ? req.query.jusqua : "";
    const depuis = brutDepuis ? new Date(`${brutDepuis}T00:00:00`) : undefined;
    const jusqua = brutJusqua ? new Date(`${brutJusqua}T23:59:59.999`) : undefined;
    return {
      depuis: depuis && !Number.isNaN(depuis.getTime()) ? depuis : undefined,
      jusqua: jusqua && !Number.isNaN(jusqua.getTime()) ? jusqua : undefined,
    };
  }

  router.get("/stripe/paiements", async (req, res) => {
    const { depuis, jusqua } = periodePaiementsDepuisRequete(req);
    const filtrePeriode = depuis || jusqua ? { date: { ...(depuis ? { gte: depuis } : {}), ...(jusqua ? { lte: jusqua } : {}) } } : {};
    const paiements = await prisma.paiement.findMany({
      where: filtrePeriode,
      orderBy: { date: "desc" },
      // Sans periode : apercu rapide des plus recents (comportement
      // d'origine). Avec periode : l'utilisateur veut TOUT ce qui est
      // dans la plage choisie, pas seulement les 100 plus recents.
      take: depuis || jusqua ? 5000 : 100,
      include: { facture: { select: { reference: true, clientNom: true } } },
    });
    res.json(paiements);
  });

  // Export PDF des paiements captés (demande explicite de l'utilisateur,
  // même logique que l'export PDF des factures impayées), avec la même
  // période optionnelle que /stripe/paiements ci-dessus.
  router.get("/stripe/paiements/export-pdf", async (req, res) => {
    const { depuis, jusqua } = periodePaiementsDepuisRequete(req);
    const filtrePeriode = depuis || jusqua ? { date: { ...(depuis ? { gte: depuis } : {}), ...(jusqua ? { lte: jusqua } : {}) } } : {};
    const paiements = await prisma.paiement.findMany({
      where: filtrePeriode,
      orderBy: { date: "asc" },
      take: 5000,
      include: { facture: { select: { reference: true, clientNom: true } } },
    });
    const pdf = await genererPdfPaiements(paiements, { depuis, jusqua });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="paiements-${new Date().toISOString().slice(0, 10)}.pdf"`);
    res.send(pdf);
  });

  // --- OVHcloud (factures) -------------------------------------------
  // Etape 1 uniquement (voir l'en-tete de ovhFacturation.ts) : statut de
  // connexion + diagnostic brut, pas encore de creation automatique
  // d'ArchiveComptable tant que la forme exacte des champs renvoyes par
  // /me/bill/{id} n'a pas ete verifiee sur le vrai compte de l'utilisateur.
  router.get("/ovh/status", async (_req, res) => {
    const verification = await verifierConnexionOvh();
    res.json(verification.ok ? { connecte: true, derniereSynchro: await derniereSynchroOvh(prisma) } : { connecte: false, motif: verification.motif });
  });

  // Synchronisation manuelle (en plus de la synchronisation automatique,
  // voir demarrerSurveillanceOvh) - utile pour forcer une verification
  // immediate sans attendre le prochain cycle.
  router.post("/ovh/sync", async (_req, res) => {
    if (!ovhEstConfigure()) return res.status(400).json({ erreur: "OVH non configure (OVH_APPLICATION_KEY/OVH_APPLICATION_SECRET/OVH_CONSUMER_KEY)." });
    try {
      res.json(await synchroniserOvh(prisma));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.get("/ovh/factures-brutes", async (req, res) => {
    if (!ovhEstConfigure()) return res.status(400).json({ erreur: "OVH non configure (OVH_APPLICATION_KEY/OVH_APPLICATION_SECRET/OVH_CONSUMER_KEY)." });
    try {
      const limite = req.query.limite ? Number(req.query.limite) : 3;
      res.json(await obtenirFacturesBrutesOvh(limite));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Diagnostic ponctuel (demande explicite de l'utilisateur, plusieurs
  // notifications Dext "Telechargement de documents rejete" recues en
  // vidant le backlog de factures en attente) : lit les notifications de
  // rejet directement dans Gmail et croise chaque document cite avec notre
  // base, pour distinguer un vrai doublon de notre cote d'un document deja
  // present sur Dext par un autre canal. Lecture seule.
  router.get("/dext/rejets", async (req, res) => {
    try {
      const jours = req.query.jours ? Number(req.query.jours) : undefined;
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      // ?brut=true : tous les e-mails Dext trouves (sujet inclus), sans le
      // filtre "rejet" - utile pour diagnostiquer la bonne requete Gmail
      // avant de se fier au filtrage normal.
      if (req.query.brut === "true") {
        return res.json(await listerRejetsDext(prisma, jours, q));
      }
      res.json(await diagnostiquerRejetsDext(prisma, jours, q));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Synec : recuperation automatique des factures (aucune API chez
  // Synec - automatisation par navigateur headless, voir synecSync.ts) ---

  router.get("/synec/status", async (_req, res) => {
    if (!synecEstConfigure()) return res.json({ connecte: false });
    const verification = await verifierConnexionSynec(prisma);
    res.json(
      verification.ok
        ? { connecte: true, derniereSynchro: await derniereSynchroSynec(prisma) }
        : { connecte: false, motif: verification.motif }
    );
  });

  router.post("/synec/sync", async (_req, res) => {
    try {
      res.json(await synchroniserSynec(prisma));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Capture d'ecran du dernier echec de synchroniserSynec (voir
  // synecSync.ts) : un diagnostic textuel seul (URL/titre/texte visible)
  // a montre ses limites apres plusieurs essais infructueux a deviner la
  // structure HTML reelle de Synec sans jamais la voir. Protegee par la
  // meme authentification globale (HTTP Basic Auth nginx) que le reste du
  // site, pas d'authentification applicative supplementaire necessaire.
  router.get("/synec/capture-echec", (_req, res) => {
    if (!existsSync(CHEMIN_CAPTURE_ECHEC)) {
      return res.status(404).send("Aucune capture d'echec disponible pour le moment.");
    }
    res.sendFile(CHEMIN_CAPTURE_ECHEC);
  });

  // Exploration ponctuelle (lecture seule, ne soumet jamais rien) de
  // l'ecran "Devis" de Synec - voir synecDevis.ts. A retirer une fois la
  // creation de devis elle-meme construite et confirmee.
  router.get("/synec/exploration-devis", async (_req, res) => {
    try {
      res.type("text/plain").send(await explorerFormulaireDevis(prisma));
    } catch (err) {
      res.status(400).type("text/plain").send(`Erreur : ${(err as Error).message}`);
    }
  });

  router.get("/synec/exploration-devis-detail", async (req, res) => {
    const nomClient = typeof req.query.client === "string" ? req.query.client : "";
    if (!nomClient) return res.status(400).type("text/plain").send("Paramètre ?client= requis (nom d'un devis existant).");
    try {
      res.type("text/plain").send(await explorerDetailDevis(prisma, nomClient));
    } catch (err) {
      res.status(400).type("text/plain").send(`Erreur : ${(err as Error).message}`);
    }
  });

  // Declenchement manuel de la creation de devis (meme fonction que l'outil
  // Morgane creer_devis_synec) - utile pour un test direct sans passer par
  // le chat, ou en secours si Morgane est indisponible. Memes validations
  // que synecDevis.ts (client existant requis, au moins une ligne).
  router.post("/synec/devis", async (req, res) => {
    try {
      res.json(await creerDevisSynec(prisma, req.body));
    } catch (err) {
      if (err instanceof SynecDevisError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Diagnostic en lecture seule : liste les devis existants pour un nom de
  // client (voir synecDevis.ts) - sert a verifier l'etat reel dans Synec
  // apres un echec de creation (chaque tentative cree un nouvel en-tete).
  router.get("/synec/devis-client", async (req, res) => {
    const nomClient = typeof req.query.client === "string" ? req.query.client : "";
    if (!nomClient) return res.status(400).type("text/plain").send("Paramètre ?client= requis.");
    try {
      res.type("text/plain").send(await listerDevisPourClient(prisma, nomClient));
    } catch (err) {
      res.status(400).type("text/plain").send(`Erreur : ${(err as Error).message}`);
    }
  });

  // Declenchement manuel de la creation/publication d'une actualite
  // atelier-brochant.com (meme fonction que l'outil Morgane
  // publier_actualite_atelier_brochant) - utile pour un test direct sans
  // passer par le chat, ou en secours si Morgane est indisponible.
  router.post("/atelier-brochant/actualite", async (req, res) => {
    if (!atelierBrochantAdminEstConfigure()) {
      return res.status(400).json({ erreur: "Identifiants admin atelier-brochant.com non configures." });
    }
    try {
      res.json(await publierActualite(prisma, req.body, { publierImmediatement: req.body?.publierImmediatement }));
    } catch (err) {
      if (err instanceof AtelierBrochantActualiteError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Republication d'un brouillon reste bloque (voir le correctif dans
  // atelierBrochantActualites.ts) - necessaire pour les 3 actualites
  // publiees a tort comme reussies avant ce correctif.
  router.post("/atelier-brochant/actualite/:id/republier", async (req, res) => {
    if (!atelierBrochantAdminEstConfigure()) {
      return res.status(400).json({ erreur: "Identifiants admin atelier-brochant.com non configures." });
    }
    try {
      res.json(await republierActualiteExistante(prisma, req.params.id));
    } catch (err) {
      if (err instanceof AtelierBrochantActualiteError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Capture d'ecran du dernier echec de publierActualite (voir
  // atelierBrochantActualites.ts) - meme principe que
  // /synec/capture-echec : protegee par la meme authentification globale
  // (HTTP Basic Auth nginx) que le reste du site.
  router.get("/atelier-brochant/capture-echec", (_req, res) => {
    if (!existsSync(CHEMIN_CAPTURE_ECHEC_ATELIER_BROCHANT)) {
      return res.status(404).send("Aucune capture d'echec disponible pour le moment.");
    }
    res.sendFile(CHEMIN_CAPTURE_ECHEC_ATELIER_BROCHANT);
  });

  router.get("/synec/exploration-devis-capture", (_req, res) => {
    if (!existsSync(CHEMIN_CAPTURE_EXPLORATION_DEVIS)) {
      return res.status(404).send("Aucune capture d'exploration disponible pour le moment.");
    }
    res.sendFile(CHEMIN_CAPTURE_EXPLORATION_DEVIS);
  });

  router.get("/recapitulatifs-solde", async (_req, res) => {
    const recap = await prisma.recapitulatifSolde.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
    res.json(recap);
  });

  // take genereux (pas un vrai plafond fonctionnel) : avec plusieurs
  // releves mensuels deposes d'un coup, le nombre reel de mouvements depasse
  // vite les quelques centaines - un plafond trop bas masquait silencieusement
  // les mouvements les plus anciens (ex. janvier disparu de la vue des que
  // les mois suivants ont ete deposes, constate en production).
  router.get("/mouvements-bancaires", async (_req, res) => {
    const mouvements = await prisma.mouvementBancaire.findMany({ orderBy: { date: "desc" }, take: 5000 });
    res.json(mouvements);
  });

  // Detail d'un mouvement (facture(s) liee(s), origine, historique) -
  // alimente la ligne depliable de l'interface de rapprochement (restructuration
  // Comptabilite, voir le plan greedy-puzzling-quail).
  router.get("/mouvements-bancaires/:id/detail", async (req, res) => {
    try {
      res.json(await obtenirDetailMouvement(prisma, req.params.id));
    } catch (err) {
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Factures pas encore rapprochees, dans la fenetre de dates du mouvement -
  // alimente l'outil de rattachement manuel (hand-pick) sans dupliquer la
  // logique de fenetre cote client.
  router.get("/mouvements-bancaires/:id/candidats", async (req, res) => {
    try {
      res.json(await obtenirCandidatsMouvement(prisma, req.params.id));
    } catch (err) {
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Photos/PDF de remises de cheques archivees (voir
  // identifier_clients_remise_cheques, morgane.ts) - demande explicite de
  // l'utilisateur : les retrouver comme piece justificative pour le
  // comptable, meme avant que le releve bancaire ne soit importe (le
  // mouvementBancaireId peut donc etre absent).
  router.get("/remises-cheques", async (_req, res) => {
    res.json(await listerDocumentsRemiseCheques(prisma));
  });

  router.get("/remises-cheques/:id/document", async (req, res) => {
    const document = await prisma.remiseChequesDocument.findUnique({ where: { id: req.params.id } });
    if (!document) return res.status(404).json({ erreur: "Document introuvable." });
    try {
      const donnees = await fs.readFile(document.cheminFichier);
      res.setHeader("Content-Type", document.mimeType);
      res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fichierNom)}"`);
      res.send(donnees);
    } catch {
      res.status(404).json({ erreur: "Fichier introuvable sur le serveur." });
    }
  });

  // Validation manuelle (reglement partiel ou multi-factures) - corps
  // {"cibles": [{"type": "archive_comptable"|"document_fournisseur", "id": "...", "montantAffecte": 123.45}], "auteur"?: "..."}.
  router.post("/mouvements-bancaires/:id/valider", async (req, res) => {
    try {
      const cibles = Array.isArray(req.body?.cibles) ? req.body.cibles : [];
      const auteur = typeof req.body?.auteur === "string" ? req.body.auteur : undefined;
      res.json(await validerRapprochementManuel(prisma, req.params.id, cibles, auteur));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Annulation controlee d'un rapprochement (manuel ou automatique) - corps
  // optionnel {"auteur"?: "..."}.
  router.post("/mouvements-bancaires/:id/annuler", async (req, res) => {
    try {
      const auteur = typeof req.body?.auteur === "string" ? req.body.auteur : undefined;
      await annulerRapprochementManuel(prisma, req.params.id, auteur);
      res.status(204).end();
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Suivi mensuel du rapprochement bancaire (demande explicite de
  // l'utilisateur, voir suiviMensuel.ts) - une vue par mois, jamais validee
  // automatiquement.
  router.get("/suivi-mensuel", async (_req, res) => {
    res.json(await obtenirStatutMoisBancaire(prisma));
  });

  router.post("/suivi-mensuel/:periode/valider", async (req, res) => {
    try {
      const auteur = typeof req.body?.auteur === "string" ? req.body.auteur : undefined;
      res.json(await validerMoisComptable(prisma, req.params.periode, auteur));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.post("/suivi-mensuel/:periode/invalider", async (req, res) => {
    try {
      const motif = typeof req.body?.motif === "string" ? req.body.motif : undefined;
      res.json(await invaliderMoisComptable(prisma, req.params.periode, motif));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Depenses par fournisseur, par jour/mois/annee (demande explicite de
  // l'utilisateur) - voir obtenirDepensesFournisseurs.
  router.get("/depenses-fournisseurs", async (req, res) => {
    const granulariteBrute = typeof req.query.granularite === "string" ? req.query.granularite : "mois";
    if (!["jour", "mois", "annee"].includes(granulariteBrute)) {
      return res.status(400).json({ erreur: "Paramètre 'granularite' invalide, attendu : jour, mois ou annee." });
    }
    const debut = typeof req.query.debut === "string" ? new Date(req.query.debut) : undefined;
    const fin = typeof req.query.fin === "string" ? new Date(req.query.fin) : undefined;
    if ((debut && Number.isNaN(debut.getTime())) || (fin && Number.isNaN(fin.getTime()))) {
      return res.status(400).json({ erreur: "Paramètre 'debut' ou 'fin' invalide (date attendue)." });
    }
    res.json(await obtenirDepensesFournisseurs(prisma, { granularite: granulariteBrute as GranulariteDepense, debut, fin }));
  });

  router.get("/journal", async (_req, res) => {
    const journal = await prisma.journalEvenement.findMany({ orderBy: { horodatage: "desc" }, take: 200 });
    res.json(journal);
  });

  // Outil de diagnostic temporaire (bouton "signaler un affichage incorrect",
  // voir public/app.js:signalerAffichageIncorrect) - enregistre tel quel,
  // sans interpretation, ce que le navigateur de l'utilisateur voit
  // reellement a l'instant T (styles calcules, empilement des elements a
  // un point donne) : seule facon fiable de diagnostiquer un rendu qui ne
  // se reproduit ni localement ni en emulation mobile Playwright.
  router.post("/diagnostic-affichage", async (req, res) => {
    await logEvenement(prisma, {
      evenement: "diagnostic_affichage",
      action: `Signalement d'affichage incorrect depuis ${req.body?.url || "URL inconnue"}`,
      resultat: `${Array.isArray(req.body?.elementsSuspects) ? req.body.elementsSuspects.length : 0} element(s) suspect(s) detecte(s).`,
      details: req.body,
    });
    res.status(204).end();
  });

  router.get("/dashboard/summary", async (_req, res) => {
    res.json(await getDashboardSummary(prisma));
  });

  // Serie temporelle du CA pour le graphique du tableau de bord (demande
  // explicite : "pouvoir regarder mon chiffre d'affaires par jour ou par
  // mois ou par annee").
  const GRANULARITES_CA_VALIDES: GranulariteCa[] = ["jour", "mois", "annee"];
  router.get("/dashboard/ca-serie", async (req, res) => {
    const granularite = req.query.granularite;
    if (typeof granularite !== "string" || !GRANULARITES_CA_VALIDES.includes(granularite as GranulariteCa)) {
      return res.status(400).json({ erreur: `granularite invalide, attendu l'un de : ${GRANULARITES_CA_VALIDES.join(", ")}` });
    }
    res.json(await getCaSerieTemporelle(prisma, granularite as GranulariteCa));
  });

  // Serie temporelle des impayes pour le graphique de l'onglet Factures
  // (demande explicite de l'utilisateur, novembre 2026 : une courbe plutot
  // qu'un simple tableau brut).
  router.get("/dashboard/impayes-serie", async (_req, res) => {
    res.json(await getImpayesSerieTemporelle(prisma));
  });

  // --- Gmail -> Dext (section 7) ------------------------------------------

  // Verifie reellement la validite du jeton (pas seulement la presence
  // d'une ligne "active" en base) : sans cela, le statut affichait
  // "Connecté" indefiniment meme apres expiration du jeton Google (motif
  // reel d'une panne silencieuse constatee en production - voir le
  // commentaire de getGmailClient/buildOAuthClient et la section 3 de
  // docs/mise-en-service.md : tant que l'ecran de consentement OAuth reste
  // en statut "Testing" cote Google Cloud, le refresh_token expire au bout
  // de 7 jours quelle que soit l'activite, sans e-mail d'alerte de Google).
  // Un appel Gmail minimal (getProfile) suffit a distinguer un jeton mort
  // d'une vraie connexion active.
  router.get("/gmail/status", async (_req, res) => {
    const connexion = await prisma.gmailConnexion.findFirst({ where: { actif: true } });
    if (!connexion) return res.json({ connecte: false });

    // Cause reelle (trouvee en production, octobre 2026) d'un blocage de
    // quota Gmail qui a persiste plusieurs heures malgre tous les
    // planificateurs backend corriges pour respecter le "Retry after" de
    // Google : cette route fait un appel Gmail reel (getProfile) a CHAQUE
    // requete, et le tableau de bord l'interroge a chaque ouverture de
    // page ET toutes les 2 minutes tant qu'un onglet reste ouvert (voir
    // public/app.js) - chaque onglet ouvert suffisait a lui seul a
    // relancer l'interdiction, independamment de tout planificateur. Tant
    // qu'une pause partagee est active (voir gmailRateLimit.ts), on
    // repond depuis l'etat connu SANS appeler Gmail.
    const pause = gmailEnPause();
    if (pause) {
      return res.json({
        connecte: false,
        motif: `Google a temporairement limite ce compte ("User-rate limit exceeded"). Nouvelle tentative automatique apres ${pause.toISOString()}. Aucune action a faire - les planificateurs reprendront seuls.`,
      });
    }

    try {
      const client = await getGmailClient(prisma);
      await client!.gmail.users.getProfile({ userId: "me" });
      reinitialiserLimiteGmail();
      res.json({ connecte: true, compteEmail: connexion.compteEmail, derniereSynchro: connexion.derniereSynchro });
    } catch (err) {
      const messageErreur = (err as Error).message;
      if (/User-rate limit exceeded|Quota exceeded/i.test(messageErreur)) signalerLimiteGmail(messageErreur);
      res.json({
        connecte: false,
        motif:
          `Jeton Google invalide ou expire (${messageErreur}). Reconnexion necessaire via le bouton ci-dessous. ` +
          "Cause frequente : ecran de consentement OAuth encore en statut \"Testing\" cote Google Cloud (le refresh_token expire alors automatiquement au bout de 7 jours) - voir docs/mise-en-service.md section 3.",
      });
    }
  });

  // Synchronisation manuelle, en attendant la planification automatique
  // (cron) sur le serveur de production (section 16).
  // Corps optionnel {"depuis": "AAAA-MM-JJ"} : synchronisation historique
  // ponctuelle au-dela de la fenetre glissante habituelle de 14 jours (voir
  // synchroniserGmail) - demande explicite de l'utilisateur.
  router.post("/gmail/sync", async (req, res) => {
    // Meme pause partagee que les planificateurs (voir gmailRateLimit.ts) :
    // un declenchement manuel repete (bouton "Synchroniser") pendant une
    // interdiction Google en cours relancerait lui aussi le quota.
    const pause = gmailEnPause();
    if (pause) {
      return res.status(400).json({ erreur: `Google a temporairement limite ce compte. Nouvelle tentative possible apres ${pause.toISOString()}.` });
    }
    try {
      const brutDepuis = typeof req.body?.depuis === "string" ? req.body.depuis : "";
      const depuisDate = brutDepuis ? new Date(`${brutDepuis}T00:00:00`) : undefined;
      if (brutDepuis && (!depuisDate || Number.isNaN(depuisDate.getTime()))) {
        return res.status(400).json({ erreur: `Date "depuis" invalide : "${brutDepuis}".` });
      }
      const resultat = await synchroniserGmail(prisma, depuisDate);
      reinitialiserLimiteGmail();
      // resumeErreurs : version groupee/lisible de "erreurs" pour
      // l'affichage direct dans l'interface (une meme panne affectant de
      // nombreux messages a la fois, ex. quota Gmail depasse, produisait
      // sinon un mur de texte quasi identique repete ligne par ligne).
      res.json({ ...resultat, resumeErreurs: resumerErreurs(resultat.erreurs) });
    } catch (err) {
      const messageErreur = (err as Error).message;
      if (/User-rate limit exceeded|Quota exceeded/i.test(messageErreur)) signalerLimiteGmail(messageErreur);
      res.status(400).json({ erreur: messageErreur });
    }
  });

  // Re-extraction ponctuelle des montants HT/TTC des factures fournisseurs
  // deja en base, sans montant (voir backfillMontantsFacturesSansMontant) -
  // bouton manuel depuis "Dépenses par fournisseur" plutot qu'une tache
  // planifiee : utile surtout une fois (documents anterieurs a l'extraction
  // automatique), re-declenchable sans risque ensuite (ne retouche jamais
  // un document deja pourvu d'un montant).
  router.post("/depenses-fournisseurs/backfill-montants", async (req, res) => {
    const pause = gmailEnPause();
    if (pause) {
      return res.status(400).json({ erreur: `Google a temporairement limite ce compte. Nouvelle tentative possible apres ${pause.toISOString()}.` });
    }
    try {
      const resultat = await backfillMontantsFacturesSansMontant(prisma);
      reinitialiserLimiteGmail();
      // 202 (traitement lance en arriere-plan, voir backfillMontantsFacturesSansMontant)
      // quand il y avait reellement quelque chose a traiter - les comptes
      // definitifs (mise a jour/toujours sans montant/erreurs) n'arrivent
      // alors que plus tard, dans le Journal. 200 quand rien n'etait a faire.
      res.status(resultat.traitees > 0 ? 202 : 200).json(resultat);
    } catch (err) {
      const messageErreur = (err as Error).message;
      if (/User-rate limit exceeded|Quota exceeded/i.test(messageErreur)) signalerLimiteGmail(messageErreur);
      res.status(400).json({ erreur: messageErreur });
    }
  });

  // Resolution retroactive du fournisseur des factures/avoirs qui n'en ont
  // jamais eu (voir backfillFournisseurDocumentsSansFournisseur) - bouton
  // manuel depuis "Factures fournisseurs", re-declenchable sans risque
  // (ne retouche jamais un document deja rattache). Synchrone (aucun appel
  // Gmail necessaire), contrairement au backfill des montants ci-dessus.
  router.post("/documents-fournisseurs/backfill-fournisseur", async (req, res) => {
    try {
      const resultat = await backfillFournisseurDocumentsSansFournisseur(prisma);
      res.json(resultat);
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  /**
   * Dump complet de TOUTES les parts MIME portant un nom de fichier, filtrees
   * ou non par extrairePiecesJointes (diagnostic uniquement) : verifie que le
   * filtre "inline/Content-ID" (voir le commentaire d'extrairePiecesJointes
   * dans gmailSync.ts) n'ecarte pas a tort un vrai document.
   */
  function dumperToutesLesPartsDiag(payload: import("googleapis").gmail_v1.Schema$MessagePart | undefined): Array<Record<string, string | number | boolean>> {
    if (!payload) return [];
    const parts: Array<Record<string, string | number | boolean>> = [];
    function visiter(part: import("googleapis").gmail_v1.Schema$MessagePart) {
      if (part.filename) {
        parts.push({
          nomFichier: part.filename,
          mimeType: part.mimeType || "",
          aUnAttachmentId: Boolean(part.body?.attachmentId),
          tailleOctets: part.body?.size || 0,
          contentId: extraireEntete(part.headers, "Content-ID"),
          contentDisposition: extraireEntete(part.headers, "Content-Disposition"),
        });
      }
      (part.parts || []).forEach(visiter);
    }
    visiter(payload);
    return parts;
  }

  /** Concatene le corps HTML de toutes les parts MIME (usage diagnostic uniquement). */
  function extraireCorpsHtmlDiag(payload: import("googleapis").gmail_v1.Schema$MessagePart | undefined): string {
    if (!payload) return "";
    let html = "";
    function visiter(part: import("googleapis").gmail_v1.Schema$MessagePart) {
      if (part.mimeType === "text/html" && part.body?.data) {
        html += Buffer.from(part.body.data, "base64url").toString("utf-8");
      }
      (part.parts || []).forEach(visiter);
    }
    visiter(payload);
    return html;
  }

  // Diagnostic en lecture seule (aucun envoi, aucune ecriture) : interroge
  // directement Gmail pour un expediteur donne, sans passer par le filtre
  // "has:attachment" ni aucune classification - utile pour comprendre
  // pourquoi une facture precise n'a jamais ete vue par synchroniserGmail
  // (ex. recue sans piece jointe detectable, lien a cliquer, etc.), plutot
  // que de deviner depuis le Journal seul (demande explicite de
  // l'utilisateur, novembre 2026 : factures Leroy Merlin manquantes).
  router.get("/gmail/diagnostic-expediteur", async (req, res) => {
    const requete = typeof req.query.q === "string" ? req.query.q : "";
    // brut (optionnel) : requete Gmail complete, prioritaire sur 'q' - pour
    // chercher autre chose qu'un expediteur (ex. un accuse de non-livraison
    // "Mail Delivery Subsystem", ou une recherche "to:dext.cc").
    const brut = typeof req.query.brut === "string" ? req.query.brut : "";
    if (!requete && !brut) return res.status(400).json({ erreur: "Parametre 'q' ou 'brut' requis." });
    try {
      const connexionGmail = await getGmailClient(prisma);
      if (!connexionGmail) return res.status(400).json({ erreur: "Gmail non connecte." });
      const { gmail } = connexionGmail;

      const liste = await gmail.users.messages.list({
        userId: "me",
        q: brut || `from:${requete} newer_than:30d`,
        maxResults: 50,
      });

      const details = [];
      for (const ref of liste.data.messages || []) {
        if (!ref.id) continue;
        const msg = await gmail.users.messages.get({ userId: "me", id: ref.id, format: "full" });
        const headers = msg.data.payload?.headers;
        const sujet = extraireEntete(headers, "Subject");
        const expediteur = extraireEntete(headers, "From");
        const date = msg.data.internalDate ? new Date(Number(msg.data.internalDate)).toISOString() : null;
        const pieces = extrairePiecesJointes(msg.data.payload);
        const dejaTraite = await prisma.gmailMessageTraite.findUnique({ where: { gmailMessageId: ref.id } });
        const documents = await prisma.documentFournisseur.findMany({
          where: { gmailMessageId: ref.id },
          select: { type: true, statutDext: true, fichierNom: true },
        });
        // Extrait quelques liens http(s) du corps HTML (sans le corps entier,
        // trop volumineux et potentiellement sensible) : confirme ou infirme
        // l'hypothese d'un e-mail qui renvoie vers un lien de telechargement
        // plutot que de joindre le document directement.
        const corpsHtml = extraireCorpsHtmlDiag(msg.data.payload);
        const liens = [...corpsHtml.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1]).slice(0, 15);
        const toutesLesParts = dumperToutesLesPartsDiag(msg.data.payload);
        details.push({
          messageId: ref.id,
          date,
          sujet,
          expediteur,
          labels: msg.data.labelIds || [],
          snippet: msg.data.snippet || "",
          piecesJointesDetectees: pieces.map((p) => ({ nom: p.nomFichier, mimeType: p.mimeType })),
          piecesJointesBrutesAuTotal: pieces.length,
          toutesLesPartsAvecNomFichier: toutesLesParts,
          liensDansLeCorps: liens,
          marqueTraiteParLePipeline: Boolean(dejaTraite),
          documentsFournisseurAssocies: documents,
        });
      }

      res.json({ nombreMessages: details.length, messages: details });
    } catch (err) {
      res.status(502).json({ erreur: (err as Error).message });
    }
  });

  // Retire un message precis de GmailMessageTraite pour qu'il soit
  // retraite au prochain /gmail/sync (voir le garde-fou "idsTraites" dans
  // synchroniserGmail, qui ecarte sinon tout message deja marque "traite"
  // AVANT le moindre appel Gmail) - necessaire apres une correction du
  // filtre de pieces jointes (extrairePiecesJointes) pour qu'un message
  // deja vu, mais a tort ignore faute de piece jointe detectee a l'epoque,
  // soit reexamine avec la logique corrigee plutot que silencieusement
  // ecarte a jamais (cas reel : facture Trenois Decamps, novembre 2026).
  router.post("/gmail/retraiter", async (req, res) => {
    const messageId = typeof req.body?.messageId === "string" ? req.body.messageId : "";
    if (!messageId) return res.status(400).json({ erreur: "messageId requis." });
    const supprime = await prisma.gmailMessageTraite.deleteMany({ where: { gmailMessageId: messageId } });
    res.json({ messageId, retire: supprime.count > 0 });
  });

  // Apercu du contenu sans envoyer d'e-mail (verification manuelle).
  router.get("/recap/apercu", async (_req, res) => {
    const contenu = await construireRecapQuotidien(prisma);
    res.type("text/plain").send(contenu);
  });

  // Declenchement manuel de l'envoi (test, ou rattrapage si le serveur
  // etait indisponible a l'heure prevue) : en plus de l'envoi automatique
  // quotidien planifie (voir scheduler.ts).
  router.post("/recap/envoyer", async (_req, res) => {
    try {
      await envoyerRecapQuotidien(prisma);
      res.json({ envoye: true });
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Note de synthese sur l'etat general de l'activite (CA, tresorerie,
  // documents fournisseurs en attente, points de vigilance) — distincte du
  // recapitulatif quotidien ci-dessus qui ne couvre que les evenements du
  // jour meme.
  router.get("/bilan-sante/apercu", async (_req, res) => {
    const contenu = await construireBilanSante(prisma);
    res.type("text/plain").send(contenu);
  });

  router.post("/bilan-sante/envoyer", async (_req, res) => {
    try {
      await envoyerBilanSante(prisma);
      res.json({ envoye: true });
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Relances (section 4.3, Phase 5 "moteur de regles") -----------------
  // Le moteur determine QUI relancer et A QUEL PALIER ; l'envoi reste un
  // geste humain volontaire (voir src/services/relances.ts), jamais
  // declenche automatiquement par le planificateur.

  router.get("/relances", async (_req, res) => {
    res.json(await listerFacturesARelancer(prisma));
  });

  router.post("/relances/:factureId/envoyer", async (req, res) => {
    try {
      const envoyee = await envoyerRelance(prisma, req.params.factureId);
      res.json({ envoyee: true, ...envoyee });
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Fournisseurs (section 6, Phase 4) -----------------------------------
  // Aucun import dedie (contrairement aux clients) : les fiches sont
  // derivees automatiquement de l'expediteur des documents recus par Gmail
  // (voir src/services/fournisseurs.ts).

  router.get("/fournisseurs", async (_req, res) => {
    res.json(await listerFournisseurs(prisma));
  });

  // Enregistrement direct d'un fournisseur par son nom, sans document
  // associe - demande explicite de l'utilisateur (liste de fournisseurs vus
  // dans l'archive Comptabilite, a enregistrer meme sans facture Dext/e-mail
  // correspondante). Idempotent : un nom deja existant ne cree rien de plus.
  router.post("/fournisseurs", async (req, res) => {
    try {
      const nom = typeof req.body?.nom === "string" ? req.body.nom : "";
      const resultat = await enregistrerFournisseur(prisma, nom);
      res.status(resultat.cree ? 201 : 200).json(resultat);
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.get("/fournisseurs/:id", async (req, res) => {
    const fournisseur = await obtenirFournisseur(prisma, req.params.id);
    if (!fournisseur) return res.status(404).json({ erreur: "Fournisseur introuvable." });
    res.json(fournisseur);
  });

  // Nettoyage manuel des fiches creees a tort (expediteur qui n'est pas un
  // vrai fournisseur, ou backlog issu d'avant le correctif de classification
  // par contenu PDF) : jamais de suppression automatique, seulement a la
  // demande explicite de l'utilisateur depuis l'interface.
  router.delete("/fournisseurs/:id", async (req, res) => {
    try {
      await supprimerFournisseur(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      if (err instanceof FournisseurAvecFacturesError) {
        return res.status(409).json({ erreur: err.message });
      }
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Correction manuelle du nom d'une fiche (ex. le contact commercial
  // individuel affiche a la place de la raison sociale - voir
  // ressembleANomDePersonne dans fournisseurs.ts) : fusionne automatiquement
  // avec une fiche existante du meme nom plutot que d'echouer sur la
  // contrainte d'unicite.
  router.patch("/fournisseurs/:id", async (req, res) => {
    const { nom } = req.body || {};
    if (typeof nom !== "string" || !nom.trim()) {
      return res.status(400).json({ erreur: "'nom' requis." });
    }
    try {
      const resultat = await renommerFournisseur(prisma, req.params.id, nom);
      res.json(resultat);
    } catch (err) {
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Correction ponctuelle des fiches fournisseur au nom illisible (adresse
  // e-mail brute, en-tete mal forme...) creees avant les correctifs
  // successifs de extraireIdentiteExpediteur - voir
  // corrigerNomsFournisseursDepuisExpediteur. A usage manuel, sans risque a
  // rejouer (ne touche jamais une fiche sans consensus unanime).
  router.post("/fournisseurs/corriger-noms-depuis-expediteur", async (_req, res) => {
    const resultat = await corrigerNomsFournisseursDepuisExpediteur(prisma);
    res.json(resultat);
  });

  // Suppression manuelle d'un document rattache a tort (CV, photo, logo...)
  // ou d'une facture envoyee a Dext par erreur : jamais automatique. Ne
  // retire que le suivi local (voir supprimerDocumentFournisseur) - aucune
  // API Dext n'est connectee ici pour agir sur Dext lui-meme.
  router.delete("/documents-fournisseurs/:id", async (req, res) => {
    try {
      await supprimerDocumentFournisseur(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Saisie manuelle du montant (demande explicite de l'utilisateur : suivre
  // les depenses par fournisseur meme quand l'extraction automatique
  // n'a rien trouve - voir saisirMontantDocumentFournisseur).
  router.patch("/documents-fournisseurs/:id/montant", async (req, res) => {
    const montantHT = req.body?.montantHT != null ? Number(req.body.montantHT) : null;
    const montantTTC = req.body?.montantTTC != null ? Number(req.body.montantTTC) : null;
    try {
      await saisirMontantDocumentFournisseur(prisma, req.params.id, { montantHT, montantTTC });
      res.status(204).end();
    } catch (err) {
      if (err instanceof MontantDocumentFournisseurError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  // Correction manuelle du fournisseur (demande explicite de l'utilisateur :
  // un document reclasse manuellement en facture, ex. une photo envoyee a
  // soi-meme pour archivage, ne passe jamais par resoudreFournisseur et
  // reste sans fournisseur assigne - voir assignerFournisseurDocument).
  router.patch("/documents-fournisseurs/:id/fournisseur", async (req, res) => {
    const nom = typeof req.body?.nom === "string" ? req.body.nom : "";
    try {
      await assignerFournisseurDocument(prisma, req.params.id, nom);
      res.status(204).end();
    } catch (err) {
      if (err instanceof FournisseurDocumentError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: (err as Error).message });
    }
  });

  router.get("/documents-fournisseurs", async (req, res) => {
    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const statutDext = typeof req.query.statutDext === "string" ? req.query.statutDext : undefined;
    const documents = await prisma.documentFournisseur.findMany({
      where: { ...(type ? { type } : {}), ...(statutDext ? { statutDext } : {}) },
      include: { fournisseur: { select: { nom: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    res.json(documents);
  });

  // Ecran unifie "Factures fournisseurs" (V2) : fusionne DocumentFournisseur
  // (Gmail/Dext) et ArchiveComptable (hors Dext) en une seule liste - voir
  // facturesFournisseursUnifiees.ts pour le detail de la fusion et des
  // exclusions (jamais de doublon pour une facture deja envoyee a Dext).
  router.get("/factures-fournisseurs", async (req, res) => {
    const statutsValides: StatutFactureUnifiee[] = ["a_traiter", "validee", "a_corriger"];
    const statut = typeof req.query.statut === "string" && statutsValides.includes(req.query.statut as StatutFactureUnifiee)
      ? (req.query.statut as StatutFactureUnifiee)
      : undefined;
    const resultat = await listerFacturesFournisseursUnifiees(prisma, {
      recherche: typeof req.query.recherche === "string" ? req.query.recherche : undefined,
      fournisseurNom: typeof req.query.fournisseurNom === "string" ? req.query.fournisseurNom : undefined,
      fournisseurId: typeof req.query.fournisseurId === "string" ? req.query.fournisseurId : undefined,
      fournisseurNomExact: typeof req.query.fournisseurNomExact === "string" ? req.query.fournisseurNomExact : undefined,
      anneeMois: typeof req.query.anneeMois === "string" ? req.query.anneeMois : undefined,
      dateDebut: typeof req.query.dateDebut === "string" ? req.query.dateDebut : undefined,
      dateFin: typeof req.query.dateFin === "string" ? req.query.dateFin : undefined,
      statut,
      page: req.query.page ? Number(req.query.page) : undefined,
      parPage: req.query.parPage ? Number(req.query.parPage) : undefined,
    });
    res.json(resultat);
  });

  router.get("/factures-fournisseurs/:id/detail", async (req, res) => {
    try {
      const detail = await obtenirDetailFactureFournisseurUnifiee(prisma, req.params.id);
      res.json(detail);
    } catch (err) {
      if (err instanceof FactureFournisseurUnifieeError) {
        return res.status(404).json({ erreur: err.message });
      }
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Correction ponctuelle des doublons historiques (archives anterieures au
  // suivi "origine", affichees a tort en double avec le DocumentFournisseur
  // deja envoye a Dext correspondant) - voir reconcilierDoublonsHistoriquesDext.
  // A usage manuel, sans risque a rejouer (n'affecte jamais une archive deja
  // classee).
  router.post("/factures-fournisseurs/reconcilier-doublons-historiques", async (_req, res) => {
    const resultat = await reconcilierDoublonsHistoriquesDext(prisma);
    res.json(resultat);
  });

  // Previsualisation d'une facture fournisseur reconnue mais pas encore
  // envoyee a Dext (meme principe que /anomalies/:id/document : le fichier
  // n'est pas stocke en base, seulement sa reference Gmail).
  router.get("/documents-fournisseurs/:id/document", async (req, res) => {
    const document = await prisma.documentFournisseur.findUnique({ where: { id: req.params.id } });
    if (!document) return res.status(404).json({ erreur: "Document introuvable." });
    // Document papier numerise (cheminFichier, voir documentsScannes.ts) :
    // servi directement depuis le disque, pas de message Gmail a redemander.
    if (document.cheminFichier) {
      try {
        const donnees = await fs.readFile(document.cheminFichier);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fichierNom || "document")}"`);
        return res.send(donnees);
      } catch {
        return res.status(404).json({ erreur: "Fichier numerise introuvable sur le serveur." });
      }
    }
    if (!document.gmailMessageId || !document.gmailAttachmentId) {
      return res.status(404).json({ erreur: "Document non disponible (piece jointe plus ancienne, reference Gmail non enregistree)." });
    }
    try {
      const connexionGmail = await getGmailClient(prisma);
      if (!connexionGmail) return res.status(400).json({ erreur: "Gmail non connecte." });
      const { gmail } = connexionGmail;
      const attachment = await gmail.users.messages.attachments.get({
        userId: "me",
        messageId: document.gmailMessageId,
        id: document.gmailAttachmentId,
      });
      const donnees = Buffer.from(attachment.data.data || "", "base64url");
      res.setHeader("Content-Type", typeMimePourAffichage(document.fichierNom, document.mimeType));
      res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(document.fichierNom || "document")}"`);
      res.send(donnees);
    } catch (err) {
      res.status(502).json({ erreur: `Impossible de recuperer le document depuis Gmail : ${(err as Error).message}` });
    }
  });

  // Envoi manuel vers Dext d'une facture fournisseur en attente (transfert
  // automatique en pause, ou correction manuelle depuis les anomalies) :
  // toujours a la demande explicite de l'utilisateur (section 14).
  router.post("/documents-fournisseurs/:id/envoyer", async (req, res) => {
    try {
      await envoyerDocumentFournisseurVersDext(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      if (err instanceof DocumentFournisseurEnvoiError) {
        return res.status(409).json({ erreur: err.message });
      }
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Numerisation d'un document papier (facture, avoir, bon d'enlevement,
  // releve, devis) depuis l'appareil photo (demande explicite de
  // l'utilisateur : "je dois les scanner, mais ça sort mal"). L'image
  // envoyee est deja recadree/mise en contraste cote frontend (voir
  // app.js) ; cette route se contente de la mettre en PDF et de creer le
  // document comme s'il venait de Gmail (voir documentsScannes.ts).
  router.post("/documents-fournisseurs/scan", upload.single("image"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ erreur: "Aucune image recue (champ attendu : 'image')." });
    }
    try {
      const document = await enregistrerDocumentScanne(prisma, {
        image: req.file.buffer,
        mimeType: req.file.mimetype || "image/jpeg",
        type: typeof req.body?.type === "string" ? req.body.type : "",
        fournisseurNom: typeof req.body?.fournisseurNom === "string" ? req.body.fournisseurNom : "",
        numero: typeof req.body?.numero === "string" ? req.body.numero : null,
      });
      res.status(201).json({ id: document.id, type: document.type, statutDext: document.statutDext });
    } catch (err) {
      if (err instanceof DocumentScanneError) {
        return res.status(400).json({ erreur: err.message });
      }
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.get("/anomalies", async (req, res) => {
    const statut = typeof req.query.statut === "string" ? req.query.statut : undefined;
    const anomalies = await prisma.anomalie.findMany({
      where: statut ? { statut } : undefined,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(anomalies);
  });

  // Previsualisation rapide d'une piece jointe ambigue (bouton "Voir" du
  // centre de validation) : le fichier n'est pas stocke en base (seul son
  // empreinte l'est, pour la deduplication), il est redemande a Gmail a la
  // demande via les references conservees dans les preuves de l'anomalie.
  router.get("/anomalies/:id/document", async (req, res) => {
    const anomalie = await prisma.anomalie.findUnique({ where: { id: req.params.id } });
    if (!anomalie) return res.status(404).json({ erreur: "Anomalie introuvable." });

    let preuves: Record<string, string> = {};
    try {
      preuves = JSON.parse(anomalie.preuves || "{}");
    } catch {
      // preuves illisibles : traite comme absentes ci-dessous
    }
    if (!preuves.messageId || !preuves.attachmentId) {
      return res.status(404).json({ erreur: "Document non disponible pour cette anomalie (pieces jointes plus anciennes)." });
    }

    try {
      const connexionGmail = await getGmailClient(prisma);
      if (!connexionGmail) return res.status(400).json({ erreur: "Gmail non connecte." });
      const { gmail } = connexionGmail;
      const attachment = await gmail.users.messages.attachments.get({
        userId: "me",
        messageId: preuves.messageId,
        id: preuves.attachmentId,
      });
      const donnees = Buffer.from(attachment.data.data || "", "base64url");
      res.setHeader("Content-Type", typeMimePourAffichage(preuves.fichier, preuves.mimeType));
      res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(preuves.fichier || "document")}"`);
      res.send(donnees);
    } catch (err) {
      res.status(502).json({ erreur: `Impossible de recuperer le document depuis Gmail : ${(err as Error).message}` });
    }
  });

  const STATUTS_ANOMALIE_VALIDES = ["a_valider", "validee", "ignoree"];

  // Traitement manuel d'une anomalie (section 7.2 : le centre de validation
  // sert justement a decider a la main des cas non reconnus automatiquement).
  // Jamais de suppression : le statut "ignoree" garde une trace, contrairement
  // a une suppression silencieuse.
  router.patch("/anomalies/:id", async (req, res) => {
    const { statut } = req.body || {};
    if (typeof statut !== "string" || !STATUTS_ANOMALIE_VALIDES.includes(statut)) {
      return res.status(400).json({ erreur: `statut invalide, attendu l'un de : ${STATUTS_ANOMALIE_VALIDES.join(", ")}` });
    }
    try {
      const anomalie = await prisma.anomalie.update({ where: { id: req.params.id }, data: { statut } });
      res.json(anomalie);
    } catch (err) {
      res.status(404).json({ erreur: "Anomalie introuvable." });
    }
  });

  // Classification manuelle d'un document ambigu en facture fournisseur
  // (demande explicite de l'utilisateur : pouvoir faire apparaitre dans
  // l'onglet Factures un document que le pipeline automatique n'a pas su
  // reconnaitre). Rejoint ensuite "Factures fournisseurs reçues", au meme
  // titre qu'une facture reconnue automatiquement.
  router.post("/anomalies/:id/classer-facture", async (req, res) => {
    try {
      await classerAnomalieCommeFacture(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      if (err instanceof AnomalieClassificationError) {
        return res.status(409).json({ erreur: err.message });
      }
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // Traitement en masse : soit une selection precise (ids, ex. cases cochees
  // dans l'interface), soit un filtre par type (ex. nettoyer un lot genere
  // par un bug de classification desormais corrige). Ne touche que les
  // anomalies actuellement "a_valider".
  router.post("/anomalies/ignorer-en-masse", async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === "string") : undefined;
    const type = typeof req.body?.type === "string" ? req.body.type : undefined;
    if (!ids && !type) {
      return res.status(400).json({ erreur: "Fournir soit 'ids' (tableau), soit 'type'." });
    }
    const resultat = await prisma.anomalie.updateMany({
      where: { statut: "a_valider", ...(ids ? { id: { in: ids } } : {}), ...(type ? { type } : {}) },
      data: { statut: "ignoree" },
    });
    res.json({ nombreIgnore: resultat.count });
  });

  // --- Memoire a long terme (section 8, Phase 8) ---------------------------
  // Consultable directement (audit humain), en plus de l'usage par Morgane
  // (src/services/morgane.ts).

  router.get("/decisions", async (req, res) => {
    const activesSeulement = req.query.actives !== "false";
    res.json(await listerDecisions(prisma, { activesSeulement }));
  });

  // Revocation : fixe la fin de validite a maintenant plutot que de
  // supprimer, pour garder une trace (meme principe que "ignoree" sur une
  // anomalie).
  router.patch("/decisions/:id/terminer", async (req, res) => {
    try {
      res.json(await terminerDecision(prisma, req.params.id));
    } catch {
      res.status(404).json({ erreur: "Decision introuvable." });
    }
  });

  // --- Demandes d'intervention (saisie rapide apres un appel client) ------
  //
  // Demande utilisateur : remplace la prise de note papier puis la double
  // saisie dans Synec (qui n'a pas d'API) par une fiche structuree depuis
  // le telephone. File d'attente "a saisir" tant que Synec lui-meme n'est
  // pas automatise cote ecriture - voir docs/prospection.md pour le
  // parallele avec Synec cote lecture (export factures).

  router.post("/demandes-intervention", async (req, res) => {
    try {
      const demande = await creerDemandeIntervention(prisma, req.body || {});
      res.status(201).json(demande);
    } catch (err) {
      if (err instanceof DemandeInterventionValidationError) return res.status(400).json({ erreur: err.message });
      throw err;
    }
  });

  router.get("/demandes-intervention", async (req, res) => {
    const statut = typeof req.query.statut === "string" ? req.query.statut : "a_saisir";
    res.json(await listerDemandesIntervention(prisma, statut));
  });

  router.patch("/demandes-intervention/:id", async (req, res) => {
    try {
      res.json(await modifierDemandeIntervention(prisma, req.params.id, req.body || {}));
    } catch (err) {
      if (err instanceof DemandeInterventionValidationError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: "Demande introuvable." });
    }
  });

  router.patch("/demandes-intervention/:id/marquer-saisie", async (req, res) => {
    try {
      res.json(await marquerDemandeInterventionSaisie(prisma, req.params.id));
    } catch {
      res.status(404).json({ erreur: "Demande introuvable." });
    }
  });

  // Suppression definitive (demande explicite de l'utilisateur : aucun
  // moyen de retirer une fiche en double ou erronee avant envoi vers
  // Synec, voir supprimerDemandeIntervention).
  router.delete("/demandes-intervention/:id", async (req, res) => {
    try {
      await supprimerDemandeIntervention(prisma, req.params.id);
      res.status(204).end();
    } catch {
      res.status(404).json({ erreur: "Demande introuvable." });
    }
  });

  // Ecriture automatique dans Synec (client + planning), voir
  // src/services/synecEcriture.ts - declenchee uniquement par ce clic
  // explicite sur UNE demande precise, jamais automatique.
  router.post("/demandes-intervention/:id/envoyer-synec", async (req, res) => {
    try {
      res.json(await envoyerDemandeVersSynec(prisma, req.params.id));
    } catch (err) {
      if (err instanceof SynecEcritureError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // --- Google Ads : import manuel (palliatif en attendant l'acces API) ----
  //
  // Demande utilisateur : analyser les campagnes avec Morgane des
  // maintenant, sans attendre que Google valide l'acces API ("Acces
  // Explorer" en attente, voir src/services/googleAds.ts). Chaque depot
  // remplace la photographie precedente - voir src/services/googleAdsImport.ts.

  router.post("/google-ads/import", upload.single("fichier"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ erreur: "Aucun fichier recu (champ attendu : 'fichier')." });
    }
    try {
      const resultat = await importerCampagnesAds(prisma, req.file.originalname, req.file.buffer);
      res.status(200).json(resultat);
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.get("/google-ads/dernier-import", async (_req, res) => {
    const resultat = await dernieresCampagnesImportees(prisma);
    res.json(resultat);
  });

  // --- Google Ads : propositions d'action de Morgane (ecran de validation) -
  //
  // Demande explicite de l'utilisateur : Morgane ne modifie jamais une
  // campagne directement depuis la conversation - elle depose une
  // proposition (voir /morgane/message, outil proposer_action_ads), que
  // l'utilisateur accepte ou refuse ici, hors conversation. Voir
  // src/services/googleAdsActions.ts.

  // Liste en direct les campagnes Google Ads existantes (lecture seule) :
  // manquait jusqu'ici pour tout diagnostic/nettoyage manuel (ex. retrouver
  // l'identifiant d'une campagne pour la supprimer via une proposition),
  // le reste de l'application n'ayant jamais eu besoin que de la liste des
  // propositions elles-memes, pas des campagnes reelles.
  router.get("/google-ads/campagnes", async (req, res) => {
    try {
      const jours = req.query.jours ? Number(req.query.jours) : undefined;
      res.json(await listerCampagnesAds(prisma, jours));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // "Force de l'annonce" (ad strength) de chaque annonce d'une campagne -
  // demande explicite de l'utilisateur, voir obtenirForceAnnoncesCampagne.
  router.get("/google-ads/campagnes/:id/force-annonces", async (req, res) => {
    try {
      res.json(await obtenirForceAnnoncesCampagne(prisma, req.params.id));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Mots-cles reellement configures sur une campagne (lecture seule),
  // demande explicite de l'utilisateur pour s'appuyer sur de vrais
  // mots-cles cibles plutot que d'inventer un angle marketing.
  router.get("/google-ads/campagnes/:id/mots-cles", async (req, res) => {
    try {
      res.json(await listerMotsClesConfigures(prisma, req.params.id));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Controle de sante du compte Google Ads, independant de Morgane/Claude
  // (lecture seule, directement sur l'API Google Ads) - utile quand
  // Morgane elle-meme est indisponible (ex. plafond d'usage de l'API
  // Claude atteint) mais qu'un diagnostic est quand meme necessaire :
  // annonces/extensions refusees par une politique, actions de conversion
  // configurees, et etat des scopes/de la liaison du jeton.
  router.get("/google-ads/diagnostic", async (req, res) => {
    try {
      const campagneId = typeof req.query.campagneId === "string" ? req.query.campagneId : undefined;
      const [politiqueAnnonces, politiqueAssets, actionsConversion, objectifsConversionCampagne, scopesJeton, lienGestionnaire] = await Promise.all([
        verifierPolitiqueAnnonces(prisma, campagneId).catch((e) => ({ erreur: (e as Error).message })),
        verifierPolitiqueAssets(prisma).catch((e) => ({ erreur: (e as Error).message })),
        listerActionsConversion(prisma).catch((e) => ({ erreur: (e as Error).message })),
        listerObjectifsConversionCampagne(prisma, campagneId).catch((e) => ({ erreur: (e as Error).message })),
        diagnosticScopesJeton(prisma).catch((e) => (e as Error).message),
        diagnosticLienGestionnaire(prisma).catch((e) => (e as Error).message),
      ]);
      res.json({
        configuration: diagnosticConfigurationAds(),
        scopesJeton,
        lienGestionnaire,
        politiqueAnnonces,
        politiqueAssets,
        actionsConversion,
        objectifsConversionCampagne,
      });
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // Depot direct d'une proposition (hors conversation avec Morgane, qui
  // passe par l'outil proposer_action_ads de /morgane/message) : utile pour
  // une action ponctuelle demandee explicitement par l'utilisateur en
  // dehors du chat (ex. nettoyage de campagnes en double). Rejoint ensuite
  // le meme ecran de validation/refus que toute autre proposition - rien
  // n'est applique ici, uniquement deposee en attente.
  router.post("/google-ads/propositions", async (req, res) => {
    try {
      const proposition = await creerPropositionAds(prisma, req.body);
      res.status(201).json(proposition);
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.get("/google-ads/propositions", async (req, res) => {
    const statut = typeof req.query.statut === "string" ? req.query.statut : undefined;
    res.json(await listerPropositionsAds(prisma, statut));
  });

  router.post("/google-ads/propositions/:id/accepter", async (req, res) => {
    try {
      res.json(await accepterPropositionAds(prisma, req.params.id));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  router.post("/google-ads/propositions/:id/refuser", async (req, res) => {
    try {
      res.json(await refuserPropositionAds(prisma, req.params.id));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Google Business Profile ("page Google Maps", phase 1 lecture seule) -
  //
  // Demande explicite de l'utilisateur : avis, posts, infos de fiche,
  // statistiques - voir googleBusinessProfile.ts pour les deux conditions
  // (approbation Google de l'acces API + fiche rattachee au compte connecte)
  // qui doivent etre reunies avant que cet appel reussisse. Erreur
  // explicite sinon, jamais de connexion simulee.
  router.get("/google-business/connexion", async (_req, res) => {
    try {
      const comptes = await listerComptesBusinessProfile(prisma);
      res.json({ connecte: true, comptes });
    } catch (err) {
      if (err instanceof GoogleBusinessProfileError) {
        return res.json({ connecte: false, erreur: err.message });
      }
      res.status(500).json({ connecte: false, erreur: (err as Error).message });
    }
  });

  router.get("/google-business/fiches", async (req, res) => {
    const compte = typeof req.query.compte === "string" ? req.query.compte : undefined;
    if (!compte) return res.status(400).json({ erreur: "'compte' requis (ex. accounts/123456789)." });
    try {
      res.json(await listerFichesBusinessProfile(prisma, compte));
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Morgane, assistante IA (Phase 7 du cahier des charges) -------------

  // Telechargement d'un document PDF genere par Morgane a la demande
  // (outil generer_document_pdf/generer_dossier_comptable, voir
  // documentsGeneres.ts) - nom de fichier toujours genere cote serveur
  // (slug + uuid), jamais fourni par l'utilisateur : la validation du
  // format ci-dessous est une defense en profondeur, pas la seule barriere.
  router.get("/documents-generes/:fichier", async (req, res) => {
    const { fichier } = req.params;
    if (!nomFichierGenereValide(fichier)) {
      return res.status(400).json({ erreur: "Nom de fichier invalide." });
    }
    try {
      const chemin = cheminDocumentGenere(fichier);
      const contenu = await fs.readFile(chemin);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${fichier}"`);
      res.send(contenu);
    } catch {
      res.status(404).json({ erreur: "Document introuvable (peut-etre deja supprime)." });
    }
  });

  // Transcription d'un message vocal (devis dicte sur chantier, demande
  // explicite de l'utilisateur) en texte, avant envoi normal a Morgane
  // comme un message tape au clavier - voir transcriptionAudio.ts (aucun
  // bloc audio natif cote API Claude). 503 si OPENAI_API_KEY absente,
  // meme principe que les autres integrations optionnelles du depot.
  router.post("/morgane/transcrire-audio", upload.single("audio"), async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ erreur: "Aucun enregistrement recu (champ attendu : 'audio')." });
    }
    try {
      const texte = await transcrireAudio(req.file.buffer, req.file.mimetype, req.file.originalname || "message-vocal");
      res.json({ texte });
    } catch (err) {
      if (err instanceof TranscriptionAudioError) {
        return res.status(503).json({ erreur: err.message });
      }
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.post("/morgane/message", async (req, res) => {
    const historique = req.body?.historique;
    if (!Array.isArray(historique) || historique.length === 0) {
      return res.status(400).json({ erreur: "Fournir 'historique' (tableau de {role, content})." });
    }
    const valide = historique.every(
      (m: unknown): m is MessageMorgane =>
        !!m &&
        typeof m === "object" &&
        ((m as MessageMorgane).role === "user" || (m as MessageMorgane).role === "assistant") &&
        typeof (m as MessageMorgane).content === "string"
    );
    if (!valide) {
      return res.status(400).json({ erreur: "Chaque message doit avoir 'role' (user|assistant) et 'content' (texte)." });
    }

    // Piece jointe optionnelle (photo/fichier) pour CE tour uniquement -
    // jamais stockee dans l'historique renvoye par le client (section
    // "assistante administrative" : les octets ne doivent pas etre
    // re-envoyes a chaque message suivant, voir morgane.ts).
    let pieceJointe: PieceJointeMorgane | undefined;
    const brut = req.body?.pieceJointe;
    if (brut !== undefined && brut !== null) {
      if (
        !brut ||
        typeof brut !== "object" ||
        typeof brut.nomFichier !== "string" ||
        typeof brut.mimeType !== "string" ||
        typeof brut.donneesBase64 !== "string" ||
        !MIME_PIECES_JOINTES_AUTORISEES.includes(brut.mimeType)
      ) {
        return res
          .status(400)
          .json({ erreur: `Piece jointe invalide (type accepte : ${MIME_PIECES_JOINTES_AUTORISEES.join(", ")}).` });
      }
      pieceJointe = { nomFichier: brut.nomFichier, mimeType: brut.mimeType, donneesBase64: brut.donneesBase64 };
    }

    try {
      // pieceJointeTraitee : voir repondreMorgane (morgane.ts) - signale au
      // front si LE fichier joint a ce tour a ete reellement consomme, pour
      // decider de le garder affiche/renvoye au tour suivant ou non (demande
      // explicite de l'utilisateur : parler du meme fichier sans le
      // re-joindre a chaque message).
      const indicateurs = { pieceJointeTraitee: false };
      const reponse = await repondreMorgane(prisma, historique, pieceJointe, indicateurs);
      res.json({ reponse, pieceJointeTraitee: indicateurs.pieceJointeTraitee });
    } catch (err) {
      res.status(400).json({ erreur: (err as Error).message });
    }
  });

  // --- Module Visio (devis a distance) -------------------------------------
  // Demande explicite de l'utilisateur : voir le client sans etre vu,
  // capturer l'ecran et mesurer occasionnellement. Routes cote utilisateur
  // (protegees comme le reste du site) ; la partie publique (page que le
  // client ouvre) est servie par src/server.ts (/visio-client/:token).

  // Diagnostic (voir diagnostiquerLivekit) : verifie independamment que
  // LIVEKIT_API_KEY/LIVEKIT_API_SECRET tels que charges par ce processus
  // forment bien une paire valide pour LIVEKIT_URL, sans passer par une
  // connexion WebRTC/navigateur.
  router.get("/visio/diagnostic", async (req, res) => {
    try {
      const resultat = await diagnostiquerLivekit();
      res.json(resultat);
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ ok: false, message: err.message });
      res.status(500).json({ ok: false, message: (err as Error).message });
    }
  });

  router.post("/visio/sessions", async (req, res) => {
    const clientNom = typeof req.body?.clientNom === "string" ? req.body.clientNom : "";
    const clientTelephone = typeof req.body?.clientTelephone === "string" ? req.body.clientTelephone : undefined;
    try {
      const { session, lienClient, smsEnvoye } = await creerSessionVisio(prisma, { clientNom, clientTelephone });
      const { jeton, url } = await genererJetonUtilisateurVisio(session);
      res.status(201).json({ session, lienClient, smsEnvoye, jetonUtilisateur: jeton, livekitUrl: url });
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.get("/visio/sessions", async (req, res) => {
    const statutsValides = ["en_attente", "en_cours", "terminee"];
    const statut = typeof req.query.statut === "string" && statutsValides.includes(req.query.statut)
      ? (req.query.statut as "en_attente" | "en_cours" | "terminee")
      : undefined;
    const resultat = await listerSessionsVisio(prisma, {
      statut,
      recherche: typeof req.query.recherche === "string" ? req.query.recherche : undefined,
      dateDebut: typeof req.query.dateDebut === "string" ? req.query.dateDebut : undefined,
      dateFin: typeof req.query.dateFin === "string" ? req.query.dateFin : undefined,
      archive: req.query.archive === "1" || req.query.archive === "true",
      page: req.query.page ? Number(req.query.page) : undefined,
      parPage: req.query.parPage ? Number(req.query.parPage) : undefined,
    });
    res.json(resultat);
  });

  router.get("/visio/sessions/:id", async (req, res) => {
    const session = await obtenirSessionVisio(prisma, req.params.id);
    if (!session) return res.status(404).json({ erreur: "Session visio introuvable." });
    res.json(session);
  });

  // Rejoindre a nouveau une session deja creee (ex. apres un rechargement
  // de page) sans en recreer une nouvelle - redonne un jeton LiveKit frais.
  router.post("/visio/sessions/:id/jeton", async (req, res) => {
    const session = await obtenirSessionVisio(prisma, req.params.id);
    if (!session) return res.status(404).json({ erreur: "Session visio introuvable." });
    try {
      const { jeton, url } = await genererJetonUtilisateurVisio(session);
      res.json({ jetonUtilisateur: jeton, livekitUrl: url });
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.patch("/visio/sessions/:id", async (req, res) => {
    try {
      if (typeof req.body?.notes === "string") {
        const session = await mettreAJourNotesVisio(prisma, req.params.id, req.body.notes);
        return res.json(session);
      }
      const statut = typeof req.body?.statut === "string" ? req.body.statut : "";
      const session = await changerStatutSessionVisio(prisma, req.params.id, statut);
      res.json(session);
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: "Session visio introuvable." });
    }
  });

  router.post("/visio/sessions/:id/archiver", async (req, res) => {
    try {
      res.json(await archiverSessionVisio(prisma, req.params.id));
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: "Session visio introuvable." });
    }
  });

  router.post("/visio/sessions/:id/restaurer", async (req, res) => {
    try {
      res.json(await restaurerSessionVisio(prisma, req.params.id));
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(404).json({ erreur: "Session visio introuvable." });
    }
  });

  // Suppression definitive directe (tout statut sauf en_cours) - voir
  // supprimerSessionDefinitivement dans services/visio.ts pour le detail
  // des verifications de dependances.
  router.delete("/visio/sessions/:id", async (req, res) => {
    try {
      await supprimerSessionVisioDefinitivement(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      if (err instanceof VisioError) return res.status(409).json({ erreur: err.message });
      res.status(404).json({ erreur: "Session visio introuvable." });
    }
  });

  router.post("/visio/sessions/:id/captures", upload.single("image"), async (req, res) => {
    if (!req.file) return res.status(400).json({ erreur: "Aucune image recue (champ attendu : 'image')." });
    let mesures: MesuresCapture | undefined;
    if (typeof req.body?.mesures === "string" && req.body.mesures) {
      try {
        mesures = JSON.parse(req.body.mesures);
      } catch {
        return res.status(400).json({ erreur: "Champ 'mesures' invalide (JSON attendu)." });
      }
    }
    try {
      const capture = await enregistrerCaptureVisio(prisma, req.params.id, { image: req.file.buffer, mesures });
      res.status(201).json(capture);
    } catch (err) {
      if (err instanceof VisioError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.patch("/visio/captures/:captureId", async (req, res) => {
    const mesures = req.body?.mesures;
    if (!mesures || typeof mesures !== "object") {
      return res.status(400).json({ erreur: "Champ 'mesures' requis." });
    }
    try {
      const capture = await mettreAJourMesuresCapture(prisma, req.params.captureId, mesures as MesuresCapture);
      res.json(capture);
    } catch (err) {
      if (err instanceof VisioError) return res.status(404).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.get("/visio/captures/:captureId/image", async (req, res) => {
    const capture = await prisma.captureVisio.findUnique({ where: { id: req.params.captureId } });
    if (!capture) return res.status(404).json({ erreur: "Capture introuvable." });
    res.sendFile(cheminCaptureVisio(capture.fichierNom));
  });

  router.get("/visio/sessions/:id/pdf", async (req, res) => {
    try {
      const pdf = await genererPdfRecapitulatifVisio(prisma, req.params.id);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="visio-${req.params.id}.pdf"`);
      res.send(pdf);
    } catch (err) {
      if (err instanceof VisioError) return res.status(404).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  // --- Module natif devis/facture/planning : societes --------------------
  // Liste figee (2 lignes) pour peupler le selecteur de societe du
  // frontend - voir prisma/schema.prisma, modele Societe, et
  // scripts/seed-societes.ts pour leur creation initiale.
  router.get("/societes", async (_req, res) => {
    const societes = await prisma.societe.findMany({ where: { actif: true }, orderBy: { nom: "asc" } });
    res.json(societes);
  });

  router.patch("/societes/:id", async (req, res) => {
    const champsModifiables = ["siret", "tvaIntracom", "adresse", "codePostal", "ville", "email", "telephone", "mentionsLegalesPdf"] as const;
    const data: Record<string, string | null> = {};
    for (const champ of champsModifiables) {
      if (typeof req.body?.[champ] === "string" || req.body?.[champ] === null) data[champ] = req.body[champ];
    }
    try {
      const societe = await prisma.societe.update({ where: { id: req.params.id }, data });
      res.json(societe);
    } catch {
      res.status(404).json({ erreur: "Societe introuvable." });
    }
  });

  // --- Module natif devis/facture/planning : devis (Phase 1) -------------
  router.post("/devis", async (req, res) => {
    try {
      const devis = await creerDevis(prisma, req.body);
      res.status(201).json(devis);
    } catch (err) {
      if (err instanceof DevisValidationError) return res.status(400).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.get("/devis", async (req, res) => {
    const resultat = await listerDevis(prisma, {
      societeId: typeof req.query.societeId === "string" ? req.query.societeId : undefined,
      statut: typeof req.query.statut === "string" ? req.query.statut : undefined,
      recherche: typeof req.query.recherche === "string" ? req.query.recherche : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      parPage: req.query.parPage ? Number(req.query.parPage) : undefined,
    });
    res.json(resultat);
  });

  router.get("/devis/:id", async (req, res) => {
    const devis = await obtenirDevis(prisma, req.params.id);
    if (!devis) return res.status(404).json({ erreur: "Devis introuvable." });
    res.json(devis);
  });

  router.patch("/devis/:id", async (req, res) => {
    try {
      const devis = await modifierDevis(prisma, req.params.id, req.body);
      res.json(devis);
    } catch (err) {
      if (err instanceof DevisValidationError) return res.status(400).json({ erreur: err.message });
      if (err instanceof DevisTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(404).json({ erreur: "Devis introuvable." });
    }
  });

  router.post("/devis/:id/statut", async (req, res) => {
    const statut = typeof req.body?.statut === "string" ? req.body.statut : "";
    const motifRefus = typeof req.body?.motifRefus === "string" ? req.body.motifRefus : undefined;
    try {
      const devis = await changerStatutDevis(prisma, req.params.id, statut, motifRefus);
      res.json(devis);
    } catch (err) {
      if (err instanceof DevisValidationError) return res.status(404).json({ erreur: err.message });
      if (err instanceof DevisTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  router.delete("/devis/:id", async (req, res) => {
    try {
      await supprimerDevis(prisma, req.params.id);
      res.status(204).end();
    } catch (err) {
      if (err instanceof DevisTransitionError) return res.status(409).json({ erreur: err.message });
      res.status(404).json({ erreur: "Devis introuvable." });
    }
  });

  router.get("/devis/:id/pdf", async (req, res) => {
    try {
      const pdf = await genererPdfDevis(prisma, req.params.id);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="devis-${req.params.id}.pdf"`);
      res.send(pdf);
    } catch (err) {
      if (err instanceof DevisValidationError) return res.status(404).json({ erreur: err.message });
      res.status(500).json({ erreur: (err as Error).message });
    }
  });

  return router;
}
