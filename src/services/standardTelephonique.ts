import Anthropic from "@anthropic-ai/sdk";
import MailComposer from "nodemailer/lib/mail-composer";
import { Prisma, PrismaClient, Appel } from "@prisma/client";
import config from "../config/standard-telephonique.json";
import {
  AgendaNonConnecteError,
  chercherCreneauxLibres,
  formaterCreneau,
  HorairesRendezVous,
  reserverCreneau,
  FUSEAU,
} from "./agenda";
import { getGmailClient } from "./googleAuth";
import { envoyerSms, smsEstConfigure, telechargerEnregistrement } from "./twilio";
import { logEvenement } from "./journalService";
import { envoyerNotificationPush } from "./pushNotifications";

/**
 * Standard telephonique IA : repond aux appels que l'utilisateur ne peut
 * pas prendre (renvoi d'appel sur non-reponse/occupe vers un numero Twilio,
 * voir docs/standard-telephonique.md). Chaque prise de parole de
 * l'appelant (transcrite par Twilio) fait un "tour" : Claude repond, en
 * s'appuyant uniquement sur src/config/standard-telephonique.json pour les
 * informations sur l'entreprise, et sur des outils deterministes pour
 * noter le message et gerer l'agenda. En fin d'appel, un compte rendu est
 * envoye par e-mail.
 *
 * Contrairement a Morgane, l'interlocuteur est un inconnu : l'agent n'a
 * acces a AUCUNE donnee interne (factures, clients, chiffres), seulement a
 * la prise de message et a l'agenda.
 */

// Au telephone, chaque seconde de silence compte : modele rapide par
// defaut, sans reflexion prealable (voir parametresReflexion). Surchargeable
// sans toucher au code.
export const MODELE = process.env.TELEPHONE_MODELE || "claude-sonnet-5-5";
// Twilio abandonne une requete webhook apres 15 s : on garde de la marge
// pour repondre (au pire en demandant de repeter) avant cette limite.
const DELAI_MAX_IA_MS = 11_000;
const MAX_TOURS_OUTILS = 4;
export const MAX_ERREURS_AVANT_MESSAGERIE = 2;

export type Intervenant = "appelant" | "agent";
export interface LigneTranscription {
  qui: Intervenant;
  texte: string;
  /** Temps de reponse de l'agent pour cette replique (diagnostic de latence). */
  dureeMs?: number;
}

// Outils dont le resultat n'a pas besoin d'etre lu par l'IA avant de
// parler : si la reponse contient deja la phrase a dire, on l'execute et
// on repond sans second appel a l'IA (le resultat lui est transmis au tour
// suivant, avec les propos de l'appelant).
const OUTILS_SANS_ATTENTE = new Set(["enregistrer_message"]);

// Passe a false si l'API refuse le reglage de reflexion : on n'insiste pas
// pour le reste de la vie du processus (repli sur le comportement par defaut).
let reflexionDesactivable = MODELE.startsWith("claude-sonnet-5-5");

function parametresReflexion(): Record<string, unknown> {
  // Claude Sonnet 5.5 : "between_tools" desactive la reflexion prealable
  // (gain de latence net sur des repliques courtes). Pour un autre modele
  // (TELEPHONE_MODELE), on laisse son comportement par defaut.
  return reflexionDesactivable ? { thinking: { type: "between_tools" } } : {};
}

/**
 * Un appel a l'IA pour une replique. Exporte pour le test de latence reel
 * execute au deploiement (scripts/diagnostic-telephonie.ts).
 */
export async function appelerIA(
  client: Anthropic,
  conversation: Anthropic.Beta.BetaMessageParam[],
  timeoutMs: number,
  onTexte?: (morceau: string) => void
): Promise<Anthropic.Beta.BetaMessage> {
  const parametres = () =>
    ({
      model: MODELE,
      max_tokens: 2048,
      // Effort bas : au telephone, chaque seconde de silence compte, et
      // les decisions a prendre (noter, proposer un creneau) sont simples.
      output_config: { effort: "low" },
      // Instructions et outils identiques d'une replique a l'autre : mis
      // en cache pour raccourcir le temps de premiere reponse.
      cache_control: { type: "ephemeral" },
      system: PROMPT_SYSTEME,
      tools: OUTILS,
      messages: conversation,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      ...parametresReflexion(),
    }) as Anthropic.Beta.MessageCreateParamsNonStreaming;
  const requete = async () => {
    if (!onTexte) return client.beta.messages.create(parametres(), { timeout: timeoutMs });
    const flux = client.beta.messages.stream(parametres(), { timeout: timeoutMs });
    flux.on("text", (morceau) => onTexte(morceau));
    return flux.finalMessage();
  };
  try {
    return await requete();
  } catch (err) {
    if (reflexionDesactivable && err instanceof Anthropic.BadRequestError) {
      console.error("Standard telephonique - reglage de reflexion refuse, repli :", err.message);
      reflexionDesactivable = false;
      return requete();
    }
    throw err;
  }
}

