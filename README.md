# Découpe Statut

Application web qui découpe une vidéo longue en parties prêtes pour le **statut WhatsApp** (60 secondes maximum par
vidéo), puis les partage directement vers WhatsApp depuis le téléphone.

Tout le traitement se fait **dans le navigateur** avec [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) :
la vidéo n'est jamais envoyée sur un serveur.

## Fonctionnement

1. Choisir une vidéo (MP4, MOV, WebM…).
2. Régler la découpe :
   - **durée maximale par partie** : 15, 30, 60 s (par défaut) ou une valeur libre ;
   - **parties de même durée** (2 min 30 → 3 × 50 s) ou parties pleines (60 + 60 + 30 s) ;
   - **méthode** :
     - *Précise* : réencode en H.264/AAC (côté le plus long limité à 1280 px). Coupes exactes, aucune partie ne dépasse
       la limite. Compter 1 à 2 fois la durée de la vidéo.
     - *Rapide* : copie sans réencodage, en quelques secondes, qualité d'origine. Les coupes tombent sur les images
       clés ; l'app vise 2 s sous la limite et signale toute partie qui la dépasserait.
3. Publier : bouton **Partager** (menu de partage du téléphone → WhatsApp → Mon statut), **Tout partager**, ou
   **Télécharger**. Les fichiers sont nommés `nom_1sur3.mp4`, `nom_2sur3.mp4`… pour garder l'ordre.

## Développement

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests du calcul des parties
npm run build    # site statique dans dist/
```

`dist/` est un site statique (chemins relatifs) à déposer sur n'importe quel hébergeur : GitHub Pages, Netlify,
Cloudflare Pages… Le moteur ffmpeg (~32 Mo, ~10 Mo compressé) est servi avec le site, sans CDN externe, et le
navigateur le met en cache après la première visite. Le partage de fichiers (Web Share API) exige HTTPS.

## Structure

| Fichier | Rôle |
| --- | --- |
| `src/plan.js` | Calcul des parties, formats d'affichage (sans dépendance, testé) |
| `src/splitter.js` | Moteur ffmpeg.wasm : ouverture du fichier sans copie (WORKERFS), découpe précise ou rapide |
| `src/main.js` | Interface : choix du fichier, réglages, progression, partage |
| `tests/plan.test.js` | Tests `node --test` |

## Limites

- Le partage direct dépend du navigateur : Chrome Android et Safari iOS le proposent ; sur ordinateur, on télécharge.
- La méthode précise est limitée par le processeur du téléphone (ffmpeg.wasm tourne sur un seul cœur).
- Application indépendante, sans lien avec WhatsApp ni Meta.

## Licence

MIT. ffmpeg.wasm et FFmpeg ont leurs propres licences (le cœur inclut libx264, sous GPL).
