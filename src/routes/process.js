import { Router } from 'express';
import { TRANSPORTEURS_VALIDES } from '../config/transporteurs.js';
import { processPdf } from '../services/processPdf.js';
import { detectTransporteur } from '../services/detectTransporteur.js';

const router = Router();

router.post('/', async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Champ "pdf" requis (fichier multipart)' });
    }

    const { article, variant } = req.body;
    let { transporteur } = req.body;

    if (!transporteur || typeof transporteur !== 'string') {
      return res.status(400).json({
        error: `Champ "transporteur" requis : ${TRANSPORTEURS_VALIDES.join(', ')} ou auto`,
      });
    }

    // "auto" : détection depuis le contenu du PDF
    if (transporteur.trim() === 'auto') {
      const detected = await detectTransporteur(req.file.buffer);
      if (!detected.transporteur) {
        return res.status(422).json({
          error: `Transporteur non détecté dans le PDF. Précise le champ "transporteur" : ${TRANSPORTEURS_VALIDES.join(', ')}`,
        });
      }
      transporteur = detected.transporteur;
      res.set('X-Transporteur-Detection', detected.source);
    }

    if (typeof transporteur !== 'string' || !TRANSPORTEURS_VALIDES.includes(transporteur)) {
      return res.status(400).json({
        error: `Transporteur invalide. Valeurs acceptées : ${TRANSPORTEURS_VALIDES.join(', ')}`,
      });
    }

    if (!article || typeof article !== 'string' || article.trim().length === 0) {
      return res.status(400).json({ error: 'Champ "article" requis (nom de l\'article vendu)' });
    }

    const variantOpt =
      variant != null && String(variant).trim() !== '' ? String(variant).trim() : undefined;

    const result = await processPdf(req.file.buffer, transporteur, article.trim(), {
      variant: variantOpt,
    });

    res.set('X-Transporteur', transporteur);
    if (result.mondialVariant) {
      res.set('X-Mondial-Relay-Variant', result.mondialVariant);
    }

    res.set('Content-Type', 'application/pdf');
    res.send(Buffer.from(result.bytes));
  } catch (err) {
    if (err.code === 'INVALID_VARIANT') {
      return res.status(400).json({ error: err.message });
    }
    if (
      err.message === 'PDF sans page' ||
      err.message === 'Zone de crop invalide' ||
      err.name === 'InvalidPDFException'
    ) {
      return res.status(400).json({ error: err.message || 'PDF invalide ou illisible' });
    }
    next(err);
  }
});

export default router;
