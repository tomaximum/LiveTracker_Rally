# Protection des données et des accès

## Pour une installation antérieure à l’alpha.58

Le déploiement historique pouvait écrire le jeton du bot administrateur, une destination de messages et une URL de collecte dans un fichier JavaScript publié. La présence du code ne prouve pas que les variables étaient renseignées.

1. Identifier les déploiements concernés sans copier leurs valeurs dans un ticket, une capture ou un journal. Suspendre les anciennes publications automatiques avant de remplacer les accès.
2. Si un jeton a été livré au navigateur, le révoquer auprès du fournisseur. Désactiver ou remplacer le point de collecte concerné. Vérifier l’historique des accès et les données déjà reçues. Le retrait d’un fichier n’invalide aucun jeton.
3. Conserver les nouveaux secrets administratifs hors du site statique. La version actuelle ne les utilise pas. Vérifier que les anciennes URL publiques et copies en cache ne donnent plus accès à un service actif.
4. Sur le poste de course, exporter une archive avant toute intervention sur le stockage. Vérifier la nouvelle version, la récupération d’un rallye et les alertes sur un bot d’essai.

## Modèle de confiance

- Le bot de course reste un accès direct depuis le navigateur. Son jeton se trouve dans localStorage et peut être lu par les scripts exécutés sur cette origine. Utiliser un profil dédié, verrouiller le poste et éviter les extensions inutiles. Le masquage du champ ne chiffre pas la valeur.
- Les mises à jour de localisation reçues par le bot sont associées à l’expéditeur. La destination des alertes ne filtre pas les expéditeurs du suivi. Activer le mode privé sur inscription pour limiter les positions acceptées. Un lien individuel est une autorisation temporaire à garder confidentielle. Contrôler les identités avant d’associer des traces à des concurrents.
- Les bibliothèques distantes s’exécutent dans la page. Les fournisseurs de fonds de carte voient les requêtes de tuiles. Isoler les environnements sur des origines distinctes, y compris pour les essais.
- Le stockage local et le journal ne constituent pas une preuve inviolable. Restreindre l’accès aux archives et aux exports. Définir qui peut les consulter et quand les effacer.
- Les fichiers du paquet sont sélectionnés explicitement. Les vérifications de marqueurs connus complètent la revue humaine et ne détectent pas tous les secrets possibles.

## Signaler un problème

Contacter le propriétaire du dépôt en privé, avec la version, le navigateur, les étapes et un exemple synthétique. Ne jamais joindre de jeton, d’archive réelle, de capture de coordonnées nominatives ou de journal réseau brut. Pour un incident lié à une épreuve, prévenir également le responsable désigné par l’organisation.