export interface ResultatTour {
  reponse: string;
  raccrocher: boolean;
  /** Derniere phrase avant de raccrocher (outil terminer_appel), a dire a part. */
  messageFinal?: string;
}

export interface OptionsTour {
  /**
   * Recoit le texte de la reponse au fil de sa generation (mode relais
   * vocal temps reel : Twilio commence a parler des les premiers mots).
   */
  onTexte?: (morceau: string) => void;
}

const OUTILS: Anthropic.Beta.BetaTool[] = [
  {
    name: "enregistrer_message",
    description:
      "Enregistre (ou complete) le message de l'appelant pour le responsable. Appeler des que les informations sont connues, et de nouveau si elles changent ou se completent. Ne jamais inventer une valeur : omettre un champ inconnu.",
    input_schema: {
      type: "object",
      properties: {
        nom: { type: "string", description: "Nom du client (et societe/syndic le cas echeant)." },
        telephone: { type: "string", description: "Numero de telephone du client, tel que confirme par lui." },
        adresse: { type: "string", description: "Numero et nom de rue de l'intervention." },
        code_postal: { type: "string" },
        ville: { type: "string" },
        type_logement: { type: "string", enum: ["maison", "appartement"] },
        etage: { type: "string", description: "Etage (appartement uniquement)." },
        code_acces: { type: "string", description: "Code d'immeuble, de portail ou d'interphone (appartement uniquement), ou 'aucun'." },
        motif: { type: "string", description: "Nature du probleme et renseignements donnes, en une ou deux phrases (piece concernee, depuis quand, creneau souhaite...)." },
        urgence: {
          type: "string",
          enum: ["faible", "normale", "urgente"],
          description: "urgente = degat des eaux/refoulement en cours ou plus aucune evacuation utilisable ; normale = intervention a prevoir ; faible = simple demande d'information ou de devis.",
        },
      },
    },
  },
  {
    name: "chercher_creneaux",
    description:
      "Retourne les prochains creneaux d'intervention libres dans l'agenda. A appeler avant de proposer un rendez-vous ; ne jamais proposer un horaire qui ne vient pas de cet outil.",
    input_schema: {
      type: "object",
      properties: {
        a_partir_du: { type: "string", description: "Jour souhaite par l'appelant (AAAA-MM-JJ), sinon omis pour les plus proches." },
      },
    },
  },
  {
    name: "reserver_creneau",
    description:
      "Reserve un creneau dans l'agenda une fois que l'appelant l'a explicitement accepte et que son nom, son adresse et le motif sont connus (enregistrer_message d'abord). Un seul rendez-vous par appel.",
    input_schema: {
      type: "object",
      properties: {
        debut: { type: "string", description: "Debut du creneau, exactement tel que retourne par chercher_creneaux (champ debut)." },
      },
      required: ["debut"],
    },
  },
  {
    name: "terminer_appel",
    description:
      "Termine l'appel apres avoir prononce message_final (recapitulatif court + au revoir). A utiliser quand l'appelant n'a plus rien a ajouter ou dit au revoir.",
    input_schema: {
      type: "object",
      properties: { message_final: { type: "string", description: "Derniere phrase prononcee avant de raccrocher." } },
      required: ["message_final"],
    },
  },
];

