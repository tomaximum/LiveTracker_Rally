# Règles du moteur sportif · 4.0.0

Ce document décrit les conventions du logiciel. Le règlement particulier de l’épreuve doit confirmer leur emploi. Les sanctions indiquées dans les exemples ne constituent pas un barème fédéral.

## Admission et contrôles

- Une trace pilote doit avoir au moins deux points GPS valides et des heures strictement croissantes. Les dates impossibles ou dupliquées sont refusées. Une heure sans fuseau dépend du poste. Utiliser UTC ou un décalage explicite.
- Chaque contrôle est recherché dans l’ordre du roadbook. La première entrée détectée dans le cercle de validation est interpolée sur le segment GPS, à vitesse constante, puis arrondie à la milliseconde. Une position déjà dans le cercle au premier relevé peut valider le départ. Un départ et une arrivée au même centre exigent une sortie puis un retour.
- Le rayon de validation est `clear`. Le rayon d’ouverture `open` seul déclenche un avertissement et un rayon de secours de 90 m. Sans les deux, le point est ignoré pour le score. Contrôler les avertissements avant toute publication.
- Une rupture de segment GPX ou un intervalle strictement supérieur au seuil réglé déclenche une vérification. Zéro désactive uniquement le seuil temporel. Aucune interpolation ne franchit la rupture.
- Un contrôle ordinaire manqué coûte son barème. Une limite de spéciale ou de zone manquante exclut aussi le pilote du classement automatique. Les observations restent consultables. Le logiciel ne prononce pas automatiquement une disqualification.

## Temps et pénalités

Le temps brut additionne les durées DSS–ASS complètes. Les liaisons intermédiaires sont exclues. Sans DSS, le moteur utilise la durée totale de la trace. Les durées de DN–FN et DT–FT achevées dans une spéciale sont déduites de cette spéciale. Une paire incomplète ne peut se terminer sur la suivante.

Le temps net est le brut moins les durées déduites. Les calculs temporels utilisent les millisecondes entières. Chaque pénalité de parcours est arrondie individuellement à la seconde avant addition.

| Mode | Score croissant |
| --- | --- |
| Scratch | Net + pénalités |
| Régularité | max(0, net − référence) + pénalités |
| Précision | Net + pénalités, incluant la durée hors couloir × coefficient |

En régularité, la référence automatique correspond au premier et au dernier instant du roadbook continu, sans déduction de ses zones. Si le temps cible représente uniquement le net des spéciales, saisir la référence manuellement. Un gain de temps sur cette référence ne crée pas de bonus.

En précision, le couloir suit les segments du roadbook. Les intervalles hors couloir sont mesurés pendant les spéciales ou, sans DSS, entre le premier et le dernier contrôle validés. Un tronçon sans tracé de référence ne doit pas être inventé à partir des seuls waypoints.

## Vitesses

La vitesse moyenne de chaque intervalle provient de la distance GPS et du temps. Le moteur découpe l’intervalle à chaque franchissement. La limite DZ prévaut sur celle de la zone horaire, qui prévaut sur la limite générale. La FZ met fin à la DZ. Si la limite générale est activée, elle s’applique aussi hors spéciale. Elle n’est pas cumulée avec la limite locale.

Pénalité brute = excès en km/h × durée en secondes × coefficient. Une survitesse continue avec une limite inchangée garde un seul arrondi. Les origines des limites apparaissent dans le détail. À 72 km/h pendant 5 s sous limite de 30 km/h, coefficient 1, le coût est de 210 s.

## Neutralisation et transfert

Le lecteur convertit `neutralization` de secondes en minutes. L’attribut `timecontrol.allowed` est en minutes. Une DN privilégie la neutralisation, puis la durée autorisée. Une DT utilise la durée autorisée. Les deux partagent tolérance et coefficient d’avance. Une durée absente ou nulle ne génère pas de pénalité horaire.

Pour 10 min imposées, 60 s de tolérance et une avance multipliée par 5, les pénalités sont les suivantes.

| Sortie | Historique | Stricte |
| --- | ---: | ---: |
| 09:59,999 | 0 s | 5 s |
| 10:00,000 | 0 s | 0 s |
| 10:59,999 | 0 s | 0 s |
| 11:00,000 | 0 s | 1 s |
| 11:01,000 | 1 s | 2 s |

