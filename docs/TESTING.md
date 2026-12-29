# Tests et recette

## Installation reproductible

Utiliser Node 24, Python 3.12 et ImageMagick (commande magick ou convert). Depuis la racine dans un terminal Unix, créer un environnement Python et installer les dépendances. Les PDF sont produits avec la même version de jsPDF que la page.

```sh
npm ci --ignore-scripts
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r tests/v4/requirements.txt
python -m playwright install chromium
npm install --prefix .qa/pdf --ignore-scripts --no-audit --no-fund jspdf@2.5.1
export JSPDF_FILE="$PWD/.qa/pdf/node_modules/jspdf/dist/jspdf.umd.min.js"
python tests/v4/verify.py
```

Sous Linux, ajouter les dépendances système Chromium si nécessaire avec `python -m playwright install --with-deps chromium`. La variable CHROMIUM_BIN accepte le chemin d’un exécutable existant. Ne pas versionner .qa, .venv ou les fichiers temporaires.

## Interpréter le résultat

La commande complète exécute dix-sept suites avec au plus trois tâches simultanées. Elle renvoie une erreur si une seule suite échoue. Pour isoler une anomalie, relancer la commande concernée.

| Commande | Contrôle |
| --- | --- |
| `npm test` | Tests Node et scénario Leaflet |
| `python tests/v4/replay.py` | Dimensions de la carte, rotation, zoom et mode agrandi |
| `python tests/v4/test_site.py` | Liste de publication, fichiers inattendus, références interdites et dimensions PNG |
| `python tests/v4/desk.py` | Accueil, choix et persistance du thème, paramètres, filtres, rangs et exports sur quatre largeurs |
| `RALLY_100=1 python tests/v4/browser.py` | 30, 50 et 100 concurrents, respectivement 20, 34 et 68 classés dans la simulation mixte |
| `RALLY_200=1 python tests/v4/verify.py` | Validation étendue à 200 pilotes et 134 classés. Voir les [mesures](V42.md). |
| `python tests/v4/offline.py` | Installation sous un sous-répertoire, reprise après fermeture et reconnexion |
| `python tests/v4/layers.py` | Indépendance entre affichage et surveillance du parcours |
| `python tests/v4/reconnect.py` | Réponses Telegram simulées, coupure, incidents et persistance |
| `python tests/v4/alerts.py` | Arrêt puis perte de signal, confirmation hors trace, incidents, choix du mode d’accès et assistant |
| `python tests/v4/open.py` | Ouverture, création et rechargement d’un rallye avec ou sans bot |
| `python tests/v4/update.py` | Annonce, report et installation d’une nouvelle version, avec un ou deux onglets, et page de secours |
| `python tests/v4/tabs.py` | Mode d’accès Telegram choisi dans un onglet et repris dans l’autre |
| `python tests/v4/relay.py` | Relais administrateur : activation, copies, messages, panne et silence sans configuration |
| `python tests/v4/telegram.py` | Invitations à usage unique, filtrage, groupe, conflit webhook et rechargement sur deux largeurs |
| `python tests/v4/pdf.py` | Texte, pagination et limites de page A4 |
| `python tests/v4/preview.py` | Lancement du serveur de préproduction et simulation sur le paquet public |
| `python tests/v4/worker.py` | Comparaison Worker/local, remplacement, annulation et 864 000 positions synthétiques |

Les tests automatiques ne contactent pas un bot réel. Un test local vert et une exécution GitHub Actions réussie sont deux vérifications distinctes.

## Schéma OpenRally

Utiliser une copie identifiée du [schéma officiel cross-country](https://github.com/openrally/openrally/blob/master/cross-country/openrally.xsd) en version 1.0.3. Archiver sa révision avec la recette. Ce contrôle séparé exige le fichier XSD et ne fait pas partie des dix-sept suites.

```sh
python tests/v4/test_xsd.py openrally.xsd
python tests/v4/check_xsd.py openrally.xsd tests/v4/reference.gpx
```

Le contrôle porte sur les extensions reconnues directement sous extensions. Il ne valide pas toute la structure GPX, le parcours physique ou la pertinence du règlement.

## Recette terrain avant mise en production

Conserver le commit, le modèle de téléphone, le navigateur, les seuils et le règlement de chaque essai. Utiliser une épreuve de test et anonymiser les résultats avant partage.

| Essai | Preuve attendue |
| --- | --- |
| Export Rally Navigator réel | Nombre, ordre, rôles, rayons et unités rapprochés du roadbook source |
| Téléphone verrouillé puis perte de 4G | Heures d’observation et de réception, trous éventuels, conduite de reprise |
| Passage chronométré indépendant | Comparaison DSS/ASS et zones, avec tolérance décidée par l’organisation |
| Alerte puis reconnexion | Chronologie complète, retour à la normale et décision opérateur |
| Restauration sur second poste | Identités et scores identiques à barème égal, absence du jeton |
| Retour arrière | Ouverture de la version de repli sur origine isolée et récupération de son archive |

Documenter chaque différence inexpliquée avant homologation. Une simulation ne remplace aucun de ces essais.
