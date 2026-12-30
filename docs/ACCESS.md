# Contrôle de l’accès · proposition

## Situation actuelle

L’interface publiée sur GitHub Pages reste accessible à toute personne disposant de son adresse. Les rallyes et le jeton du poste restent dans le navigateur concerné. Ouvrir la même adresse sur un autre ordinateur ne donne pas accès à ces données. La version actuelle ne journalise pas les ouvertures à distance. Le filtrage Telegram concerne les positions de pilotes, pas l’accès au logiciel.

## Choix pour la direction de course

- **Accès privé recommandé.** Héberger le poste sur une origine protégée par une passerelle d’identité, par exemple Cloudflare Access. Autoriser uniquement le compte de l’organisateur, puis ajouter les personnes nommément invitées. Utiliser un fournisseur d’identité avec second facteur. Vérifier que l’origine directe, les anciennes adresses et les versions de prévisualisation ne contournent pas la passerelle.
- **Accès sur demande.** Offrir une page publique limitée à la demande d’accès. Une approbation explicite ouvre un rôle pour une durée et un rallye déterminés. Le serveur vérifie chaque demande de données. Le bouton de révocation doit agir sur les sessions actives.
- **Information seule.** Journaliser côté serveur les connexions acceptées et refusées. Alerter le propriétaire pour un nouveau compte, un nouvel appareil ou un accès sensible. Grouper les refus répétitifs. Cette option ne bloque personne à elle seule.

Pour la V5, dissocier propriétaire, opérateur, lecteur et pilote. Désactiver l’inscription libre. Un opérateur autorisé sur A ne peut ni lire ni exporter B. Un pilote peut transmettre sa propre trace et consulter ses propres informations. Aucun droit sur les autres pilotes ou les paramètres du bot.

Limiter les journaux à l’heure, l’identité, l’action, l’épreuve et le résultat. Prévoir un délai de conservation, l’information des utilisateurs et une procédure de récupération du compte administrateur. Ne pas enregistrer les jetons, liens d’invitation ni coordonnées GPS dans les journaux d’accès.

## Bascule à prévoir après décision

1. Sauvegarder chaque rallye et tester la restauration sur une origine séparée. Le navigateur ne partage pas automatiquement son stockage avec une nouvelle adresse. Reconfigurer le bot à part.
2. Valider une connexion autorisée, une adresse refusée, un lien expiré, une révocation et une tentative d’ouverture sans session. Tester la perte de réseau pendant une épreuve. Définir la durée d’accès hors ligne avant d’en dépendre sur le terrain.
3. Vérifier l’alerte administrateur et la récupération de compte. Prévoir une solution locale de secours protégée sur le poste de course.
4. Retirer la publication publique après validation explicite. Contrôler les anciennes copies en cache sur les appareils gérés. Une copie déjà téléchargée et utilisable hors ligne ne peut être révoquée ou auditée à distance de façon garantie.

Le contrôle du service hébergé ne donne pas le contrôle des copies du code déjà distribuées sous MIT ou GPL, jusqu’à la version 4.3.5. Conserver les mentions applicables. Examiner séparément le périmètre et les licences du futur client mobile.

## Références

- [Accès Cloudflare](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Authentification Supabase](https://supabase.com/docs/guides/auth/general-configuration)
- [Contrôles par ligne de données](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Licence du dépôt](../LICENSE)
