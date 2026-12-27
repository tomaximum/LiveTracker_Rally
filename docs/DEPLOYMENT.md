# Construire et publier Rally Control

## Lancer la RC1 sur un poste d’essai

Extraire l’archive dans un dossier de confiance. Sur Mac, ouvrir `Lancer-Rally-Control.command` ou lancer `python3 scripts/preview.py` depuis la racine. Le lanceur utilise Python 3 et sips ou ImageMagick. Il crée un paquet temporaire, ouvre le navigateur sur 127.0.0.1 au port 8758 et attend Ctrl+C. Ce serveur ne reçoit pas de connexions distantes.

En cas de port occupé, essayer `python3 scripts/preview.py --port 8759`. Un autre port correspond à une autre origine et à un autre stockage. Pour retrouver les données, conserver le même navigateur et le même port. La fermeture du serveur supprime le paquet temporaire, sans effacer le stockage du navigateur.

## Construire une préproduction locale

Installer Python 3.12 et ImageMagick ou utiliser sips sur Mac. Depuis une copie de confiance de la révision retenue, choisir un dossier de sortie neuf. Le script refuse un dossier existant et interrompt la construction en cas de fichier requis absent, de lien symbolique ou de marqueur interdit. Ne pas réutiliser un dossier partiellement produit.

```sh
python3 scripts/build_site.py _site
python3 -m http.server 8081 --bind 127.0.0.1 --directory _site
```

Ouvrir [la préproduction locale](http://127.0.0.1:8081/). Utiliser un profil de test. Vérifier le numéro de version et la préparation du cache. Les 32 fichiers du paquet comprennent l’application, les styles, le manifeste, les icônes normalisées, le service worker et LICENSE. Les tests, archives, dépendances de développement et fichiers de secrets en sont exclus.

## Workflow de la branche V4

| Déclencheur | Résultat prévu après réussite des tests |
| --- | --- |
| Envoi sur feature/** ou testing | Paquet rally-preview associé au commit, conservé sept jours |
| Demande de fusion vers master ou testing | Vérification et paquet sans déploiement Pages |
| Déclenchement manuel | Vérification et paquet, y compris depuis master |
| Envoi sur master | Déploiement du paquet vérifié dans l’environnement github-pages |

Le paquet de préproduction est téléchargeable dans GitHub Actions. Il ne fournit pas automatiquement de domaine public. Extraire l’archive et servir le dossier contenant index.html sur un port ou un domaine séparé. Pour un téléphone distant, prévoir un hébergement HTTPS isolé. Ne jamais servir le dépôt complet sur un réseau public.

## Première adoption

Les branches non migrées conservent leur propre workflow. Vérifier celui du commit à livrer avant de pousser sur testing ou master. Contrôler les anciennes publications et suivre [la procédure de retrait des secrets](../SECURITY.md). Vérifier que Pages est configuré pour GitHub Actions et que les règles de l’environnement autorisent uniquement la production attendue.

Exiger la réussite du job verify sur la révision exacte et examiner l’artefact de préproduction. Effectuer la [recette terrain](TESTING.md). Sauvegarder le rallye et le barème sur le poste de course. Conserver un paquet de repli déjà vérifié, sans réintroduire l’ancien mécanisme de secrets.

## Après publication et repli

Vérifier la révision Pages, fermer les anciens onglets, rouvrir le site et contrôler la version ainsi que le cache. Restaurer une copie d’essai, recalculer puis tester la réouverture hors ligne. Ne pas effacer le stockage du poste de référence.

En cas d’écart, suspendre l’usage officiel. Conserver l’archive de diagnostic. Sur une origine séparée, rouvrir le paquet de repli avec l’archive qu’il sait lire. Pour corriger la production, préparer une révision de retour contrôlée, conserver le workflow sécurisé et repasser la recette. Ne pas réactiver un ancien workflow qui injecte des secrets.
