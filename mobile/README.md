# Rally Control V5 · dossier de conception mobile

La V5 démarre directement après Telegram, sans dépendance à Traccar. Le téléphone du pilote enregistre une trace. La direction de course utilise le poste web. Ce dossier est autonome et absent du site public.

## Essayer la maquette

Ouvrir **prototype.html** dans un navigateur. Choisir Bivouac ou Nocturne, démarrer et confirmer, couper la 4G, avancer de 40 minutes, arrêter puis reconnecter. Les compteurs distinguent les points enregistrés, en attente et reçus. Une seconde représente un point. Le compteur de réception simule des lots de 100. Un rechargement efface cette simulation en mémoire.

Aucun capteur, compte, réseau ou service d’urgence n’est connecté. Le modèle SQLite séparé teste la persistance et la synchronisation. Il ne communique pas avec la maquette. Les boutons d’exercice ne sont pas utilisables pour la sécurité terrain.

## Périmètre du premier essai réel

- Deux téléphones de test, iOS et Android, un rallye fictif et un PC. Dépôts, comptes développeur, signatures et données sous contrôle de l’organisation. Aucune inscription publique.
- Préférence technique à confirmer sur le terrain, Swift et Kotlin pour les fonctions liées au système, SQLite pour les points, API HTTPS et PostgreSQL côté collecte. Comparer les résultats des deux téléphones sur le même trajet avant de figer les choix.
- QR individuel à usage unique et révocable. Afficher l’épreuve, le numéro, la destination des données et la durée de conservation avant consentement. Associer un seul appareil actif par pilote. Un remplacement ouvre un flux distinct sans écraser les points antérieurs.
- Avant départ, vérifier permission GPS, état du suivi en arrière-plan, précision et fraîcheur du dernier point, place disponible, batterie et dernier accusé serveur. Bloquer le statut « prêt » si une vérification critique manque.
- Démarrage et arrêt explicites. Le GPS continue écran verrouillé si le système l’autorise. Après interruption, afficher le trou et demander la reprise si nécessaire. L’arrêt du GPS ne supprime pas la file. Export GPX de secours avec segments séparés lors des interruptions.
- En course, distinguer dernière position observée et dernière position reçue. Signaler l’absence de réseau au pilote et l’ancienneté du dernier point au PC. Ne jamais présenter le rattrapage comme une position actuelle. Tester 1, 2 et 5 secondes. À 120 km/h, cela représente environ 33, 67 et 167 mètres. Le classement reste provisoire.
- Assistance et SOS après confirmation, sur un canal prioritaire distinct de la file GPS. Indiquer séparément demande locale, réception serveur et acquittement humain. En zone blanche, afficher « non transmis » et la procédure indépendante fournie par l’organisation. Ne pas relancer une ancienne alerte comme si elle était récente.

## Contrat API proposé

| Opération | Conditions et effet |
|---|---|
| POST /v1/enrollments | Échanger un code temporaire contre une session limitée au flux assigné. Refuser réemploi, expiration ou révocation. |
| POST /v1/streams/{stream}/fixes | 1 à 500 points, réponse après validation et écriture durable. Accusé position/0.1 par séquence, acceptée ou refusée. Les conflits et mesures invalides restent en base dans rejected, hors des renvois automatiques. Une réponse partielle ou en double laisse le lot en attente. |
| GET /v1/streams/{stream}/status | Dernière réception, séquences manquantes, état d’autorisation. |
| POST /v1/streams/{stream}/alerts | Identifiant unique, type, heure et dernière position avec son âge. Prioritaire même pendant le rattrapage. |
| POST /v1/alerts/{id}/ack | Opérateur autorisé du rallye uniquement. Conserver heure, opérateur et décision. |
| POST /v1/devices/{id}/revoke | Propriétaire ou administrateur délégué. Refuser ensuite les envois et conserver les points non acquittés localement. |

Chaque point contient stream, seq, utc_ms, lat, lon, accuracy_m. Coordonnées WGS84 et précision en mètres. L’heure de réception est ajoutée au serveur. Prévoir ensuite batterie, vitesse et altitude facultatives, sans inventer de valeurs absentes. La séquence reste croissante même si l’horloge du téléphone recule. Conserver la mesure brute et signaler les incohérences temporelles pour examen.

