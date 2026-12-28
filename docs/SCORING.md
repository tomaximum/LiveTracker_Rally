# Règles de calcul · 4.2

Ce document décrit les conventions du logiciel. Le règlement particulier de l’épreuve doit confirmer leur emploi. Les sanctions citées sont des exemples, pas un barème fédéral.

## Traces admises

- Une trace pilote doit avoir au moins deux points GPS valides et des heures strictement croissantes dans chaque segment. Les dates impossibles ou dupliquées sont refusées. Une heure sans fuseau dépend du poste. Utiliser UTC ou un décalage explicite. Importer une trace limitée à l’étape.
- Un nouveau segment GPX ou un intervalle strictement supérieur au seuil réglé place le pilote dans « À vérifier ». Zéro désactive uniquement le seuil temporel. Aucune interpolation ne franchit la rupture.
- Si l’heure recule ou se répète au début d’un nouveau segment, la trace est conservée dans son ordre d’enregistrement, sans temps, score ni replay. Examiner les relevés avant et après la rupture, puis importer une trace de référence vérifiée pour classer le pilote.

## Validation des contrôles

L’entrée dans le cercle de validation est interpolée sur le segment GPS, à vitesse constante, puis arrondie à la milliseconde. Le rayon de validation est `clear`. Le rayon d’ouverture `open` seul déclenche un avertissement et un rayon de secours de 90 m. Sans les deux, le point est ignoré pour le score.

Le réglage **Ordre de validation des waypoints** concerne les points de navigation (WPM, WPE, WPV, WPS, WPN, WPC, WPP, CP).

| Mode | Règle |
| --- | --- |
| Normal | Chaque point est validé à son premier passage, dans n’importe quel ordre, y compris avant le DSS ou après l’ASS |
| Séquentiel | Seul le prochain point visible est attendu. Un point manqué bloque les suivants, sauf accord |

- **Accord du pilote** (séquentiel). Dans les paramètres du classement, saisir le pilote, le point, l’heure UTC, le directeur et le motif. L’accord débloque la suite sans supprimer la pénalité du point. Un retour ultérieur sur ce point annule sa pénalité sans déplacer le prochain point attendu. À égalité de temps, la position est traitée avant l’accord.
- **Un accord sans effet place le pilote dans « À vérifier ».** Le retirer s’il n’est pas nécessaire, puis recalculer.
- **Points absents du roadbook pilote.** Un point masqué reste contrôlé sans bloquer la navigation.

Les contrôles DSS, ASS, DZ, FZ, DN, FN, DT et FT restent toujours dans l’ordre du roadbook, indépendamment de ce réglage. Un contrôle de spéciale ou de zone manquant place le pilote dans « À vérifier ». Le logiciel ne prononce jamais de disqualification.

### Cercles qui se chevauchent

| Situation | Traitement |
| --- | --- |
| Le pilote a déjà atteint le contrôle quand celui-ci devient attendu, par exemple une grande ASS qui englobe la FZ précédente | Validé à l’instant du contrôle précédent |
| Un DSS englobe l’ASS précédente | Validé au retour dans le cercle après la liaison. Sans retour, validé à l’instant de l’ASS |
| Départ et arrivée d’une même spéciale voisins | L’arrivée exige de quitter les deux cercles, puis de revenir |
| La fin d’une zone est atteinte avant son propre début | Pilote dans « À vérifier ». La durée de la zone n’a pas de sens |

**Contrôle GPX** signale les zones DZ–FZ, DN–FN et DT–FT dont les deux cercles se touchent. Corriger ces rayons avant l’épreuve.

## Temps et score

Le temps brut additionne les durées DSS–ASS complètes. Les liaisons sont exclues. Sans DSS, le moteur utilise la durée totale de la trace. Les durées DN–FN et DT–FT achevées dans une spéciale sont déduites. Le temps net est le brut moins ces durées.

| Mode | Score croissant |
| --- | --- |
| Scratch | Net + pénalités |
| Régularité | Écart à la référence × coefficient d’avance ou de retard + pénalités |
| Précision | Net + pénalités, incluant la durée hors couloir × coefficient |

- **Régularité.** Par défaut, l’avance coûte 0 et le retard 1 par seconde. La référence automatique va du premier au dernier instant du roadbook continu, sans déduire ses zones. Si le temps cible représente le net des spéciales, le saisir manuellement.
- **Précision.** Le hors couloir est mesuré pendant les spéciales ou, sans DSS, entre le premier et le dernier contrôle validés.
- **Temps maximum.** Son dépassement déclenche une vérification. Aucun temps forfaitaire n’est attribué automatiquement.
- **Arrondis.** Les durées sont calculées en millisecondes. Chaque pénalité est arrondie à la seconde avant addition.
- **Ex æquo.** Deux scores identiques partagent le rang (1, 1, 3).

