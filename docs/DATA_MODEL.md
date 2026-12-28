# Données et migrations

## Périmètre d’une épreuve

Le paramètre `?rally=` sélectionne un identifiant local. L’épreuve initiale conserve ses anciennes clés. Chaque autre rallye utilise un nom de base et des clés propres. Le contexte est fixé au chargement de la page. Deux profils ou deux origines web n’utilisent pas la même base.

| Stockage | Contenu | Particularité |
| --- | --- | --- |
| localStorage | Index des épreuves, préférences, configuration Telegram, incidents et indicateur de simulation | Limité au navigateur et à l’origine |
| IndexedDB · gpx | Parcours du suivi | XML et état du parcours |
| IndexedDB · pilots | Identité, dernière observation et longueur d’historique | Données distinctes des traces de classement |
| IndexedDB · liveTracks | Observations regroupées par blocs de 64 | Clé composée de l’identifiant du pilote et du numéro de bloc |
| IndexedDB · ranking | Session, GPX du calcul, configuration, marqueur et journal | Lecture et écriture par épreuve |
| Cache Storage | Ressources du site et bibliothèques nécessaires | Version du service worker, aucun substitut à l’archive JSON |

## Identités et unités

- Le suivi associe les mises à jour Telegram à l’identifiant de l’expéditeur. Les positions manuelles sans historique n’entrent pas dans un classement.
- Au classement, `pilotId` est stable après renommage. `liveId` rattache une copie à sa source du direct. Un nom affiché ne suffit pas pour garantir l’identité.
- Les coordonnées sont en degrés. Le suivi utilise `lat/lng/ts`, le moteur `lat/lon/time`. Les instants sont en millisecondes depuis l’époque Unix. Les scores et durées exposés sont en secondes. Les limites sont en km/h et les rayons en mètres.
- `segmentStart` marque le premier point après une rupture. Une heure manquante doit rester visible pour le diagnostic.

## Archive JSON

Le format `rally-control/1` regroupe le nom, la date, le marqueur de simulation, les parcours, les pilotes du direct, la session de classement, les incidents et le journal sportif. La configuration du bot ne fait pas partie de cette exportation. Les données de localisation et les identifiants des personnes peuvent y figurer.

La restauration vérifie les tableaux, les positions et identifiants, les fichiers GPX et les journaux avant création d’une copie. Le nom de la copie et son identifiant sont indépendants de l’épreuve source. Recalculer le classement et rapprocher les effectifs. Les anciens journaux sans identifiants nécessitent une vérification des noms.

## Règlement TXT

Le texte `RallyControl-Reglement/2` décrit les réglages sportifs. Les clés sont fermées. Les inconnues, doublons, valeurs invalides ou absences rendent l’import invalide. Les décimales utilisent un point. La valeur `auto` hérite du barème prévu pour le contrôle. Un zéro explicite est conservé. La version 1 rétablit la fenêtre historique. Le TXT ne transporte ni GPX, ni noms de pilotes, ni jeton.

Pour modifier un format, ajouter une fixture de la version précédente, tester la restauration sur une base vide puis sur une session existante, et vérifier que l’original reste lisible.

## Ordre des waypoints et accords

La clé TXT order et le champ JSON rr-cfg-order valent normal ou sequentiel. Les anciens fichiers sans ordre demandent un choix avant calcul. Le journal conserve les réglages et les accords de chaque calcul. Chaque trace peut porter passes, tableau de {waypoint (numéro à partir de 1), time (ms UTC), author, reason}. Un remplacement du roadbook par un autre retire ces accords de la session active. Le journal antérieur reste consultable.

wpLog reste dans l’ordre du roadbook. VALID, MISSED, PASSED et BLOCKED distinguent validation, absence, accord et blocage. passedAt garde l’heure de l’accord même après récupération. ignoredPasses signale les accords sans effet. Les appels historiques du moteur sans order gardent leur comportement antérieur.
