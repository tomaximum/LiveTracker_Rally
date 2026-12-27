# Rally Control · LiveTracker Rally

**Version 4.2.0-alpha.1** · [Ouvrir la version en production](https://tomaximum.github.io/LiveTracker_Rally/)

Cette version permet de préparer un roadbook, suivre des pilotes via Telegram, traiter les incidents et recalculer une épreuve à partir de traces GPX. Le classement fonctionne sans bot. Les résultats restent provisoires jusqu’au contrôle de l’organisation.

[Guide utilisateur](docs/USER_GUIDE.md) · [PC course](docs/RACE_CONTROL.md) · [Règles sportives](docs/SCORING.md) · [Dépannage](docs/TROUBLESHOOTING.md)
[Audit et mesures de charge 4.2](docs/V42.md)

[Roadmap Telegram puis application mobile](docs/ROADMAP.md) · [Options de contrôle des accès](docs/ACCESS.md)

## Essayer en cinq minutes

1. Télécharger le ZIP de master et le décompresser. Sur Mac avec Python 3, ouvrir **Lancer-Rally-Control.command**. Depuis le terminal, la commande équivalente est `python3 scripts/preview.py`. Sur Linux, installer ImageMagick. Le navigateur ouvre [la préproduction locale](http://127.0.0.1:8758/). Garder le terminal ouvert. Prévoir une connexion au premier chargement.
2. Ouvrir **Mes rallyes → Simulation indépendante**, choisir **Zagora fictif**, six pilotes et les six scénarios mélangés.
3. Choisir **Créer et ouvrir la simulation**, puis **Calculer**. Conserver le mode scratch et valider.
4. Vérifier les quatre classés et les deux dossiers à vérifier. Examiner une coupure, revenir au tableau puis télécharger une fiche PDF.
5. Exporter le rallye actif en JSON. Restaurer une copie pour tester la reprise, puis recalculer.

Une simulation possède son propre stockage et sa collecte Telegram est arrêtée. Un lien de rallye seul ne transporte aucune donnée. La [version publique](https://tomaximum.github.io/LiveTracker_Rally/) peut différer de cette branche. Vérifier la version affichée avant toute comparaison.

## Choisir un parcours

| Besoin | Entrée | Résultat |
| --- | --- | --- |
| Préparer un rallye | Mes rallyes | Session locale, simulation, sauvegarde ou copie |
| Calculer sans Telegram | Classement et replay | Scratch, régularité, précision, passages, écarts, PDF et CSV |
| Suivre le terrain | Suivi en direct | Carte, recherche par dossard, alertes et dossiers d’incident |
| Vérifier une décision | Journal sportif | Paramètres et résultats comparés entre deux calculs |

À l’accueil ou dans **Paramètres → Thème**, choisissez **Bivouac** (par défaut) ou **Nocturne**. Le changement est immédiat et mémorisé sur ce navigateur, indépendamment du rallye. Les fonds Satellite et Topo gardent leurs couleurs.

Dans le replay, **Agrandir** masque les autres panneaux. **Réduire** ou Échap rétablit la vue initiale. **Calques** permet de choisir le fond de carte et les traces visibles. Faites défiler les relevés des pilotes horizontalement.

## Données et limites

Le navigateur conserve les épreuves sur cet appareil. Après préparation du cache, le calcul, le replay et les exports locaux restent disponibles hors connexion. Telegram, les tuiles cartographiques et le premier téléchargement des bibliothèques nécessitent le réseau. Prévoir une collecte indépendante des traces et un moyen de communication de secours.

Le jeton du bot est enregistré dans le navigateur du poste configuré. Les archives JSON peuvent contenir des identifiants, positions, horaires, observations et noms de pilotes. Les conserver dans un emplacement protégé. La V4 alpha.58 retire les transmissions au développeur. Consulter [SECURITY.md](SECURITY.md) avant de reprendre une ancienne installation.

## Développement

- [Architecture](docs/ARCHITECTURE.md) et [stockage](docs/DATA_MODEL.md)
- [Contribuer](CONTRIBUTING.md) et [exécuter la recette](docs/TESTING.md)
- [Construire, déployer et revenir en arrière](docs/DEPLOYMENT.md)
- [Versions](CHANGELOG.md) et [historique technique détaillé](docs/V4.md)

Sous Node 24, exécuter `npm ci` puis `npm test`. La recette complète utilise également Python, Chromium et ImageMagick. Un résultat vert sur données synthétiques ne certifie pas la conformité sportive d’une épreuve réelle.

## Licence

GNU GPL version 3 ou ultérieure (`GPL-3.0-or-later`). Voir [LICENSE](LICENSE). Les bibliothèques tierces conservent leurs licences respectives.

Développé par Antigravity et Tomaximum.