L’historique arrondit l’écart hors tolérance à la seconde. En mode strict, toute seconde d’avance entamée compte. Avec tolérance positive, le retard commence à la borne exclue. Avec tolérance nulle, la cible exacte reste admise. Une seconde entamée au-delà coûte une seconde.

## Exemple de rapprochement

Deux spéciales de 1 800 et 1 200 s donnent 3 000 s de brut. Une neutralisation de 600 s et un transfert de 300 s valides donnent 2 100 s net. Ajouter 90 s pour un contrôle manqué et les 210 s de survitesse de l’exemple.

- Scratch = 2 400 s, soit 40 min.
- Régularité avec cible de 2 000 s = 400 s.
- Précision avec 8 s hors couloir au coefficient 2 = 2 416 s.

Deux scores identiques partagent le rang (1, 1, 3). L’ordre d’affichage des ex æquo suit l’import. Vérifier les valeurs dans **Scores et écarts**, **Passages aux WP** et **Pénalités**. Comparer les deux calculs du journal avant de publier.

## Ordre des waypoints

Dans le règlement, **Normal** valide chaque point au premier passage. **Séquentiel** attend le prochain point visible. Un contrôle manqué bloque les suivants sauf accord du pilote. Dans « Accords du pilote », choisir le pilote et le numéro du point, saisir la date et l’heure UTC, le directeur et le motif. Vérifier la liste puis lancer le calcul. Un accord sans effet est signalé pour vérification.

À égalité de temps la position est traitée avant l’accord. Être dans le cercle suivant à son activation suffit. Le retour sur un point passé annule sa pénalité jusqu’au dernier échantillon de l’étape, sans déplacer le prochain contrôle attendu. Les contrôles de temps et de zone restent indépendants de ce blocage. Les coupures GPS ne sont pas interpolées. Importer une trace limitée à l’étape.

## Transferts et neutralisations

Les nouveaux réglages utilisent une fenêtre stricte. La tolérance est exclue à sa borne supérieure. Une seconde commencée est due. La durée exacte reste gratuite, même avec une tolérance nulle. Chaque type dispose de sa tolérance, de ses coefficients et d’un plafond facultatif par traversée. Une valeur vide ne plafonne rien. Les anciens barèmes gardent leur fenêtre et leurs taux.

La vitesse est obligatoire au début de chaque zone. Une fin non validée maintient la limite jusqu’au premier contrôle validé situé au-delà de cette fin dans le roadbook. Le modèle temps gagné exige une sortie effective. Le traitement du temps des paires incomplètes et des coupures reste inchangé.

## Barèmes d’étape et de catégorie

« Copier le barème RDS » initialise les pénalités des contrôles, les coefficients de zone, la régularité et le mode de survitesse. Modifier la copie selon le règlement de l’épreuve. La copie initialise le coefficient à 10 et la limite DZ à la sortie du cercle. Vérifier ces valeurs pour chaque événement. Les barèmes inconnus, par relevés ou sans multiplication par l’excès sont refusés. Le temps gagné utilise la longueur du segment, la moyenne arithmétique des vitesses des points et les multiplicateurs 10, 20, 40 et 80 au-delà de 0, 5, 10 et 15 km/h. Un point isolé ne suffit pas. Arrondi inférieur par segment. Les vitesses TerraPirata en km/h ont priorité sur les vitesses GPX en m/s. Sans mesure explicite, le moteur estime la vitesse sur l’intervalle précédent. Cette approximation ne garantit pas la parité avec un appareil enregistrant la vitesse instantanée.

Le champ catégorie du formulaire vaut pour le groupe calculé. Une limite de zone est prioritaire. Pour un nouveau règlement, le freinage reste possible jusqu’à la sortie du cercle DZ. Les anciens fichiers utilisent l’entrée. Le plafond de parcours est appliqué après les plafonds de zone. Le détail indique le total avant plafonnement. Le temps maximal déclenche une vérification, sans attribution automatique de temps. La pénalité forfaitaire d’un non-partant est une décision distincte. La régularité applique séparément les coefficients d’avance et de retard à l’écart de temps.

### Horloge du téléphone

Si l’heure recule ou se répète au début d’un nouveau segment GPX, RaceControl conserve la trace brute dans son ordre d’enregistrement. Le pilote reste hors classement automatique. Dans « Hors classement », examiner les relevés avant et après la rupture. La localisation utilise le numéro du point. Aucun temps ni replay synchronisé n’est produit pour cette trace. Les heures inversées dans un même segment restent refusées. Pour classer le pilote, importer une trace de référence vérifiée.