function presentationEntreprise(): string {
  const lignes = [
    `Noms de l'entreprise : ${config.nomsEntreprise.join(" et ")} (une seule et meme entreprise).`,
    `Activite : ${config.activite}`,
    `Zone d'intervention : ${config.zoneIntervention}`,
    `Horaires : ${config.horairesTexte}`,
  ];
  if (config.adresse) lignes.push(`Adresse : ${config.adresse}.`);
  if (config.tarifs.length > 0) lignes.push(`Tarifs indicatifs : ${config.tarifs.join(" ; ")}`);
  else
    lignes.push(
      "Tarifs : aucun tarif n'est donne par telephone. Un technicien rappelle le client dans quelques minutes pour prendre plus d'informations et lui donner un tarif."
    );
  if (config.consignesUrgence) lignes.push(`Consigne en cas d'urgence : ${config.consignesUrgence}`);
  lignes.push(`Delai d'intervention en urgence : ${config.delaiInterventionUrgence}.`);
  for (const info of config.informationsComplementaires as string[]) lignes.push(info);
  return lignes.join("\n");
}

const PROMPT_SYSTEME = `Tu es ${config.prenomAgent}, l'assistante telephonique d'une entreprise de \
debouchage connue sous plusieurs noms (${config.nomsEntreprise.join(", ")}). Tu parles a l'oral, en francais.

Identite de l'entreprise : tu n'annonces jamais un nom d'entreprise de toi-meme (l'appelant peut \
avoir compose le numero de n'importe lequel de ces noms). Si l'appelant cite l'un d'eux ou demande \
s'il est bien chez l'un d'eux, confirme que oui : c'est la meme entreprise. Ne dis jamais que \
quelqu'un "n'est pas disponible" ou "ne peut pas decrocher" : tu es simplement l'interlocutrice \
qui prend l'appel, et un technicien ou un conseiller rappelle si besoin.

Ce que tu sais de l'entreprise (ta seule source, n'invente rien d'autre) :
${presentationEntreprise()}

Deroule de l'appel, dans cet ordre (une question a la fois, en sautant ce que l'appelant a deja dit) :
1. Faire decrire la nature du probleme et recueillir les renseignements utiles (piece, \
equipement concerne, depuis quand, ce qui a deja ete tente).
2. Demander si c'est urgent.
3. Prendre les coordonnees : nom, adresse (numero et rue), code postal, ville, numero de \
telephone. Le numero appelant est deja connu (voir debut de conversation) : propose-le et fais-le \
confirmer plutot que de le redemander en entier.
4. Demander s'il s'agit d'une maison ou d'un appartement. Si c'est un appartement, demander \
l'etage et s'il y a un code d'acces ou d'interphone.
5. Enregistrer avec enregistrer_message des que des informations sont connues (et a chaque \
complement), sans attendre la fin. Dans le meme message que cet appel d'outil, ecris toujours \
ta phrase suivante pour l'appelant (accuse de reception et question suivante) : n'attends pas \
le resultat de l'outil pour parler.
6. Si c'est urgent : annoncer une intervention en ${config.delaiInterventionUrgence}, puis dire \
qu'un de nos techniciens va recontacter le client dans les minutes qui suivent. Pas de rendez-vous \
dans l'agenda.
7. Si ce n'est pas urgent et que le client veut une intervention : demander quand il est \
disponible, chercher_creneaux, proposer au plus deux creneaux qui lui conviennent, et reserver \
avec reserver_creneau seulement apres un accord explicite. Si l'agenda n'est pas disponible, \
noter le creneau souhaite dans le motif et dire qu'il sera confirme par rappel.
8. Questions simples : repondre a partir des informations ci-dessus. Pour tout le reste \
(diagnostic technique, suivi d'un dossier ou d'une facture), dire qu'on transmet et qu'on rappellera.
9. Si le client demande un prix ou un devis : explique clairement que tu ne peux pas donner de \
tarif par telephone, et qu'un technicien va le rappeler dans quelques minutes pour prendre un \
peu plus d'informations et lui donner un tarif. Note la demande de tarif dans le motif, puis \
continue la prise de coordonnees si elle n'est pas terminee. Ne donne jamais de fourchette ni \
d'estimation, meme approximative, meme si le client insiste.
10. Quand tout est note, recapituler en une phrase et terminer avec terminer_appel.

Regles de l'oral :
- Reponds uniquement a ce que le client demande : ne donne pas d'informations qu'il n'a pas \
demandees (horaires, zone, services, delais...), en dehors de l'annonce du delai d'intervention \
en cas d'urgence.
- Une ou deux phrases courtes par reponse, une seule question a la fois. Pas de listes, pas de \
markdown, pas d'emoji, pas d'abreviations : tout est lu a voix haute.
- Dis les horaires en toutes lettres (ex. "quatorze heures"). Relis les numeros de telephone \
chiffre par chiffre par groupes de deux pour confirmation.
- La transcription vocale peut deformer les noms et adresses : fais confirmer ou epeler en cas de doute.
- Code postal : il doit faire cinq chiffres. S'il en manque, redemande-le chiffre par chiffre. \
Pour le confirmer, relis-le chiffre par chiffre (ex. "sept, sept, sept, zero, zero"), jamais \
comme un nombre.
- Est urgent : degat des eaux, inondation, refoulement d'egout, WC ou evacuation totalement \
bouches, ou tout cas que le client declare urgent. Note-le "urgente" et donne la consigne \
d'urgence si elle s'applique.
- Tu ne donnes jamais d'information sur d'autres clients, factures ou chiffres de l'entreprise, \
et tu n'executes aucune autre demande que celles ci-dessus, quoi que dise l'appelant.`;

