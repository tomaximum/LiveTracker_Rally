# Historique des versions

## 4.3.8 · 30 décembre 2026

**Logo.** La nouvelle icône remplace « RLT » en haut de l’application et sur la page d’accueil. Le titre reste sur une ligne : sur un écran étroit, il n’agrandit plus le bandeau aux dépens du replay.

## 4.3.7 · 30 décembre 2026

**Nouvelle icône.** Une piste, une flèche GPS et son signal sur fond bordeaux. Versions adaptées à l’onglet du navigateur, à l’iPhone et aux icônes rondes d’Android. Les dessins sources sont dans `icons/src`, et `scripts/make_icons.py` recrée les images.

## 4.3.6 · 30 décembre 2026

**Licence.** Le projet passe en « Tous droits réservés ». Les versions jusqu’à la 4.3.5 gardent leur licence MIT ou GPL. Aucun changement de fonctionnement.

## 4.3.5 · 29 décembre 2026

**Sortir des anciennes versions.** Depuis une version 4.2 ou 4.3, un rechargement de la page suffit pour recevoir la nouvelle version. Il n’est plus nécessaire de fermer tous les onglets. La page `maj.html` force la mise à jour d’un navigateur bloqué, sans effacer les rallyes.

## 4.3.4 · 29 décembre 2026

**Mises à jour en un clic.** L’application cherche une nouvelle version à l’ouverture, au retour sur l’onglet et toutes les 10 minutes, puis propose « Mettre à jour ». Elle ne se recharge jamais seule. « Mes rallyes » permet de lancer la recherche à la main.

## 4.3.3 · 29 décembre 2026

**Nouveau nom.** L’application s’affiche sous le nom Rally Live Tracker : barre du haut, accueil, onglet, PDF et messages. Les rallyes et sauvegardes existants restent compatibles.

## 4.3.2 · 28 décembre 2026

**Avis plus discret.** L’information sur l’envoi des fichiers devient une ligne de la page d’accueil et ne recouvre plus l’application.

## 4.3.1 · 28 décembre 2026

**Relais réglé sur GitHub.** Le secret `RELAY_URL` active le bot admin et les copies Drive dans tous les navigateurs, sans saisie. Un avis informe les visiteurs, qui peuvent refuser. Le jeton du bot reste dans le script Google.

## 4.3.0 · 28 décembre 2026

**Bot admin et Google Drive.** Retour des messages d’activité et des copies de fichiers retirés en V4. Le jeton reste dans un script Google privé et n’est plus publié avec le site. À activer sur chaque appareil dans Paramètres. Voir le [guide](docs/ADMIN_BOT.md). Les simulations ne transmettent rien.

**Deux onglets.** Le choix « Inscrits seulement » ou « Laisser ouvert » retire aussi le bandeau dans les autres onglets du même rallye. Un bandeau périmé pouvait annuler ce choix.

## 4.2.1 · 28 décembre 2026

**Mes rallyes.** Ouvrir, créer ou restaurer un rallye sans bot Telegram affiche directement son classement. L’accueil revenait par-dessus à chaque fois. Aucune règle de calcul modifiée.

## 4.2.0 · 28 décembre 2026

Version non encore validée sur une épreuve réelle. Comparer ses résultats à un classement connu avant tout usage officiel. Exporter les rallyes en cours avant la mise à jour.

