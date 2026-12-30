# Contribuer à Rally Live Tracker

Le code est sous [droits réservés](LICENSE). Toute contribution extérieure demande un accord écrit préalable avec l’auteur, y compris sur la cession des droits.

1. Partir de `testing` à jour, sur une branche `feature/…` ou `codex/…`, et ouvrir la demande de fusion vers `testing`. Ne rien envoyer directement sur `master`, dont chaque envoi publie le site.
2. Documenter le problème avec un GPX synthétique minimal, les réglages, le résultat attendu et le résultat obtenu. Exclure les données réelles et les jetons.
3. Séparer lecture XML, géométrie, calcul et rendu. Éviter les accès au DOM dans le moteur. Conserver les unités et les identifiants stables. Une modification du format de sauvegarde nécessite un test de migration.
4. Ajouter un test qui échoue avant la correction. Lancer la [recette](docs/TESTING.md), notamment les parcours hors connexion lors d’un changement des scripts ou du cache.
5. Pour ajouter un fichier public, mettre à jour le chargement HTML si nécessaire, la liste du service worker et celle de la construction. Vérifier les chemins sous un sous-répertoire. Aligner la version dans index.html, js/app.js, sw.js, package.json et package-lock.json.
6. Dans la demande de fusion, préciser les changements de barème, le comportement des anciennes archives, les tests effectués, les risques et le retour arrière. Conserver le fichier LICENSE et les mentions des composants tiers.

Les messages visibles restent en français. Préférer un commentaire expliquant une convention métier, une unité ou un cas limite à une paraphrase ligne par ligne. Ne jamais consigner de jeton dans un message d’erreur.
