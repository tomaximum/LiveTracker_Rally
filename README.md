# Rally Live Tracker

Suivi de rallye-raid et classement à partir de traces GPX, dans le navigateur et sans serveur. Le classement fonctionne sans bot Telegram. Les résultats restent provisoires jusqu’au contrôle de l’organisation.

**[Ouvrir la version en production](https://tomaximum.github.io/LiveTracker_Rally/)**

| Branche | Rôle |
| --- | --- |
| `master` | Production. Chaque envoi publie le site après réussite des tests |
| `testing` | Préparation de la version suivante. Aucune publication |
| `stable` | Archive de l’ancienne V3 |

Le numéro affiché dans l’application indique la version réellement utilisée.

## Ce que fait l’application

| Besoin | Entrée | Résultat |
| --- | --- | --- |
| Préparer un rallye | Mes rallyes | Session locale, simulation, sauvegarde ou copie |
| Calculer sans Telegram | Classement et replay | Scratch, régularité, précision, passages, écarts, PDF et CSV |
| Suivre le terrain | Suivi en direct | Carte, recherche par dossard, alertes et dossiers d’incident |
| Vérifier une décision | Journal sportif | Paramètres et résultats comparés entre deux calculs |

## Limites à connaître

- **Ce n’est pas un dispositif de secours.** Il n’y a pas de bouton SOS. Prévoir un moyen d’appel indépendant.
- **Les alertes dépendent d’un navigateur ouvert** et connecté sur un seul poste. PC en veille ou onglet fermé, aucune alerte ne part.
- **Un poste à la fois.** Les données restent dans le navigateur. Il n’y a ni comptes, ni partage entre postes. Le transfert passe par une archive JSON.
- **La 4.2 n’a pas été validée sur une épreuve réelle.** Comparer ses résultats à un classement connu avant tout usage officiel.

Après préparation du cache, le calcul, le replay et les exports restent disponibles hors connexion. Telegram et les fonds de carte nécessitent le réseau.

## Essayer en cinq minutes

1. Télécharger le ZIP de la branche voulue et le décompresser. Sur Mac avec Python 3, ouvrir **Lancer-Rally-Control.command**. Depuis un terminal, lancer `python3 scripts/preview.py`. Sur Linux, installer ImageMagick. Le navigateur ouvre [la préproduction locale](http://127.0.0.1:8758/). Garder le terminal ouvert. Prévoir une connexion au premier chargement.
2. Ouvrir **Mes rallyes → Simulation indépendante**, choisir **Zagora fictif**, six pilotes et les six scénarios mélangés.
3. Choisir **Créer et ouvrir la simulation**, puis **Calculer**. Conserver le mode scratch et valider.
4. Vérifier les quatre classés et les deux dossiers à vérifier. Examiner une coupure, revenir au tableau puis télécharger une fiche PDF.
5. Exporter le rallye actif en JSON. Restaurer une copie pour tester la reprise, puis recalculer.

Une simulation possède son propre stockage et sa collecte Telegram est arrêtée. Un lien de rallye seul ne transporte aucune donnée.

## Documentation

| Pour | Lire |
| --- | --- |
| Utiliser | [Guide utilisateur](docs/USER_GUIDE.md) · [PC course](docs/RACE_CONTROL.md) · [Dépannage](docs/TROUBLESHOOTING.md) |
| Comprendre un résultat | [Règles de calcul](docs/SCORING.md) |
| Protéger les données | [Sécurité](SECURITY.md) · [Bot admin et copies Drive](docs/ADMIN_BOT.md) · [Contrôle des accès, proposition](docs/ACCESS.md) |
| Développer | [Contribuer](CONTRIBUTING.md) · [Architecture](docs/ARCHITECTURE.md) · [Données](docs/DATA_MODEL.md) · [Tests](docs/TESTING.md) · [Publication](docs/DEPLOYMENT.md) |
| Suivre le projet | [Versions](CHANGELOG.md) · [Feuille de route](docs/ROADMAP.md) · [Mesures 4.2](docs/V42.md) · [Dossier mobile](mobile/README.md) · [Historique V4](docs/V4.md) |

Sous Node 24, `npm ci` puis `npm test` lancent les tests rapides. La recette complète utilise aussi Python, Chromium et ImageMagick.

## Données personnelles

Le jeton du bot est enregistré dans le navigateur du poste. Les archives JSON peuvent contenir des noms, identifiants, positions et horaires. Les conserver dans un emplacement protégé et ne jamais les ajouter au dépôt, qui est public. Consulter [SECURITY.md](SECURITY.md) avant de reprendre une installation antérieure à la V4.

## Licence

Tous droits réservés à partir de la version 4.3.6. Le code est consultable, mais sa réutilisation demande un accord écrit. Voir [LICENSE](LICENSE). Les versions antérieures et les bibliothèques tierces conservent leurs licences respectives.

Développé par Antigravity et Tomaximum.
