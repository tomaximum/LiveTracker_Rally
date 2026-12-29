# Bot admin et copies Google Drive

Ce relais facultatif prévient votre bot Telegram admin et copie les fichiers de course dans votre Google Drive. Il est distinct du bot tracker, qui reçoit les positions et envoie les alertes pilotes.

Un script Google privé garde le jeton du bot. Rally Live Tracker ne connaît que l'adresse de ce script. Elle se règle une fois sur GitHub pour tous les navigateurs, ou sur un seul appareil dans Paramètres. Elle n'est pas incluse dans les sauvegardes.

## Ce qui est transmis

| Action | Bot admin | Google Drive |
|---|---|---|
| Démarrage de l'application | Version et nom du rallye | Ligne de statistiques si une feuille est configurée |
| Roadbook chargé dans le suivi | Nom du fichier | `LiveTracking/Roadbook` |
| Roadbook ou traces importés dans le classement | Nom du roadbook ou bilan de l'import | Rien à ce stade |
| Calcul du classement | – | Roadbook et traces dans `Ranking/<épreuve>` |
| Export CSV ou PDF du classement, des spéciales et des fiches | – | `Ranking/<épreuve>` |
| Export des traces en direct | – | `LiveTracking/Traces LiveTracker` |

Un fichier identique n'est pas copié deux fois. Un fichier modifié est ajouté avec la mention « MAJ » et l'heure. Les simulations, les sauvegardes JSON et les CSV de contrôle détaillés ne sont pas transmis.

## Installation

1. Dans Telegram, ouvrir **@BotFather**, envoyer `/revoke` et choisir le bot admin. Noter le nouveau jeton. L'ancien a été publié avec la V3. Envoyer ensuite `/start` au bot admin depuis le compte qui recevra les messages.
2. Dans Google Drive, créer ou choisir le dossier de destination. Son identifiant est la fin de son adresse, après `/folders/`.
3. Sur [script.google.com](https://script.google.com), ouvrir le projet existant ou en créer un, puis remplacer son contenu par celui de [`admin_relay.gs`](../scripts/admin_relay.gs).
4. Dans **Paramètres du projet → Propriétés du script**, ajouter :
   - `BOT_TOKEN` : nouveau jeton du bot admin ;
   - `CHAT_ID` : identifiant de la conversation qui reçoit les messages ;
   - `FOLDER_ID` : identifiant du dossier Drive ;
   - `SHEET_ID` : identifiant d'une feuille Google, facultatif, pour les statistiques.
5. Dans l'éditeur, choisir la fonction `installer`, cliquer sur **Exécuter** et accorder les autorisations. Le bot envoie un premier message.
6. Choisir **Déployer → Nouveau déploiement → Application Web**. Exécuter en tant que **Moi**, accès **Tout le monde**. Copier l'adresse qui se termine par `/exec`.
7. Choisir où régler l'adresse :
   - **Pour tous les navigateurs :** dans GitHub, **Settings → Secrets and variables → Actions → New repository secret**, nom `RELAY_URL`, valeur l'adresse en `/exec`. Relancer ensuite la dernière publication de `master` dans **Actions → Re-run all jobs**.
   - **Pour un seul appareil :** suivre l'étape 8.
8. Dans Rally Live Tracker, ouvrir **Paramètres → Confidentialité**, coller l'adresse et cliquer sur **Tester et activer**. Une adresse saisie ici remplace celle du site sur cet appareil.

Archiver ensuite l'ancien déploiement du script V3 : son adresse a été publiée.

## Limites

- L'adresse du script permet d'écrire dans le dossier et d'envoyer des messages par le bot. Réglée sur GitHub, elle est lisible dans la page publique, même si GitHub la range parmi les secrets : une personne malveillante peut envoyer de faux messages ou fichiers, mais pas lire le dossier ni obtenir le jeton. En cas d'abus, archiver le déploiement et en créer un nouveau.
- Sans réseau, le fichier reste sur l'appareil et l'application signale l'échec. Recalculer le classement ou refaire l'export pour renvoyer.
- Les traces sont des données personnelles. Informer les pilotes de cette copie et supprimer les fichiers devenus inutiles.
- Réglée sur GitHub, l'adresse s'applique à **tous les visiteurs du site**. Une ligne sur la page d'accueil les en informe et chacun peut choisir « Ne rien envoyer ».