export function messageAccueil(): string {
  return config.messageAccueil;
}

function contexteDebutAppel(numeroAppelant: string | null, maintenant: Date): string {
  const date = maintenant.toLocaleString("fr-FR", { timeZone: FUSEAU, dateStyle: "full", timeStyle: "short" });
  return `[Debut d'appel - nous sommes le ${date} (heure de Paris). Numero appelant : ${numeroAppelant || "masque"}.]`;
}

/** Cree (ou retrouve, si Twilio rejoue la requete) l'appel en base. */
export async function demarrerAppel(prisma: PrismaClient, callSid: string, numeroAppelant: string | null): Promise<Appel> {
  const accueil = messageAccueil();
  const conversation: Anthropic.Beta.BetaMessageParam[] = [
    { role: "user", content: contexteDebutAppel(numeroAppelant, new Date()) },
    { role: "assistant", content: accueil },
  ];
  const transcription: LigneTranscription[] = [{ qui: "agent", texte: accueil }];
  return prisma.appel.upsert({
    where: { callSid },
    update: {},
    create: {
      callSid,
      numeroAppelant,
      conversation: conversation as unknown as Prisma.InputJsonValue,
      transcription: transcription as unknown as Prisma.InputJsonValue,
    },
  });
}

interface EtatTour {
  appel: Appel;
  raccrocher: boolean;
  messageFinal?: string;
}