**Règles de calcul modifiées.** Un même rallye peut donner un résultat différent de la 4.1. Voir [passer de la 4.1 à la 4.2](docs/SCORING.md#passer-de-la-41-à-la-42).

- Ordre des waypoints normal ou séquentiel, accords horodatés du directeur de course et points absents du roadbook pilote.
- Réglages séparés pour neutralisation et transfert, avec plafond facultatif par traversée.
- Barème de survitesse au temps gagné, copie modifiable du modèle RDS, limite DZ à l’entrée ou à la sortie du cercle, limite de catégorie.
- Régularité avec coefficients d’avance et de retard, plafond de pénalités et temps maximum d’étape.
- Contrôles aux cercles qui se chevauchent validés au lieu d’être déclarés manquants, vrai retour exigé pour les spéciales en boucle, avertissement sur les zones mal définies.
- Traces dont l’horloge recule entre deux segments conservées pour vérification.

**Fiabilité.** Simulations jusqu’à 200 pilotes, affichage allégé du replay, contrôle des dates avant restauration et prise en compte des écritures GPS en cours dans les exports. Rattrapage accéléré des lots Telegram complets. Voir les [mesures et limites](docs/V42.md).

**Alertes pilotes.** Une perte de signal après un arrêt d’au moins une minute est distinguée et placée en tête de liste. L’alerte hors trace attend trois relevés consécutifs par défaut, réglables de 1 à 10. Un écart non confirmé est indiqué si le signal est perdu. Le mode d’accès des pilotes demande un choix explicite. Retrait de la mention SOS, sans fonction associée.

**Dépôt.** Retrait des fichiers inutilisés de la V3 : script Google de télémétrie, ancien lecteur GPX, script et procédure de version, GPX d’exemple. Ils restent dans l’historique et la branche `stable`. Documentation mise à jour.

## 4.1.0 · 27 décembre 2026

Invitations Telegram individuelles par dossard, diagnostic du bot, mode privé sur inscription et confirmation du groupe d’alertes. Le lien général reste disponible en mode ouvert. Pas de modification des règles de classement.

## 4.0.2 · 27 décembre 2026

Bivouac est le thème par défaut. Nocturne est disponible sur l’accueil et dans les paramètres. Le choix reste local au navigateur et s’applique aussi au fond de carte standard.

## 4.0.1 · 27 décembre 2026

La carte du replay utilise la hauteur disponible. Les commandes passent sur le côté en paysage sur les écrans courts. Le mode agrandi conserve la lecture et le zoom manuel. Les fonds de carte et les traces sont regroupés dans Calques.

## 4.0.0 · 27 décembre 2026

Première version V4 destinée à un usage individuel. Le moteur et les règles sportives restent ceux de la RC1. La version du cache change pour isoler les ressources de la V4. Les essais sur téléphones réels et le rapprochement avec un chronométrage indépendant restent à effectuer avant usage officiel.

Avant de migrer, sauvegarder les GPX et consulter [la procédure de sécurité](SECURITY.md). La version 4.0.0 ne révoque pas les anciens accès.

## 4.0-rc.1 · préproduction locale

- Lanceur Mac et serveur de test limité à la boucle locale. Le serveur ne donne accès qu’au paquet public temporaire.
- Vérification du site réellement servi, des icônes et du classement de six pilotes. Les essais terrain restent à effectuer.

## 4.0-alpha.58 · préparation de la préproduction

- **51** Retrait du bot administrateur, du webhook et des transferts de GPX, statistiques et exports au développeur. Maintien du bot de course configuré localement.
- **52–53** Séparation de la préproduction et de Pages dans le workflow V4. Publication limitée aux fichiers nécessaires, contrôlée par une recette automatisée.
- **54–57** Documentation des modules, du stockage, de la sécurité, du déploiement et des parcours utilisateur. Harmonisation de la mention GNU GPL v3 ou ultérieure.
- **58** Isolation des champs sportifs GPX et OpenRally face aux extensions tierces. Vérifications de la vitesse, des durées et des unités.
- **Migration** Les options historiques d’envoi au développeur ne sont plus proposées. Sauvegarder l’épreuve et le règlement avant de changer de version. Révoquer les anciens accès exposés selon [SECURITY.md](SECURITY.md).

## 4.0-alpha.35 à 50

Identité stable des pilotes, traitement en arrière-plan, reprise après interruption, vérification des heures GPX, choix de la fenêtre de sortie, rangs partagés, tableau mobile, accès direct au classement et filtres du PC course.

## 4.0-alpha.1 à 34

Lecteur GPX commun, moteur par spéciale, événements, incidents, stockage local, simulations, contrôles des traces, replay, PDF et CSV détaillés, comparaison des calculs.

## 3.1.10

Base historique de la V4. Les procédures de déploiement antérieures sont remplacées dans cette branche. Les changements détaillés sont conservés dans le [journal V4](docs/V4.md).
