# Consignes pour Claude

- L'app est utilisée tous les jours sur l'iPhone de Tim, depuis une icône sur l'écran d'accueil. Les données de l'appareil comptent plus que tout : ne jamais renommer ni effacer les clés `fdd-v2` et `roadmap-state-v1`, ni vider le `localStorage` (d'autres apps partagent la même origine).
- Garder la flamme et son animation telles quelles, l'identité riso (papier crème, terracotta, bleu), le thème clair unique et la Carte en zigzag.
- Tim préfère discuter d'une fonctionnalité avant qu'on la code.
- Avant tout envoi : changer `VERSION` (dans `app.js`) et les `?v=` (dans `index.html`), lancer les trois tests du README, montrer à Tim ce qui change et attendre son accord. Ne jamais envoyer sans son feu vert.
- Le dépôt est public : aucun export personnel, aucune note de séance dans les fichiers ni dans les messages de commit.
- Le bouton « Question » (capacité `sample`) et la synchronisation (`db`) ne fonctionnent que dans la version publiée comme artifact Claude. Sur GitHub Pages, ils restent masqués, et c'est voulu.