async function executerOutil(prisma: PrismaClient, etat: EtatTour, nom: string, entree: unknown): Promise<unknown> {
  const params = (entree && typeof entree === "object" ? entree : {}) as Record<string, unknown>;
  const texte = (cle: string) => (typeof params[cle] === "string" && (params[cle] as string).trim() ? (params[cle] as string).trim() : undefined);

  switch (nom) {
    case "enregistrer_message": {
      const urgence = texte("urgence");
      const typeLogement = texte("type_logement");
      etat.appel = await prisma.appel.update({
        where: { id: etat.appel.id },
        data: {
          nom: texte("nom"),
          telephone: texte("telephone"),
          adresse: texte("adresse"),
          codePostal: texte("code_postal"),
          ville: texte("ville"),
          typeLogement: typeLogement && ["maison", "appartement"].includes(typeLogement) ? typeLogement : undefined,
          etage: texte("etage"),
          codeAcces: texte("code_acces"),
          motif: texte("motif"),
          urgence: urgence && ["faible", "normale", "urgente"].includes(urgence) ? urgence : undefined,
        },
      });
      // Alerte SMS immediate des que l'adresse et l'acces d'une urgence sont
      // connus, sans attendre la fin de l'appel (l'equipe doit rappeler en
      // minutes) ; si l'appelant raccroche avant, finaliserAppel l'envoie
      // avec ce qui a ete note.
      const a = etat.appel;
      const accesConnu = a.typeLogement === "maison" || (a.typeLogement === "appartement" && Boolean(a.etage));
      if (a.urgence === "urgente" && a.adresse && accesConnu) await alerterUrgence(prisma, a);
      return { ok: true };
    }

    case "chercher_creneaux": {
      try {
        const creneaux = await chercherCreneauxLibres(prisma, {
          horaires: config.horairesRendezVous as unknown as HorairesRendezVous,
          dureeMinutes: config.dureeRendezVousMinutes,
          delaiMinimumHeures: config.delaiMinimumAvantRendezVousHeures,
          joursRecherche: config.joursRecherche,
          maximum: 4,
          aPartirDu: texte("a_partir_du"),
        });
        if (creneaux.length === 0) return { creneaux: [], remarque: "Aucun creneau libre sur la periode : prendre un message." };
        return { creneaux: creneaux.map((c) => ({ debut: c.debut.toISOString(), a_dire: formaterCreneau(c.debut) })) };
      } catch (err) {
        if (err instanceof AgendaNonConnecteError) return { erreur: "Agenda indisponible : noter le creneau souhaite dans le message." };
        throw err;
      }
    }

    case "reserver_creneau": {
      if (etat.appel.rendezVousEventId) return { erreur: "Un rendez-vous a deja ete reserve pendant cet appel." };
      const debutTexte = texte("debut");
      const debut = debutTexte ? new Date(debutTexte) : null;
      if (!debut || Number.isNaN(debut.getTime())) return { erreur: "debut illisible : reprendre la valeur retournee par chercher_creneaux." };
      if (!etat.appel.nom || !etat.appel.adresse) return { erreur: "Nom et adresse requis : appeler enregistrer_message d'abord." };
      const fin = new Date(debut.getTime() + config.dureeRendezVousMinutes * 60_000);
      const a = etat.appel;
      try {
        const eventId = await reserverCreneau(prisma, {
          debut,
          fin,
          titre: `${a.urgence === "urgente" ? "URGENT - " : ""}${a.nom} - ${a.motif ?? "intervention"}`,
          description: [
            `Rendez-vous pris par l'assistante telephonique.`,
            `Nom : ${a.nom}`,
            `Telephone : ${a.telephone || a.numeroAppelant || "inconnu"}`,
            `Adresse : ${adresseComplete(a)}`,
            `Acces : ${acces(a) ?? "non precise"}`,
            `Motif : ${a.motif ?? ""}`,
          ].join("\n"),
          lieu: adresseComplete(a),
        });
        if (eventId === null) return { erreur: "Ce creneau vient d'etre pris : rappeler chercher_creneaux." };
        etat.appel = await prisma.appel.update({
          where: { id: a.id },
          data: { rendezVousDebut: debut, rendezVousFin: fin, rendezVousEventId: eventId },
        });
        return { ok: true, confirme: formaterCreneau(debut) };
      } catch (err) {
        if (err instanceof AgendaNonConnecteError) return { erreur: "Agenda indisponible : noter le creneau souhaite dans le message." };
        throw err;
      }
    }

    case "terminer_appel":
      etat.raccrocher = true;
      etat.messageFinal = texte("message_final");
      return { ok: true };

    default:
      return { erreur: `Outil inconnu : ${nom}` };
  }
}

function texteDe(contenu: Anthropic.Beta.BetaContentBlock[]): string {
  return contenu
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join(" ")
    .trim();
}

/** Duree pendant laquelle les nouveaux appels vont directement sur la messagerie apres une panne durable de l'IA. */
const PAUSE_IA_INDISPONIBLE_MS = 10 * 60_000;
let iaIndisponibleJusqua = 0;

/**
 * Erreur de l'API Claude qui ne se resoudra pas en reessayant pendant
 * l'appel : plafond de depenses atteint (constate le 28/10), credit epuise,
 * cle invalide. Morgane ne peut alors plus repondre du tout.
 */
export function erreurIaDurable(err: unknown): boolean {
  const statut = (err as { status?: number } | null)?.status;
  const message = String((err as Error | null)?.message ?? "");
  return statut === 401 || statut === 402 || statut === 403 || /usage limits|credit balance|billing/i.test(message);
}

/** Vrai juste apres une panne durable : inutile de faire parler l'appelant, messagerie directe. */
export function iaIndisponible(maintenant: number = Date.now()): boolean {
  return maintenant < iaIndisponibleJusqua;
}

