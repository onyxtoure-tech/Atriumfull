# Interface d'administration Atrium

Une seule page web, **sans installation ni build** (HTML + CSS + JavaScript). Réservée aux comptes ADMIN. Elle permet de :

- **Ajouter, modifier, supprimer des biens**, avec une photo (envoyée au serveur) ;
- **Inscrire des utilisateurs** : clients, propriétaires (avec le recto et le verso de leur pièce) et **administrateurs** ;
- **Vérifier les pièces d'identité** : l'administrateur compare le recto et le verso, puis valide ;
- **Valider ou rejeter les paiements** (caution, avance, loyers) : la validation génère le reçu.

```
interface-admin/
  app/        l'interface : index.html, style.css, app.js, config.js
  backend/    ce qu'il faut ajouter au projet Spring Boot (envoi de photos + premier administrateur)
  mock/       un faux backend pour essayer tout de suite, sans Spring ni MySQL
```

## Essayer tout de suite (sans backend)

Il faut seulement Node.js 20 ou plus récent.

```bash
node mock/mock-api.mjs
```

Ouvrez **http://localhost:8080/admin/** et connectez-vous avec `admin@immobilier.test` / `Passw0rd!`.
Les données et les photos sont en mémoire : tout repart de zéro au redémarrage du mock.
Autres comptes de test : `proprietaire@immobilier.test`, `client@immobilier.test`, `client2@immobilier.test` (même mot de passe).

## Avec le vrai backend Spring Boot

Le zip `gestion-immobiliere-v5` contient déjà tout (interface comprise) : démarrez-le et ouvrez **http://localhost:8080/admin/index.html**.
Si vous gardez votre projet actuel, faites ces trois choses :

1. **Backend.** Copiez le dossier `backend/src` dans votre projet `demo/` (il ajoute `FichierController`, `FichierService`, `UploadsConfig`, `AdminInitial` et `AdministrateurRequest`,
   et remplace `UtilisateurService`, `UtilisateurController`, `InscriptionRequest` (un commentaire), `DonneesDemo` (seul changement : `@Order(1)`) et le test `ParcoursLocationTest`). Ajoutez ensuite à `application.properties` les lignes de
   `backend/application.properties.a-ajouter`, et `uploads/` à votre `.gitignore`.
2. **Interface.** Copiez le contenu de `app/` dans `src/main/resources/static/admin/`.
3. Démarrez Spring Boot, puis ouvrez **http://localhost:8080/admin/index.html**.
   L'interface est servie par le même serveur que l'API : aucun réglage CORS.

Autre option : servir `app/` ailleurs (par exemple `python -m http.server 5500 --directory app`).
Il faut alors mettre l'adresse de l'API dans `app/config.js` et autoriser l'origine dans `application.properties` :
`app.cors.allowed-origins=http://localhost:3000,http://localhost:5500`.

## Comment créer des comptes

