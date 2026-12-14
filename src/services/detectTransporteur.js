import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

/**
 * Mots-clés cherchés dans le texte du PDF, après normalisation
 * (minuscules, sans accents, uniquement [a-z0-9]).
 * Ne pas mettre « laposte » pour colissimo : les bordereaux Chrono Relais le contiennent aussi.
 */
const KEYWORDS = {
  'mondial-relay': ['mondialrelay'],
  'vinted-go': ['vintedgo'],
  chronopost: ['chronopost', 'chronorelais', 'shop2shop'],
  colissimo: ['colissimo'],
};

/**
 * Bordereaux Mondial Relay « Locker / InPost » : le logo est une image, le nom
 * n'apparaît pas dans le texte. On reconnaît la mise en page (libellés anglais).
 * Tous ces libellés doivent être présents.
 */
const MONDIAL_RELAY_LAYOUT = ['receiver', 'sender', 'parceln', 'shipmentn', 'customerreference'];

/** Littéraux PDF `( ... )` : texte des Tj/TJ, URI, métadonnées. */
const LITERAL_RE = /\((?:\\[\s\S]|[^\\)])*\)/g;

function normalize(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Texte brut du PDF : littéraux du fichier + ceux de tous les flux décodés par pdf-lib
 * (pages, sous-formulaires, flux d'objets). Les images sont ignorées.
 * Ne décode pas les polices à encodage personnalisé / CID.
 * @param {Buffer} buffer
 * @param {PDFDocument} doc
 */
function extractLiterals(buffer, doc) {
  const chunks = [buffer.toString('latin1')];

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) continue;
    try {
      chunks.push(Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1'));
    } catch {
      // filtre non géré : ignoré
    }
  }

  return chunks.map((c) => (c.match(LITERAL_RE) ?? []).join('')).join('');
}

/**
 * Devine le transporteur à partir du contenu du PDF.
 * 1. Mots-clés dans le texte (le transporteur le plus cité gagne).
 * 2. Métadonnées (générateurs connus de Mondial Relay).
 * @param {Buffer} buffer
 * @param {PDFDocument} [doc]
 * @returns {Promise<{ transporteur: string | null, source: 'texte' | 'metadonnees' | null }>}
 */
export async function detectTransporteur(buffer, doc) {
  const pdfDoc = doc ?? (await PDFDocument.load(buffer));
  const text = normalize(extractLiterals(buffer, pdfDoc));

  let best = null;
  let bestScore = 0;
  for (const [transporteur, words] of Object.entries(KEYWORDS)) {
    const score = words.reduce((n, w) => n + text.split(w).length - 1, 0);
    if (score > bestScore) {
      best = transporteur;
      bestScore = score;
    }
  }
  if (best) return { transporteur: best, source: 'texte' };

  if (MONDIAL_RELAY_LAYOUT.every((w) => text.includes(w))) {
    return { transporteur: 'mondial-relay', source: 'texte' };
  }

  const creator = (pdfDoc.getCreator() ?? '').toString();
  const producer = (pdfDoc.getProducer() ?? '').toString();
  if (creator.includes('MondialRelay') || producer.includes('FPDF')) {
    return { transporteur: 'mondial-relay', source: 'metadonnees' };
  }

  return { transporteur: null, source: null };
}
