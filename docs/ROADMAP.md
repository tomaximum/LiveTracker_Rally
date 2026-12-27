# Roadmap Rally Control

## 1 · Telegram et accès organisateur

La 4.0.2 reste la référence publique pendant les essais de la 4.1. Le premier lot sur la branche de développement concerne les invitations individuelles, la liaison au dossard, le diagnostic du bot et la confirmation du groupe d’alertes. Le suivi local dépend encore du navigateur. Les deux modes d’admission sont décrits dans le [guide](USER_GUIDE.md).

Avant de confier la collecte à un serveur, valider le parcours sur iPhone et Android avec un bot d’essai, deux pilotes, un groupe privé et une perte de réseau. Vérifier les heures de réception et d’observation, les partages arrêtés et les conflits de collecte. Tester le changement d’épreuve sans mélanger les identités.

Préparer un accès organisateur sur invitation, avec refus par défaut et journal des connexions. Une invitation de pilote ne doit jamais ouvrir le poste de course. Voir le [plan d’accès](ACCESS.md).

Le collecteur permanent reste à construire. Prévoir un point de réception Telegram en HTTPS, validation du secret du webhook, enregistrement durable avant acquittement, dédoublonnage par bot et identifiant de mise à jour, surveillance et reprise. Stocker le jeton côté serveur. Un seul collecteur par bot. Préparer le basculement et son retour arrière sans abandonner les mises à jour en attente.

## 2 · V5 — Application mobile Rally Control maîtrisée par l’organisation

Prochaine étape produit directement après Telegram. Aucune intégration Traccar prévue. L’organisation détient les dépôts, les comptes de distribution, les identifiants d’application, les clés de signature et le service de collecte.

1. Définir un format de position commun à Telegram et à l’application. Conserver source, épreuve, pilote, appareil, séquence, heure GPS, heure de réception, latitude, longitude, précision et batterie si connue.
2. Prototyper sur iOS et Android l’inscription par invitation, le consentement, le début et la fin explicites du suivi et l’indication de l’état du GPS. Restreindre l’appareil au pilote et au rallye autorisés.
3. Enregistrer en arrière-plan avec écran verrouillé. Écrire d’abord sur l’appareil, transmettre par lots, conserver les points non acquittés et pouvoir exporter un GPX de secours. Détecter les séquences manquantes et éviter les doublons après reprise.
4. Afficher au PC la dernière observation, sa fraîcheur et les interruptions. Distinguer une position reçue en différé du direct. Ne jamais présenter une alerte comme livrée sans confirmation.
5. Mesurer sur téléphones réels les intervalles 1, 2 et 5 secondes, l’autonomie sur une journée, les pertes en mode économie et les écarts par rapport à une trace témoin. Tester 40 minutes sans 4G, la reprise après redémarrage et la révocation de l’appareil. Sans réseau, le PC ne peut pas voir la position actuelle.
6. Valider à 30, 50 puis 100 pilotes. Comparer les passages, vitesses et classements à un chronométrage indépendant avant usage officiel.

## 3 · Après validation mobile

Direction de course collaborative, permissions par rôle et par rallye, attribution des incidents, résultats provisoires en direct, cartographie hors connexion et espace concurrent. Toute diffusion publique des positions reste désactivée par défaut.