## Vitesses

La limite DZ prévaut sur celle de la zone horaire, qui prévaut sur la limite générale ou de catégorie. Les limites ne se cumulent pas. La limite générale s’applique aussi hors spéciale. Le champ catégorie vaut pour tout le groupe calculé. La vitesse est obligatoire au début de chaque zone DZ, DN et DT.

**Début de la limite DZ.** À l’entrée du cercle, ou à sa sortie pour laisser la place au freinage. Les anciens règlements utilisent l’entrée.

| Barème | Calcul |
| --- | --- |
| Personnel | Excès en km/h × durée en secondes × coefficient. Vitesse moyenne de chaque intervalle GPS |
| Temps gagné | Temps gagné par rapport à la limite × multiplicateur × coefficient, arrondi à l’inférieur par excès continu |

- **Personnel.** À 72 km/h pendant 5 s sous une limite de 30 km/h, coefficient 1, le coût est de 210 s. Si la fin de zone n’est pas validée, la limite tient jusqu’au premier contrôle validé situé au-delà dans le roadbook.
- **Temps gagné.** Les multiplicateurs sont 10, 20, 40 et 80 au-delà de 0, 5, 10 et 15 km/h d’excès moyen. Un point isolé ne suffit pas. Une sortie de zone validée est exigée. Les vitesses TerraPirata (km/h) ont priorité sur les vitesses GPX (m/s). Sans mesure, la vitesse est estimée sur l’intervalle précédent, ce qui ne garantit pas la parité avec un appareil enregistrant la vitesse instantanée.

**Copier le barème RDS** préremplit les pénalités de contrôle, les coefficients de zone, la régularité, le temps gagné avec un coefficient de 10 et la limite DZ à la sortie du cercle. C’est un point de départ à relire selon le règlement de l’épreuve.

## Neutralisation et transfert

Une DN utilise `neutralization`, puis à défaut la durée autorisée. Une DT utilise la durée autorisée. Une durée absente ou nulle ne génère pas de pénalité horaire. Chaque type dispose de sa tolérance, de ses coefficients d’avance et de retard et d’un plafond facultatif par traversée. Un champ de plafond vide ne plafonne rien.

Pour 10 min imposées, 60 s de tolérance, une avance × 5 et un retard × 1 :

| Sortie | Historique | Stricte |
| --- | ---: | ---: |
| 09:59,999 | 0 s | 5 s |
| 10:00,000 | 0 s | 0 s |
| 10:59,999 | 0 s | 0 s |
| 11:00,000 | 0 s | 1 s |
| 11:01,000 | 1 s | 2 s |

La fenêtre historique arrondit l’écart hors tolérance à la seconde. En fenêtre stricte, toute seconde entamée est due et la tolérance est exclue à sa borne. Avec une tolérance nulle, la durée exacte reste gratuite. Les anciens règlements gardent la fenêtre historique.

Le plafond de pénalités de l’étape s’applique après les plafonds de zone. Le détail affiche le total avant plafonnement.

## Exemple de rapprochement

Deux spéciales de 1 800 et 1 200 s donnent 3 000 s de brut. Une neutralisation de 600 s et un transfert de 300 s valides donnent 2 100 s net. Ajouter 90 s pour un contrôle manqué et les 210 s de survitesse de l’exemple.

- Scratch = 2 400 s, soit 40 min.
- Régularité avec cible de 2 000 s et retard × 1 = 400 s.
- Précision avec 8 s hors couloir au coefficient 2 = 2 416 s.

Contrôler les valeurs dans **Scores et écarts**, **Passages aux WP** et **Pénalités**, puis comparer les calculs du journal avant de publier.

## Passer de la 4.1 à la 4.2

Le même rallye peut donner un résultat différent. Comparer les deux versions avant publication, en particulier sur ces points.

- L’ordre des waypoints doit être choisi. Un ancien règlement sans ordre bloque le calcul jusqu’à ce choix.
- En mode Normal, un point franchi hors de l’ordre du roadbook est désormais validé. La 4.1 le comptait manqué.
- Un contrôle déjà atteint à cause de cercles qui se chevauchent est validé. La 4.1 le comptait manquant et plaçait le pilote dans « À vérifier ».
- Une spéciale en boucle dont le départ et l’arrivée sont voisins, sans être au même point, exige un vrai retour. La 4.1 pouvait enregistrer une spéciale de quelques secondes.
- Une vitesse absente au début d’une DN ou d’une DT bloque le calcul, comme pour une DZ.
