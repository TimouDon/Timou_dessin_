# Fondamentaux de dessin

Application d'entraînement au dessin (figure humaine, puis bande dessinée) en huit mondes, publiée avec GitHub Pages. Les séances sont enregistrées dans le navigateur de l'appareil, jamais dans ce dépôt.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page : structure et styles (identité riso). |
| `program.js` | Le programme : mondes, exercices, consignes, critères « c'est fini quand », épreuves. |
| `core.js` | La logique, sans affichage : progression, élan, tirage du jour, import et export. |
| `app.js` | L'interface : accueil, séance plein écran, minuteur de poses, Carte, Théorie, Suivi. |
| `icons.js` | Les icônes et la flamme. |
| `icon-180.png`, `icon-512.png` | L'icône : un crayon crème sur fond terracotta. |
| `tests/` | Les tests (voir plus bas). |

## Données

- La nouvelle version range ses données sous `fdd-v2` dans le navigateur.
- Au premier lancement, elle reprend une seule fois la sauvegarde de l'ancienne version (`roadmap-state-v1`). Elle ne l'efface jamais, pour qu'un retour en arrière reste possible.
- Les autres apps publiées sur `timoudon.github.io` partagent le même stockage, chacune sous son propre nom. Ne jamais vider tout le stockage.
- Exporter depuis Suivi › Mes données avant toute grosse mise à jour.

## Mettre à jour

1. Modifier les fichiers. Changer `VERSION` en haut de `app.js` et le `?v=` des quatre scripts dans `index.html`, pour que l'iPhone recharge bien les nouveaux fichiers.
2. Lancer les tests :
   - `node tests/core.test.js export.json` : la logique. L'export est facultatif.
   - `python3 tests/ui.py export.json` : un parcours complet dans un navigateur.
   - `python3 tests/migration.py . export-ancienne-version.json` : la reprise de l'ancienne sauvegarde.
3. Ne jamais placer d'export personnel dans ce dépôt : il est public.
4. Publier sur `main`. GitHub Pages met le site à jour en une minute environ.

Pour revenir en arrière, il suffit d'annuler le dernier envoi (`git revert`). Toutes les versions restent dans l'historique.
