# Architecture

Rally Live Tracker est une application statique. Le navigateur exécute les modules chargés par index.html, conserve l’état et assure la communication avec Telegram. Le workflow de déploiement ne fait pas partie du traitement des positions.

## Carte des modules

| Domaine | Fichiers dans js/ | Responsabilité |
| --- | --- | --- |
| Démarrage | wizard.js, app.js | Choix du parcours, paramètres, carte du direct, coordination de l’interface |
| Lecture et validation GPX | parser.js, checks.js, gpx.js | Lecture XML, unités, contrôles composites, adaptation au suivi et anomalies |
| Géométrie | geo.js | Distance, entrée de cercle, couloir, projection des sanctions |
| Collecte | telegram-client.js, telegram-desk.js | Messages, mises à jour différées, état réseau, invitations et mode d’accès |
| Alertes | alerts.js | Hors trace, immobilité et perte de signal. Sans parcours évalué, passer `null`. Un tableau vide signifie qu’aucun parcours n’est surveillé |
| Organisation | events.js, storage.js | Sélection de l’épreuve, IndexedDB, archives et reprise |
| Source du classement | live-import.js, simulator.js | Copies figées du direct et scénarios synthétiques |
| Barème | rules.js | Règlement TXT, validation et aperçu des différences |
| Calcul | scoring.js, scoring-runner.js, scoring-worker.js | Calcul par pilote, traitement en arrière-plan et secours local |
| Interface sportive | rallyranking_bridge.js, sport-log.js | Imports, tableau, exclusions, recalcul et comparaison |
| Cartographie et incidents | map.js, mapCanvas.js, race-control.js | Superpositions Leaflet, fond des fiches, replay et journal d’incidents |
| Restitution | export.js | PDF, GPX, CSV détaillés et classement historique |
| Cache | offline.js et sw.js à la racine | Installation, vérification de version et ressources hors ligne |

## Du fichier au classement

1. GPXParser convertit les entrées en données métier. Les rôles d’un contrôle composite sont conservés. Une rupture ne doit pas créer un segment artificiel.
2. Le pont d’interface valide le mode et la référence, puis capture la configuration. Les changements de fichiers rendent le résultat précédent caduc.
3. RallyEvents sauvegarde les entrées et le marqueur de calcul. ScoringRunner expédie le roadbook une fois et les pilotes successivement. Un travail remplacé ne peut plus publier ses réponses.
4. Le Worker et le secours local appellent ScoringEngine. Le calcul associe chaque contrôle à une entrée de cercle, décompose les intervalles et produit les pénalités et motifs de révision.
5. Le pont écarte les dossiers à vérifier avant de trier. Le journal enregistre le calcul terminé et retire le marqueur dans la même transaction. Les exports utilisent l’ensemble du calcul courant.

Si le stockage échoue, l’affichage d’un score ne garantit pas sa persistance. Ne pas fermer le poste avant sauvegarde. Le calcul interrompu est relancé intégralement.

## Du message au suivi

Le client lit les messages et les modifications de localisation. L’instant source et la réception ont des rôles différents. Une observation ancienne peut compléter l’historique sans remplacer la dernière position. Le client garde le lot en attente si les écritures échouent. Un problème de collecte entraîne un statut incertain, distinct d’une perte individuelle.

La copie vers le module sportif ne modifie pas l’historique du suivi. Le journal d’incidents et le journal sportif sont séparés. Une intervention ne doit jamais influer automatiquement sur le score.

## Points de vigilance

Les scripts classiques partagent des objets globaux. Vérifier l’ordre de chargement dans index.html et l’import des scripts du Worker avant tout déplacement. app.js et rallyranking_bridge.js restent les deux principaux points de couplage. Le projet ne fournit pas de synchronisation multi-postes ni de serveur partagé de secrets. Le dossier [mobile](../mobile/README.md) est une étude séparée, absente du site publié.
