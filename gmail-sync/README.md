# Flotte Gérance PRO – surveillance Gmail TEST

État : serveur Supabase TEST déployé ; installation Google à effectuer avant activation.
Aucun code ne contient de clé secrète. Ne jamais placer le token d'ingestion dans GitHub, le HTML de l'application ou un message. La configuration de déploiement (propriétaire TEST et empreinte du token) est distincte du dépôt.

1. Créer un projet Apps Script privé dans le compte Gmail concerné. Dans les paramètres, afficher appsscript.json, le remplacer par le manifeste fourni. Ajouter Parser.gs et Code.gs. Activer le service avancé Gmail v1 si nécessaire.
2. Ajouter la propriété de script FLOTTE_TOKEN avec le token fourni de façon sécurisée au moment de la configuration. Ne pas partager le projet.
3. Exécuter setupFlotte et examiner les permissions. Gmail est en lecture seule, autorisation HTTP sortante et planification requises. Démarrage à la date d'installation (pas de reprise historique sans validation). Exécution toutes les minutes selon les quotas Google.
4. Contrôler FLOTTE_LAST_OK après plusieurs passages, la table mail_sync_health et la file booking_inbox. stopFlotte supprime le déclencheur du script.
5. Les confirmations/annulations avec référence numérique vont dans la file existante (validation manuelle). Le journal mail_sync_events conserve aussi les changements, fins, ajustements et virements. Aucun montant ne rejoint automatiquement les revenus encaissés ; leur présentation et rapprochement financier restent à construire. Les données ambiguës restent nulles. Les formats inconnus ne sont pas importés.
6. Ne pas désactiver la vérification horaire existante avant essai réel du nouveau flux. Conserver Ginette : aucune interaction avec les calendriers Turo/Getaround.
7. Le test serveur a refusé une requête sans jeton (401), accepté un ping authentifié (200), rejeté une propriété inattendue (400) et traité deux fois un événement fictif en ne conservant qu'une ligne.
