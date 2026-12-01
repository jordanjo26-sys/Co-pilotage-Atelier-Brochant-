import PDFDocument from "pdfkit";
import { fmtDatePdf, fmtMontantPdf } from "./pdfTableau";

/**
 * Generateur de document metier complet (devis/facture natifs) : en-tete
 * societe (SIRET/adresse), bloc client, tableau de lignes, totaux
 * HT/TVA/TTC, mentions legales. Aucun layout de ce type n'existait avant
 * ce module (genererPdfTableau de pdfTableau.ts ne fait qu'un tableau nu) -
 * meme palette de couleurs que l'existant (#16213E/#78829C) pour rester
 * coherent visuellement avec le reste de l'app, mais document autonome
 * (pas un appel a genererPdfTableau, qui cree et termine son propre
 * PDFDocument).
 */

export interface LigneDocumentPdf {
  nom: string;
  description?: string | null;
  quantite: number;
  prixUnitaireHT: number;
  tva: string;
  totalHT: number;
}

export interface SocietePdf {
  nom: string;
  siret?: string | null;
  tvaIntracom?: string | null;
  adresse?: string | null;
  codePostal?: string | null;
  ville?: string | null;
  email?: string | null;
  telephone?: string | null;
  mentionsLegalesPdf?: string | null;
}

export interface ClientPdf {
  nom: string;
  adresse?: string | null;
  codePostal?: string | null;
  ville?: string | null;
}

export interface DocumentPdfOptions {
  typeDocument: "Devis" | "Facture";
  numero: string;
  dateEmission: Date;
  // Ligne "Echeance le ..." (facture) ou "Valide jusqu'au ..." (devis).
  dateSecondaire?: { label: string; date: Date } | null;
  societe: SocietePdf;
  client: ClientPdf;
  lignes: LigneDocumentPdf[];
  montantHT: number;
  montantTVA: number;
  montantTTC: number;
  // Lignes d'information complementaires affichees sous le bloc totaux
  // (ex. "Acompte demande : 300,00 €" pour un devis).
  informationsComplementaires?: string[];
}

const COULEUR_TITRE = "#16213E";
const COULEUR_SOUS_TITRE = "#78829C";
const COULEUR_TRAIT = "#E2E7F1";

function libelleTva(tva: string): string {
  if (tva === "non_applicable") return "N/A";
  if (tva === "non_defini") return "—";
  return `${tva}%`;
}

