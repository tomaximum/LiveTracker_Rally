# Guide utilisateur · Rally Control V4

## Avant le premier départ

Utiliser un profil de navigateur dédié sur le poste de course. Ouvrir le site en HTTPS ou en local, vérifier la version affichée et ouvrir **Mes rallyes**. Créer une épreuve avec un nom et une date distinctifs. Le rallye actif apparaît dans le bandeau. Sur téléphone, le bouton de menu donne accès aux onglets.

Pour une répétition, choisir **Simulation indépendante**. Le parcours fictif propose jusqu’à 100 pilotes. Le scénario mélangé alterne passage normal, vitesse élevée, arrêt, écart, coupure et abandon. Le bandeau SIMULATION confirme que la collecte est désactivée.

## Calculer à partir de GPX

1. Choisir **Classement et replay**. Avec un bot déjà configuré, accéder à cet onglet depuis le menu.
2. Sélectionner **Roadbook** et ouvrir la référence GPX. Vérifier le nombre de contrôles, leur ordre, les rayons et les zones dans **Contrôle GPX**. Conserver le rapport TXT avec les fichiers d’origine.
3. Sélectionner **Traces pilotes** et ajouter un GPX horodaté par concurrent. En cas de doublon, comparer les horaires et le nombre de points avant de sélectionner un remplacement. Vérifier les fichiers refusés.
4. Si les positions proviennent du PC course, utiliser **Copier depuis le suivi direct**. Choisir l’intervalle et les pilotes. La copie est figée à cet instant. Une nouvelle position reçue en direct ne modifie pas un calcul passé.
5. Ouvrir **Calculer**. Vérifier le nom, la date, le mode, les seuils GPS, les pénalités par contrôle et la fenêtre de sortie. Pour réutiliser un barème, importer le TXT, lire les différences et appliquer les modifications. Conserver une copie du règlement utilisé.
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

[Suivi en direct](RACE_CONTROL.md) · [Calculs](SCORING.md) · [Dépannage](TROUBLESHOOTING.md)
