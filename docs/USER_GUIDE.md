# Guide utilisateur

## Avant le premier départ

Utiliser un profil de navigateur dédié sur le poste de course. Ouvrir le site en HTTPS ou en local, vérifier la version affichée et ouvrir **Mes rallyes**. Créer une épreuve avec un nom et une date distinctifs. Le rallye actif apparaît dans le bandeau. Sur téléphone, le bouton de menu donne accès aux onglets.

Pour une répétition, choisir **Simulation indépendante**. Le parcours fictif propose jusqu’à 200 pilotes. Le scénario mélangé alterne passage normal, vitesse élevée, arrêt, écart, coupure et abandon. Le bandeau SIMULATION confirme que la collecte est désactivée.
Au-delà de 30 traces dans le replay, toucher le relevé d’un pilote pour afficher son nom et centrer la carte. Les marqueurs restent visibles pendant la lecture.

## Calculer à partir de GPX

1. Choisir **Classement et replay**. Avec un bot déjà configuré, accéder à cet onglet depuis le menu.
2. Sélectionner **Roadbook** et ouvrir la référence GPX. Vérifier le nombre de contrôles, leur ordre, les rayons et les zones dans **Contrôle GPX**. Conserver le rapport TXT avec les fichiers d’origine.
3. Sélectionner **Traces pilotes** et ajouter un GPX horodaté par concurrent. En cas de doublon, comparer les horaires et le nombre de points avant de sélectionner un remplacement. Vérifier les fichiers refusés.
4. Si les positions proviennent du PC course, utiliser **Copier depuis le suivi direct**. Choisir l’intervalle et les pilotes. La copie est figée à cet instant. Une nouvelle position reçue en direct ne modifie pas un calcul passé.
5. Ouvrir **Calculer**. Vérifier le nom, la date, le mode, l’ordre des waypoints, les seuils GPS, les pénalités par contrôle, le barème de survitesse et la fenêtre de sortie. Les choix sont expliqués dans les [règles de calcul](SCORING.md). Pour réutiliser un barème, importer le TXT, lire les différences et appliquer les modifications. Conserver une copie du règlement utilisé.
6. Lancer le calcul. En cas de fermeture involontaire, rouvrir le même rallye dans le même navigateur et choisir **Relancer le calcul**. La reprise repart du premier pilote avec les paramètres sauvegardés. **Ignorer** conserve les fichiers.

## Lire les résultats

| Action | Utilité |
| --- | --- |
| Classés | Revenir au général complet, avec rangs partagés |
| Avec pénalités | Isoler les pilotes pénalisés, dépassement de référence compris |
| À vérifier | Examiner les motifs d’exclusion et naviguer avant ou après une coupure |
| Temps ES | Comparer les temps nets d’une spéciale hors pénalités |
| Passages aux WP | Examiner un contrôle pour tous les classés, puis les seules non-validations |
| Détails | Retrouver les spéciales et les pénalités du pilote sur la carte |

Dans le replay, choisir le pilote, synchroniser au premier DSS si disponible, sélectionner un contrôle et ajuster la vitesse. Les temps d’observation sont indiqués en UTC. Une ligne interpolée entre deux observations est une estimation.

Pour expliquer une différence, ouvrir **Journal sportif → Comparer deux calculs**. Sélectionner les deux versions dans le bon ordre et vérifier d’abord le mode, le roadbook et le barème. Une observation au journal ne change pas un score.

## Exporter et sauvegarder

- Le PDF du classement et les fiches sont provisoires. Les filtres à l’écran ne réduisent pas les exports collectifs.
- Pour examiner les millièmes, utiliser **Scores et écarts**. Le CSV historique du classement arrondit les durées à la seconde. Les autres CSV détaillent les spéciales, passages, pénalités et ruptures.
- Dans **Mes rallyes**, choisir **Exporter le rallye actif**. Copier le JSON dans un emplacement protégé, puis utiliser **Restaurer une copie** sur un autre profil. Vérifier les traces, le journal et les incidents avant de recalculer. Reconfigurer le bot séparément.
- Avant un déplacement, attendre la confirmation de préparation du cache et essayer une réouverture hors ligne. Sur iPhone, l’ajout à l’écran d’accueil se fait depuis le menu de partage du navigateur. Tester le stockage dans le mode d’ouverture réellement utilisé.

## Affichage

À l’accueil ou dans **Paramètres → Thème**, choisir **Bivouac** (par défaut) ou **Nocturne**. Le choix est mémorisé sur ce navigateur. Dans le replay, **Agrandir** masque les autres panneaux, **Réduire** ou Échap les rétablit. **Calques** choisit le fond de carte et les traces visibles.

## Pilotes et invitations Telegram

1. Sur un seul poste de collecte, ouvrir le bon rallye. Configurer un bot dédié dans **Paramètres**, tester puis enregistrer. Laisser le navigateur ouvert. Ne pas utiliser le même bot dans deux rallyes actifs.
2. Dans **Suivi en direct → Pilotes → ＋**, contrôler le nom du bot et le statut du suivi. Le diagnostic consulte le webhook sans le retirer. En présence d’un webhook, identifier son propriétaire avant toute modification. Le mode simulation ne permet pas de gérer le bot.
3. Pour une épreuve fermée, choisir **Inscrits seulement** dans l’assistant, ou cocher ici **Accepter uniquement les inscrits en conversation privée**, avant le premier départ. Tant qu’aucun mode n’est choisi, un bandeau le rappelle au-dessus de la carte et le mode ouvert accepte aussi les positions sans invitation. Le filtre ignore les prochains points non autorisés sans effacer ceux déjà reçus. Il ne protège pas le site web.
4. Saisir un dossard et un nom. Montrer le QR individuel ou transmettre son lien uniquement à la personne prévue. Le premier compte à démarrer le bot en privé avec le lien obtient le dossard. Vérifier son identité au contrôle de départ. Le code est utilisable une fois pendant 24 heures et peut être révoqué avant usage.
5. Le pilote choisit **Démarrer**, puis partage sa **position en direct** dans la conversation privée du bot. Un simple envoi de position ne lance pas le suivi. Attendre deux observations successives et contrôler le dossard sur la carte. Un partage expiré, une position ancienne et une collecte incertaine sont des situations différentes.
6. Pour configurer les alertes, ouvrir **Groupe des alertes** et préparer le lien. Garder la fenêtre ouverte. Choisir le groupe dans Telegram. Vérifier sur le PC son nom et son identifiant, puis confirmer dans les dix minutes. Le choix du groupe ne déclenche aucun message de test. Utiliser le test séparé des paramètres si nécessaire.

**Dissocier** retire une inscription. En mode ouvert, le compte peut continuer à envoyer des positions. Les traces et la fiche déjà enregistrées restent conservées. Pour réattribuer un dossard, vérifier aussi la fiche du pilote précédent. Chaque pilote suivi affiche l’heure du dernier point GPS dans le fuseau du poste. Les invitations et leur filtre sont propres au navigateur et au rallye. Ils ne sont pas inclus dans une archive. Lors d’une migration, réactiver le filtre et recréer les invitations sur le nouveau poste avant d’ouvrir le suivi aux pilotes.

Les indications de partage reposent sur les messages reçus. Une interruption du téléphone ou du réseau peut retarder un changement de statut. Conserver un moyen indépendant de joindre les participants.

[Suivi en direct](RACE_CONTROL.md) · [Calculs](SCORING.md) · [Dépannage](TROUBLESHOOTING.md)
