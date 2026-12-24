# AfreeBot Admin PC

Version **Windows (installable)** de l'Admin AfreeBot : elle fabrique les **jetons de licence** d'**AfreeBot** et de **TurboBot**
(mêmes jetons, mêmes règles que l'Admin Android 2.5.2). Application **Electron** ; l'installateur est construit par GitHub Actions.

## Ce qu'elle fait
- **ACCUEIL** : nouveau jeton **personnel** (code appareil du client, jours + heures ou date limite, heure limite facultative) ou **public · essai**
  (sans code appareil, 30 jours au plus, **AfreeBot 1.10.17+ ou TurboBot 1.6.0+**). Produit AfreeBot / TurboBot. Le jeton est copié, avec le message à envoyer au client.
- **HISTORIQUE** : 300 derniers jetons, recherche, copie du jeton / du message client, suppression, export .txt, compteurs vendus (les essais publics ne comptent pas).
- **ÉQUIPE** : le même compteur partagé que l'Admin Android (serveur Cloudflare `cloud/worker.js` + D1, **inchangé**). Le jeton n'est jamais envoyé : seulement identifiant, code appareil, date, produit, note, empreinte de clé. Hors ligne : file d'attente (500) renvoyée plus tard. Le principal voit tous les admins ; remise à 0 (taper RESET).
- **VÉRIFIER** : contrôle d'un jeton collé (signature, date, appareil, version minimale).
- **CLÉ & RÉGLAGES** : empreinte, clé publique, commande Termux (installe `license_pubkey.txt`), **sauvegarde / restauration `AFB1:…`** (même format que l'Admin Android : collez la sauvegarde du téléphone pour utiliser **la même clé** sur PC), règles de la licence.

## La clé privée
- Elle est créée au premier lancement, **sur cet ordinateur seulement**, et chiffrée par Windows (Electron `safeStorage`) quand c'est possible.
- Pour que AfreeBot / TurboBot acceptent les jetons PC, il faut **la même clé que l'Admin Android** : copiez la sauvegarde `AFB1:…` du téléphone (RÉGLAGES → Clé de signature → Sauvegarder) puis, ici, CLÉ & RÉGLAGES → Restaurer.
- Cette archive **ne contient aucune clé** (privée ni publique de licence). Ne mettez jamais la sauvegarde dans GitHub.
- L'empreinte de clé est comparée à celle du principal (cloud) : une clé différente bloque la création et affiche un avertissement.

## Installer
1. Poussez ce dossier dans un dépôt GitHub (privé conseillé). Le workflow `.github/workflows/build-win.yml` (windows-latest) lance les tests puis construit :
   - `AfreeBot-Admin-PC-Setup-<version>.exe` : **installateur** (dossier au choix, raccourcis Bureau + Menu Démarrer, désinstallation)
   - `AfreeBot-Admin-PC-Portable-<version>.exe` : version sans installation
   Artefact GitHub : `admin-pc-win`.
2. Windows SmartScreen peut afficher « éditeur inconnu » (l'exe n'est pas signé numériquement) : *Informations complémentaires → Exécuter quand même*.
3. Les données sont dans `%APPDATA%\AfreeBot Admin PC` (clé chiffrée, historique, réglages cloud).

## Tests (Node 20+)
`node tests/run.js` : logique (jetons, plan de dates, clés, historique, cloud avec faux réseau), contrôle croisé avec le **vrai `LicenseCodec.java`** d'AfreeBot (Node → Java et Java → Node, si Java est installé), interface dans Chrome headless (ignorée si Chrome/Playwright absents).

## Limites
- Non essayée sur un vrai Windows ni dans un vrai Electron : le code et l'interface ont été vérifiés par les tests ci-dessus uniquement (logique Node, vrai codec Java, interface dans Chrome avec un pont de test à la place de l'IPC Electron).
- Pas de mise à jour automatique : installer la nouvelle version par-dessus l'ancienne (les données restent).
- Icône : bouclier + clé dessiné pour ce projet (aucune marque reproduite).