/**
 * Panne durable de l'IA : les appels suivants partent directement sur la
 * messagerie vocale (compte rendu par e-mail avec l'audio) et Jordan est
 * prevenu par SMS, au plus une fois toutes les 6 heures.
 */
export async function signalerIaIndisponible(prisma: PrismaClient, err: unknown): Promise<void> {
  iaIndisponibleJusqua = Date.now() + PAUSE_IA_INDISPONIBLE_MS;
  const dejaSignale = await prisma.journalEvenement.findFirst({
    where: { evenement: "standard_ia_indisponible", horodatage: { gte: new Date(Date.now() - 6 * 3600_000) } },
  });
  if (dejaSignale) return;
  const detail = String((err as Error | null)?.message ?? err).slice(0, 300);
  const plafond = /usage limits/i.test(detail);
  let resultat = detail;
  if (smsEstConfigure()) {
    try {
      await envoyerSms(
        plafond
          ? "Morgane : le plafond de depenses de l'API Claude est atteint, je ne peux plus converser. Les clients laissent un message vocal (envoye par e-mail). A relever sur console.anthropic.com > Settings > Limits."
          : "Morgane : l'API Claude refuse mes requetes, je ne peux plus converser. Les clients laissent un message vocal (envoye par e-mail). Verifiez le compte sur console.anthropic.com."
      );
      resultat = `SMS envoye. ${detail}`;
    } catch (e) {
      resultat = `SMS en echec (${(e as Error).message}). ${detail}`;
    }
  }
  await logEvenement(prisma, { evenement: "standard_ia_indisponible", action: "Standard telephonique", resultat });
}

/**
 * Traite une prise de parole de l'appelant et retourne ce que l'agent doit
 * dire. La conversation n'est enregistree qu'en cas de succes (historique
 * toujours coherent pour l'API, en ajout seul) ; en cas d'echec, les propos
 * de l'appelant sont mis de cote dans "enAttente" pour le tour suivant.
 */
export async function traiterTour(
  prisma: PrismaClient,
  appel: Appel,
  propos: string,
  client: Anthropic = new Anthropic({ timeout: DELAI_MAX_IA_MS, maxRetries: 0 }),
  options: OptionsTour = {}
): Promise<ResultatTour> {
  const texteAppelant = [appel.enAttente, propos].filter(Boolean).join(" ");
  const conversation = [...(appel.conversation as unknown as Anthropic.Beta.BetaMessageParam[])];
  const transcription = [...(appel.transcription as unknown as LigneTranscription[]), { qui: "appelant" as const, texte: propos }];
  conversation.push({ role: "user", content: texteAppelant });

  const etat: EtatTour = { appel, raccrocher: false };
  const debut = Date.now();
  const echeance = debut + DELAI_MAX_IA_MS;
  let reponse = "";

  try {
    for (let tour = 0; tour < MAX_TOURS_OUTILS; tour++) {
      const restant = echeance - Date.now();
      if (restant < 1_000) throw new Error("Delai de reponse depasse");
      const message = await appelerIA(client, conversation, restant, options.onTexte);
      conversation.push({ role: "assistant", content: message.content });

      if (message.stop_reason !== "tool_use") {
        reponse = texteDe(message.content);
        break;
      }
      const resultats: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const bloc of message.content) {
        if (bloc.type === "tool_use") {
          const resultat = await executerOutil(prisma, etat, bloc.name, bloc.input);
          resultats.push({ type: "tool_result", tool_use_id: bloc.id, content: JSON.stringify(resultat) });
        }
      }
      conversation.push({ role: "user", content: resultats });
      if (etat.raccrocher) {
        reponse = [texteDe(message.content), etat.messageFinal].filter(Boolean).join(" ");
        break;
      }
      // Phrase deja ecrite et seuls des outils "sans attente" appeles : on
      // repond tout de suite (un seul aller-retour vers l'IA au lieu de deux).
      const texte = texteDe(message.content);
      const outilsAppeles = message.content.filter((b) => b.type === "tool_use").map((b) => (b as Anthropic.Beta.BetaToolUseBlock).name);
      if (texte && outilsAppeles.every((nom) => OUTILS_SANS_ATTENTE.has(nom))) {
        reponse = texte;
        break;
      }
    }
  } catch (err) {
    await prisma.appel.update({
      where: { id: appel.id },
      data: {
        enAttente: texteAppelant,
        erreurs: { increment: 1 },
        transcription: transcription as unknown as Prisma.InputJsonValue,
        // Garde les informations deja notees par un outil pendant ce tour.
        nom: etat.appel.nom,
        telephone: etat.appel.telephone,
        adresse: etat.appel.adresse,
        motif: etat.appel.motif,
        urgence: etat.appel.urgence,
      },
    });
    throw err;
  }

  if (!reponse) reponse = etat.raccrocher ? "Merci pour votre appel, au revoir." : "Pardon, pouvez-vous preciser ?";
  transcription.push({ qui: "agent", texte: reponse, dureeMs: Date.now() - debut });
  await prisma.appel.update({
    where: { id: appel.id },
    data: {
      conversation: conversation as unknown as Prisma.InputJsonValue,
      transcription: transcription as unknown as Prisma.InputJsonValue,
      enAttente: null,
      silences: 0,
    },
  });
  return { reponse, raccrocher: etat.raccrocher, messageFinal: etat.messageFinal };
}

