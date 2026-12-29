# Dépannage du poste de course

Avant de réinitialiser quoi que ce soit, exporter le rallye actif, le règlement et les GPX disponibles. Noter la version, le navigateur, le nom de l’épreuve et l’heure du problème.

| Symptôme | Vérification et action |
| --- | --- |
| Lien ouvert sur un autre ordinateur, rallye introuvable | Les données restent sur le poste d’origine. Exporter le JSON et restaurer une copie sur le second poste. |
| Le bot répond au test mais aucune position ne remonte | Vérifier le bandeau SIMULATION, le réseau, un éventuel deuxième lecteur du bot et le partage en direct. Tester une nouvelle position depuis une conversation avec le bot. |
| Toute la liste passe à confirmer | Examiner la collecte du PC avant de conclure à plusieurs pannes individuelles. Contrôler le rattrapage après reconnexion. |
| Carte vide hors ligne | Les tuiles distantes demandent le réseau. Vérifier si le tracé, les résultats et le replay restent utilisables. |
| Ancienne version affichée malgré les rechargements | Fermer les autres onglets de l’application, ouvrir `maj.html` à l’adresse du site et choisir Mettre à jour. Les rallyes sont conservés. Ne pas effacer les données du site. |
| Cache incomplet | Revenir en ligne, fermer les onglets anciens et utiliser Réparer le cache dans Mes rallyes. Vérifier la réouverture après installation. |
| Trajectoire affichée mais pas d’alerte d’écart | Vérifier séparément le choix Écarts et la présence de tronçons exploitables. |
| Trace refusée | Consulter le numéro de point. Rechercher une heure absente, dupliquée ou inversée, une date invalide ou une coordonnée hors limites. Garder l’original. |
| Référence de régularité invalide | Contrôler les segments et les dates du roadbook. Utiliser une référence manuelle conforme au règlement si la trace ne permet pas le calcul. |
| Pilote absent du général | Effacer les filtres, consulter À vérifier et examiner les contrôles manquants et les coupures GPS. |
| Tous les pilotes à vérifier pour un contrôle manquant | Ouvrir Contrôle GPX et rechercher une zone dont les cercles de début et de fin se touchent. Corriger les rayons du roadbook, puis recalculer. Voir les [règles de calcul](SCORING.md). |
| Pilote à vérifier pour un accord sans effet | Retirer l’accord inutile dans les paramètres du classement, puis recalculer. |
| Calcul arrêté pendant la fermeture | Rouvrir le même rallye avec le même profil. Relancer le calcul proposé ou recalculer depuis les données restaurées. |
| Écart entre deux exports | Vérifier la version, le mode, le barème et la précision d’affichage. Utiliser Scores et écarts pour les millièmes. |
| Stockage saturé | Garder le poste ouvert, sauvegarder les données, tester la restauration ailleurs et réessayer l’écriture. Éviter la suppression globale des données du site. |

Pour signaler une anomalie, préparer une reproduction synthétique sans positions réelles ni jeton. Voir [SECURITY.md](../SECURITY.md).
