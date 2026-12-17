# Supabase — environnement TEST uniquement

Ces migrations reproduisent la base neuve de développement. Elles correspondent aux migrations enregistrées sur le projet TEST ; ne pas les rejouer sur le projet de production existant. Une migration de mise à niveau dédiée devra être préparée et validée avant la mise en production.

La première migration crée les tables et fonctions dans un projet neuf, sans copier les comptes ni les données de production. La seconde réduit les lectures administrateur aux statistiques et ajoute le journal privé des changements de statut.

Tests locaux : `node tests/sync.test.cjs` puis `node tests/admin.test.cjs`. Le script `tests/admin_database_test.sql` est destiné uniquement à la base TEST isolée ; il crée des identités fictives dans une sous-transaction annulée et vérifie les permissions. Il ne crée pas de comptes utilisables pour se connecter.

Ne jamais committer de données applicatives réelles, de sauvegardes, de clés privées ou de jetons d'authentification.