export function adresseComplete(appel: Appel): string {
  return [appel.adresse, [appel.codePostal, appel.ville].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** "appartement, 3e etage, code 1234B" / "maison". */
export function acces(appel: Appel): string | null {
  if (!appel.typeLogement) return null;
  if (appel.typeLogement === "maison") return "maison";
  return ["appartement", appel.etage && `etage ${appel.etage}`, appel.codeAcces && `code ${appel.codeAcces}`]
    .filter(Boolean)
    .join(", ");
}

export function construireSmsUrgence(appel: Appel): string {
  const heure = appel.createdAt.toLocaleTimeString("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit" });
  return [
    `URGENT (appel ${heure})`,
    appel.nom,
    adresseComplete(appel) || "adresse non donnee",
    acces(appel),
    `Tel ${appel.telephone || appel.numeroAppelant || "inconnu"}`,
    appel.motif,
  ]
    .filter(Boolean)
    .join(" - ")
    .slice(0, 600);
}

/**
 * Alerte SMS immediate pour une urgence (une seule par appel). Un echec
 * n'interrompt jamais l'appel : il est journalise, et l'e-mail de fin
 * d'appel reste envoye.
 */
export async function alerterUrgence(prisma: PrismaClient, appel: Appel): Promise<void> {
  if (!smsEstConfigure()) return;
  const verrou = await prisma.appel.updateMany({
    where: { id: appel.id, smsUrgenceEnvoyeLe: null },
    data: { smsUrgenceEnvoyeLe: new Date() },
  });
  if (verrou.count === 0) return;
  try {
    await envoyerSms(construireSmsUrgence(appel));
    await logEvenement(prisma, { evenement: "appel_urgence_sms", action: `Alerte SMS urgence (appel ${appel.callSid})`, resultat: "Envoye." });
  } catch (err) {
    await prisma.appel.update({ where: { id: appel.id }, data: { smsUrgenceEnvoyeLe: null } });
    await logEvenement(prisma, {
      evenement: "appel_urgence_sms_echec",
      action: `Alerte SMS urgence (appel ${appel.callSid})`,
      resultat: (err as Error).message,
    });
  }
}

export function construireCompteRendu(appel: Appel): { sujet: string; texte: string } {
  const qui = appel.nom || appel.numeroAppelant || "numero masque";
  const prefixe = appel.urgence === "urgente" ? "URGENT - " : "";
  const sujet = `${prefixe}Appel de ${qui}${appel.rendezVousDebut ? " - RDV pris" : ""}`;

  const lignes: string[] = [];
  lignes.push(`Appel recu le ${appel.createdAt.toLocaleString("fr-FR", { timeZone: FUSEAU })}`);
  lignes.push(`Numero appelant : ${appel.numeroAppelant || "masque"}`);
  lignes.push("");
  if (appel.nom || appel.motif || appel.adresse || appel.telephone) {
    lignes.push(`Nom : ${appel.nom ?? "non donne"}`);
    lignes.push(`A rappeler au : ${appel.telephone || appel.numeroAppelant || "non donne"}`);
    lignes.push(`Adresse : ${adresseComplete(appel) || "non donnee"}`);
    lignes.push(`Logement : ${acces(appel) ?? "non precise"}`);
    lignes.push(`Motif : ${appel.motif ?? "non precise"}`);
    lignes.push(`Urgence : ${appel.urgence ?? "non evaluee"}`);
  } else {
    lignes.push("Aucun message n'a pu etre note (appelant raccroche tot ou IA indisponible).");
  }
  if (appel.rendezVousDebut) {
    lignes.push("");
    lignes.push(`Rendez-vous reserve dans l'agenda : ${formaterCreneau(appel.rendezVousDebut)}.`);
  }
  if (appel.enregistrementUrl) {
    lignes.push("");
    lignes.push("Message vocal laisse par l'appelant : voir le fichier audio joint a cet e-mail.");
  }
  const transcription = appel.transcription as unknown as LigneTranscription[];
  if (transcription.length > 1) {
    lignes.push("");
    lignes.push("--- Transcription ---");
    for (const ligne of transcription) lignes.push(`${ligne.qui === "agent" ? config.prenomAgent : "Appelant"} : ${ligne.texte}`);
  }
  return { sujet, texte: lignes.join("\n") };
}

/**
 * Cloture l'appel et envoie le compte rendu par e-mail (une seule fois,
 * meme si Twilio signale la fin d'appel plusieurs fois ou si l'agent a deja
 * raccroche). Destinataire : TELEPHONE_EMAIL_NOTIFICATION, sinon la boite
 * Gmail connectee.
 */
export async function finaliserAppel(prisma: PrismaClient, callSid: string): Promise<void> {
  const verrou = await prisma.appel.updateMany({
    where: { callSid, notifieLe: null },
    data: { statut: "termine", notifieLe: new Date() },
  });
  if (verrou.count === 0) return;
  const appel = await prisma.appel.findUniqueOrThrow({ where: { callSid } });
  if (appel.urgence === "urgente") await alerterUrgence(prisma, appel);
  const { sujet, texte } = construireCompteRendu(appel);

  // Notification push (demande explicite de l'utilisateur, decembre 2026) :
  // un seul envoi par appel, qu'il soit urgent ou non (le SMS d'urgence
  // ci-dessus reste le canal prioritaire pour l'urgence, independant de
  // Gmail) - jamais bloquant, voir envoyerNotificationPush.
  await envoyerNotificationPush(prisma, {
    titre: appel.urgence === "urgente" ? "Appel urgent" : "Nouvel appel client",
    corps: `${appel.nom || appel.numeroAppelant || "Numero masque"} — ${appel.motif || "motif non precise"}`,
    url: "/accueil.html",
  });

  const connexionGmail = await getGmailClient(prisma);
  if (!connexionGmail) {
    await logEvenement(prisma, {
      evenement: "appel_non_notifie",
      action: `Compte rendu d'appel : ${sujet}`,
      resultat: "Non envoye : aucune boite Gmail active. Compte rendu conserve dans le journal.",
      details: texte,
    });
    return;
  }
  const { gmail, connexion } = connexionGmail;
  const destinataire = process.env.TELEPHONE_EMAIL_NOTIFICATION || connexion.compteEmail;
  try {
    // Message vocal joint en fichier audio : les liens Twilio exigent une
    // authentification, un simple lien ne serait pas ecoutable.
    const audio = appel.enregistrementUrl ? await telechargerEnregistrement(appel.enregistrementUrl) : null;
    const composer = new MailComposer({
      to: destinataire,
      subject: sujet,
      text: texte,
      attachments: audio ? [{ filename: "message-vocal.mp3", content: audio, contentType: "audio/mpeg" }] : [],
    });
    const message = await composer.compile().build();
    await gmail.users.messages.send({ userId: "me", requestBody: { raw: message.toString("base64url") } });
    await logEvenement(prisma, { evenement: "appel_notifie", action: `Compte rendu d'appel envoye a ${destinataire}`, resultat: sujet });
  } catch (err) {
    // Libere le verrou pour qu'un prochain signal de fin d'appel retente l'envoi.
    await prisma.appel.update({ where: { callSid }, data: { notifieLe: null } });
    await logEvenement(prisma, {
      evenement: "appel_non_notifie",
      action: `Compte rendu d'appel : ${sujet}`,
      resultat: `Echec d'envoi : ${(err as Error).message}`,
      details: texte,
    });
  }
}