| Compte | Qui le crée | Comment |
|---|---|---|
| **Client** | lui-même, ou l'administrateur | page « Inscription » du site, ou ici : Utilisateurs → Inscrire un utilisateur → Client |
| **Propriétaire** | l'administrateur | ici : Utilisateurs → Inscrire un utilisateur → Propriétaire |
| **Administrateur** | un autre administrateur | ici : Utilisateurs → Inscrire un utilisateur → Administrateur (pas de pièce d'identité). Le **premier** est créé au démarrage du serveur par `AdminInitial` |

Le tout premier administrateur ne peut pas être créé par un autre : au démarrage, **s'il n'existe aucun ADMIN**, le serveur crée celui décrit dans `application.properties` :

```properties
app.admin.email=admin@immobilier.test
app.admin.password=Passw0rd!
```

Changez ces valeurs avant une vraie mise en ligne. Si votre base contient déjà des utilisateurs mais aucun ADMIN, ce compte est créé quand même ;
si elle contient déjà un ADMIN, rien ne change. Les administrateurs suivants se créent depuis cette interface (`POST /api/utilisateurs/administrateurs`).

**Attention :** un administrateur a tous les droits (biens, pièces, paiements, création d'autres administrateurs). Comme l'API n'a pas encore d'authentification,
cet endpoint est ouvert à quiconque connaît l'identifiant d'un administrateur : à protéger par JWT avant toute mise en ligne.

## Comment s'en servir

Un bien appartient toujours à un **propriétaire dont la pièce est vérifiée**. L'ordre normal est donc :

1. **Utilisateurs → Inscrire un utilisateur** : choisir « Propriétaire », remplir ses informations, ajouter le recto et le verso.
   Cochez « marquer comme vérifiée » si vous avez déjà contrôlé la pièce, sinon passez à l'étape 2.
2. **Utilisateurs → Vérifier la pièce** : comparez le recto et le verso avec le compte, puis validez.
   Le bouton reste grisé tant qu'il manque le type, le numéro, le recto ou le verso. Vous pouvez aussi ajouter ou remplacer un scan à ce moment-là.
3. **Biens → Ajouter un bien** : photo, titre, prix, propriétaire, etc.
4. **Paiements** : le client choisit un bien, génère son contrat et enregistre sa caution et son avance sur le site. Ils arrivent ici « À valider » :
   **Valider** génère le reçu (`REC-AAAA-NNNNNN`), **Rejeter** refuse le paiement. Quand le contrat est signé et que la caution et l'avance sont validées,
   la location devient active et le bien passe à « Loué ». Un compteur sur l'onglet indique combien de paiements attendent.

Les clients peuvent aussi s'inscrire seuls depuis le site Next.js : leurs pièces apparaissent alors dans la liste « Pièces à vérifier ».
Modifier un scan ou le numéro d'une pièce déjà vérifiée **annule** la vérification (règle du backend) : l'interface vous prévient.

## Limites à connaître

- **Une seule photo par bien.** La base n'a qu'un champ `image` par bien. Plusieurs photos demanderaient une table `bien_image` (prochaine étape possible).
- **Les scans de pièces d'identité sont accessibles par leur lien.** Ils sont rangés dans le même dossier public `/uploads/` que les photos
  (noms aléatoires, impossibles à deviner, mais **non protégés**). C'est acceptable pour des données de démonstration, pas pour de vraies pièces d'identité :
  il faudra les servir derrière une authentification (Spring Security + JWT) avant la mise en production.
- **Pas de sécurité réelle.** Comme le reste du backend, aucune authentification : l'interface envoie l'identifiant de l'administrateur
  avec chaque action (valider un paiement, vérifier une pièce, créer un administrateur…), et n'importe qui peut appeler l'API directement. La connexion de cette page ne fait que de la navigation.
- **Liste des paiements.** L'API les donne location par location : l'interface appelle donc `GET /api/locations` puis `GET /api/locations/{id}/paiements` pour chacune.
  C'est très bien pour un projet de stage ; avec des milliers de locations, il faudra un endpoint `GET /api/paiements` paginé côté backend.
- **Images :** jpg, png, webp ou gif, 5 Mo maximum. L'URL enregistrée est complète (`http://localhost:8080/uploads/…`) : si le serveur change d'adresse,
  il faudra corriger ces URL. Si une inscription échoue après l'envoi des images, ces images restent dans `uploads/` (sans conséquence).
- **État de vérification.** La page a été testée dans un navigateur (Chromium) contre le mock : biens avec photo, inscription de clients et de propriétaires,
  vérification des pièces, validation et rejet des paiements, création d'administrateurs, affichage mobile. Le mock reproduit les règles du backend, mais **le code Java n'a pas été exécuté**
  avec Spring Boot ni Maven dans cet environnement : `FichierService`, `FichierController`, `UploadsConfig`, `AdminInitial` et `creerAdministrateur` ont seulement été compilés contre
  des définitions Spring simplifiées (le nouveau test Java `unAdminPeutCreerUnAutreAdmin` n'a pas été exécuté non plus). Au premier lancement, si quelque chose coince, ce sera un détail de version, pas de conception.