Le service déduit pilote, appareil et épreuve de la session. Le modèle local reçoit un périmètre simulé « authorized_stream ». Aucune authentification réelle n’est implémentée. En production, utiliser les mécanismes d’identité éprouvés des plateformes, stocker les identifiants dans le trousseau sécurisé, révoquer les sessions et interdire tout accès croisé. Ne jamais embarquer de jeton du bot ou de clé d’administration.

## Données et droits

| Ensemble | Clé et règle |
|---|---|
| Épreuves et membres | (épreuve, utilisateur), rôle et expiration. Propriétaire seul par défaut, invitations explicites. |
| Engagements | (épreuve, dossard) unique. L’identité sportive est indépendante de la source GPS. |
| Flux | Identifiant opaque lié à un engagement, une source, un appareil et une période d’autorisation. |
| Observations | (flux, séquence) unique. Même contenu accepté une fois. Contenu divergent en conflit, sans écrasement. |
| Alertes et journal | Identifiant unique, états successifs et horodatages. Accès opérateur limité à son épreuve. |
| Journal d’accès | Connexions, invitations, révocations et exports, sans secret ni coordonnées. Notification au propriétaire sur nouvel appareil. |

Un pilote peut uniquement alimenter son flux. Un lecteur ne peut acquitter une alerte. Séparer lecture du classement, accès à la localisation et export. Aucune diffusion publique par défaut. Définir les durées de conservation, la suppression et la politique d’accès hors ligne avant d’engager de vrais pilotes. Une licence d’accès au service ne contrôle pas les copies du logiciel déjà distribuées. Voir le [plan d’accès](../docs/ACCESS.md).

## Validation et limites

Lancer `python3 mobile/test_sync.py` sans dépendance externe. Le test écrit une position par seconde pendant 40 minutes simulées, perd la réponse du premier lot déjà écrit, rouvre la base du téléphone, ajoute un point et compare les deux bases. Les 2 401 points doivent être identiques. Autres cas couverts, acquittement partiel ou étranger, retrait d’accès, coordonnées impossibles, conflit de séquence et transaction annulée. Les traces restent sur le téléphone après acquittement pour permettre un export. Avant usage réel, indexer les files volumineuses, gérer les erreurs disque et la purge après sauvegarde confirmée.

Avec les dépendances Chromium de la V4, lancer `python3 mobile/test_ui.py`. Vérifier les deux orientations, le parcours d’arrêt hors réseau et le compteur après reprise. Cette simulation ne mesure ni autonomie ni couverture.

Prochain jalon matériel, trajet témoin de deux heures puis journée de dix heures avec verrouillage, économie d’énergie, redémarrage, GPS désactivé et coupure réseau de 40 minutes. Mesurer les pertes, trous, écarts au témoin, batterie par heure et délai de rattrapage. Chaque point enregistré doit être retrouvé sans doublon ou accompagné d’une erreur visible. À 100 pilotes et 1 Hz, prévoir 3,6 millions de points sur dix heures et tester une reconnexion simultanée. Conserver Telegram comme repli indépendant avec source prioritaire explicite par pilote.

## Export de secours et charge

Le modèle `Recorder.export_gpx(role='directeur')` produit un GPX 1.1 UTC avec millisecondes à partir de la base du téléphone, y compris les points non transmis. Il sépare les ruptures de séquence et les intervalles supérieurs à 30 secondes par défaut. Un recul d’horloge ouvre un segment et produit un avertissement sans modifier la file. Le rôle simulé doit venir du contrôle des droits côté serveur dans la future application. Le flux et les identifiants d’appareil ne sont pas exportés. Les lieux et horaires restent sensibles.

Lancer `python3 mobile/bench.py` pour reproduire le rattrapage de 100 flux, chacun avec 40 minutes à 1 Hz et une réponse perdue. Résultat local du modèle SQLite, 2 500 lots acceptés et 240 000 observations distinctes après dédoublonnage. L’envoi est séquentiel. Ce résultat ne mesure ni les connexions simultanées ni une infrastructure distante.

Après `npm ci --ignore-scripts`, lancer `node mobile/compatibility.cjs` depuis la racine avec Python 3 disponible. Le test génère un GPX en mémoire et utilise le lecteur de traces V4 du dépôt. Les quatre horodatages et la séparation en deux segments sont vérifiés.
