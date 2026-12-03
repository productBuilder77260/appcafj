# CAFJ – version Apache (statique + proxy PHP)

Remplace l'application Streamlit : chargement instantané, installable sur l'écran d'accueil du téléphone (PWA), responsive mobile d'abord.

## Architecture

```
site/
├── index.html, manifest.webmanifest, sw.js   # application (HTML/CSS/JS natifs, aucune dépendance)
├── assets/                                    # style.css, app.js, logos, icônes
├── .htaccess                                  # compression, cache, en-têtes
└── api/
    ├── data.php                               # proxy : clés API côté serveur + cache fichier
    ├── config.sample.php                      # à copier en config.php
    └── .htaccess                              # interdit l'accès à config.php
```

Le navigateur n'appelle jamais Vigicrues, Météo-France ni OpenWeatherMap directement : tout passe par `api/data.php`, qui met les réponses en cache (10 à 30 min) et resservira la dernière réponse connue si une API est en panne.

## Déploiement

Prérequis Apache : **PHP ≥ 8.1 avec l'extension curl**, modules `mod_headers`, `mod_deflate` (optionnels mais recommandés) et `AllowOverride All` (ou équivalent) pour que les `.htaccess` soient pris en compte. **HTTPS obligatoire** pour l'installation PWA et le service worker.

1. Copier le contenu de `site/` dans le dossier web (ex. `/var/www/html/cafj/`).
2. `cp api/config.sample.php api/config.php` puis renseigner `api_alerte` (Météo-France) et `api_meteo` (OpenWeatherMap) – les mêmes clés que dans l'ancien `secrets.toml`.
3. Vérifier : `https://votre-serveur/cafj/api/data.php?r=hauteur` doit renvoyer du JSON, et `…/api/config.php` doit répondre 403.

Le cache est écrit dans le dossier temporaire du système (`sys_get_temp_dir()/cafj-cache`), hors du web ; modifiable via `cache_dir` dans `config.php`.

## Mises à jour du code

Lors d'une modification de `app.js`/`style.css`, incrémenter `VERSION` dans `sw.js` pour que les téléphones récupèrent la nouvelle version.

## Réglages métier

Les seuils (hauteur, débit, vent, température) et les horaires d'entraînement sont regroupés en tête de `assets/app.js` (`SEUILS`, `SEANCES`).