export async function genererDocumentPdf(options: DocumentPdfOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const morceaux: Buffer[] = [];
    doc.on("data", (m) => morceaux.push(m));
    doc.on("end", () => resolve(Buffer.concat(morceaux)));
    doc.on("error", reject);

    const margeGauche = doc.page.margins.left;
    const margeDroite = doc.page.width - doc.page.margins.right;
    const largeurTotale = margeDroite - margeGauche;
    const limiteBas = doc.page.height - doc.page.margins.bottom;

    // --- En-tete societe + numero/dates --------------------------------
    doc.fontSize(16).fillColor(COULEUR_TITRE).text(options.societe.nom, margeGauche, doc.y, { width: largeurTotale / 2 });
    const yApresNom = doc.y;
    doc.fontSize(9).fillColor(COULEUR_SOUS_TITRE);
    if (options.societe.adresse) doc.text(options.societe.adresse, margeGauche, doc.y, { width: largeurTotale / 2 });
    if (options.societe.codePostal || options.societe.ville) doc.text(`${options.societe.codePostal ?? ""} ${options.societe.ville ?? ""}`.trim());
    if (options.societe.siret) doc.text(`SIRET : ${options.societe.siret}`);
    if (options.societe.tvaIntracom) doc.text(`TVA intracom. : ${options.societe.tvaIntracom}`);
    if (options.societe.telephone) doc.text(`Tel : ${options.societe.telephone}`);
    if (options.societe.email) doc.text(`${options.societe.email}`);

    doc.fontSize(18).fillColor(COULEUR_TITRE).text(options.typeDocument.toUpperCase(), margeGauche + largeurTotale / 2, yApresNom - 20, {
      width: largeurTotale / 2,
      align: "right",
    });
    doc.fontSize(10).fillColor(COULEUR_TITRE).text(`N° ${options.numero}`, { width: largeurTotale / 2, align: "right" });
    doc.fontSize(9).fillColor(COULEUR_SOUS_TITRE).text(`Emis le ${fmtDatePdf(options.dateEmission)}`, { width: largeurTotale / 2, align: "right" });
    if (options.dateSecondaire) {
      doc.text(`${options.dateSecondaire.label} ${fmtDatePdf(options.dateSecondaire.date)}`, { width: largeurTotale / 2, align: "right" });
    }

    doc.moveDown(1.5);
    doc.moveTo(margeGauche, doc.y).lineTo(margeDroite, doc.y).strokeColor(COULEUR_TRAIT).stroke();
    doc.moveDown(0.8);

    // --- Bloc client -----------------------------------------------------
    doc.fontSize(9).fillColor(COULEUR_SOUS_TITRE).text("Client");
    doc.fontSize(11).fillColor(COULEUR_TITRE).text(options.client.nom);
    doc.fontSize(9).fillColor(COULEUR_SOUS_TITRE);
    if (options.client.adresse) doc.text(options.client.adresse);
    if (options.client.codePostal || options.client.ville) doc.text(`${options.client.codePostal ?? ""} ${options.client.ville ?? ""}`.trim());

    doc.moveDown(1);

    // --- Tableau de lignes ------------------------------------------------
    const colonnes = [
      { label: "Designation", largeur: largeurTotale * 0.42 },
      { label: "Qte", largeur: largeurTotale * 0.1 },
      { label: "Prix U. HT", largeur: largeurTotale * 0.16 },
      { label: "TVA", largeur: largeurTotale * 0.12 },
      { label: "Total HT", largeur: largeurTotale * 0.2 },
    ];

    const dessinerEnteteColonnes = () => {
      let x = margeGauche;
      const y = doc.y;
      doc.fontSize(9).fillColor(COULEUR_SOUS_TITRE);
      for (const col of colonnes) {
        doc.text(col.label, x, y, { width: col.largeur });
        x += col.largeur;
      }
      doc.y = y + 14;
      doc.moveDown(0.3);
      doc.moveTo(margeGauche, doc.y).lineTo(margeDroite, doc.y).strokeColor(COULEUR_TRAIT).stroke();
      doc.moveDown(0.3);
    };

    dessinerEnteteColonnes();

    for (const ligne of options.lignes) {
      const hauteurEstimee = ligne.description ? 32 : 20;
      if (doc.y + hauteurEstimee > limiteBas) {
        doc.addPage();
        dessinerEnteteColonnes();
      }
      let x = margeGauche;
      const y = doc.y;
      doc.fontSize(10).fillColor(COULEUR_TITRE);
      doc.text(ligne.nom, x, y, { width: colonnes[0].largeur });
      const yApresNomLigne = doc.y;
      x += colonnes[0].largeur;
      doc.text(String(ligne.quantite), x, y, { width: colonnes[1].largeur });
      x += colonnes[1].largeur;
      doc.text(fmtMontantPdf(ligne.prixUnitaireHT), x, y, { width: colonnes[2].largeur });
      x += colonnes[2].largeur;
      doc.text(libelleTva(ligne.tva), x, y, { width: colonnes[3].largeur });
      x += colonnes[3].largeur;
      doc.text(fmtMontantPdf(ligne.totalHT), x, y, { width: colonnes[4].largeur });

      doc.y = Math.max(yApresNomLigne, y + 20);
      if (ligne.description) {
        doc.fontSize(8).fillColor(COULEUR_SOUS_TITRE).text(ligne.description, margeGauche, doc.y, { width: colonnes[0].largeur });
      }
      doc.moveDown(0.4);
    }

    doc.moveDown(0.3);
    doc.moveTo(margeGauche, doc.y).lineTo(margeDroite, doc.y).strokeColor(COULEUR_TRAIT).stroke();
    doc.moveDown(0.6);

    // --- Totaux ------------------------------------------------------------
    const largeurTotaux = 220;
    const xTotaux = margeDroite - largeurTotaux;
    const ligneTotal = (label: string, montant: string, gras = false) => {
      doc.fontSize(gras ? 12 : 10).fillColor(gras ? COULEUR_TITRE : COULEUR_SOUS_TITRE);
      doc.text(label, xTotaux, doc.y, { width: largeurTotaux - 90, continued: true });
      doc.text(montant, { width: 90, align: "right" });
    };
    ligneTotal("Total HT", fmtMontantPdf(options.montantHT));
    ligneTotal("TVA", fmtMontantPdf(options.montantTVA));
    doc.moveDown(0.2);
    ligneTotal("Total TTC", fmtMontantPdf(options.montantTTC), true);

    if (options.informationsComplementaires?.length) {
      doc.moveDown(0.8);
      doc.fontSize(9).fillColor(COULEUR_TITRE);
      for (const info of options.informationsComplementaires) doc.text(info, margeGauche, doc.y, { width: largeurTotale });
    }

    if (options.societe.mentionsLegalesPdf) {
      doc.moveDown(1.5);
      doc.fontSize(7).fillColor(COULEUR_SOUS_TITRE).text(options.societe.mentionsLegalesPdf, margeGauche, doc.y, { width: largeurTotale });
    }

    doc.end();
  });
}
