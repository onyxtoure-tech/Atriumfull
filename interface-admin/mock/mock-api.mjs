// Faux back-end pour développer le front sans lancer Spring Boot.
//   node mock/mock-api.mjs   →   API sur http://localhost:8080/api  et  interface admin sur http://localhost:8080/admin/
//   (mêmes URLs, mêmes JSON, mêmes règles principales que le backend Spring Boot)
// Comptes (mot de passe : Passw0rd!) : admin@immobilier.test, proprietaire@immobilier.test,
// client@immobilier.test (pièce vérifiée), client2@immobilier.test (pièce non vérifiée, sans scan).
// Les données et les images envoyées sont en mémoire : elles repartent de zéro à chaque démarrage.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 8080);
const ORIGINE = process.env.CORS_ORIGIN ?? "http://localhost:3000";
const MOT_DE_PASSE = "Passw0rd!";
const EPSILON = 0.001;

const maintenant = () => new Date().toISOString().replace("Z", "");
const aujourdhui = () => new Date().toISOString().slice(0, 10);

class Erreur extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}
const introuvable = (nom, id) => new Erreur(404, `${nom} introuvable (id=${id})`);
const metier = (message) => new Erreur(409, message);
const interdit = (message) => new Erreur(403, message);

// ------------------------------------------------------------------ Données

let sequence = { u: 0, b: 0, l: 0, c: 0, p: 0, recu: 0, ctr: 0 };
const utilisateurs = [];
const biens = [];
const locations = [];
const contrats = [];
const paiements = [];

function ajouterUtilisateur(d) {
  const u = {
    id: ++sequence.u,
    nom: d.nom, prenom: d.prenom, email: d.email.toLowerCase(), passwd: d.motDePasse ?? MOT_DE_PASSE, tel: d.tel,
    role: d.role, adresse: d.adresse ?? null, typePiece: d.typePiece ?? null, numeroPiece: d.numeroPiece ?? null,
    documentRecto: d.documentRecto || null, documentVerso: d.documentVerso || null,
    pieceVerifiee: d.pieceVerifiee ?? false, createdAt: maintenant(), updatedAt: maintenant(),
  };
  utilisateurs.push(u);
  return u;
}
const publicU = ({ passwd, ...reste }) => reste;
const resume = (u) => ({ id: u.id, nom: u.nom, prenom: u.prenom });

const admin = ajouterUtilisateur({ nom: "Admin", prenom: "Système", email: "admin@immobilier.test", tel: "0700000000", role: "ADMIN" });
const proprio = ajouterUtilisateur({
  nom: "Koné", prenom: "Moussa", email: "proprietaire@immobilier.test", tel: "0700000001", role: "PROPRIETAIRE",
  typePiece: "CNI", numeroPiece: "CI-PROP-0001", documentRecto: "https://exemple.test/scans/prop-recto.jpg",
  documentVerso: "https://exemple.test/scans/prop-verso.jpg", pieceVerifiee: true,
});
ajouterUtilisateur({
  nom: "Traoré", prenom: "Awa", email: "client@immobilier.test", tel: "0500000002", role: "CLIENT",
  typePiece: "CNI", numeroPiece: "CI-CLI-0001", documentRecto: "https://exemple.test/scans/cli-recto.jpg",
  documentVerso: "https://exemple.test/scans/cli-verso.jpg", pieceVerifiee: true,
});
ajouterUtilisateur({
  nom: "Yao", prenom: "Kouadio", email: "client2@immobilier.test", tel: "0500000003", role: "CLIENT",
  typePiece: "CNI", numeroPiece: "CI-CLI-0002",
});

const SEED = [
  ["Appartement 3 pièces à Cocody Angré", "APPARTEMENT", "Abidjan", "Cocody Angré", "Rue des Jardins", 3, 78, 250000, "Appartement lumineux, cuisine équipée, balcon et parking."],
  ["Villa avec jardin à la Riviera Palmeraie", "VILLA", "Abidjan", "Riviera Palmeraie", "Boulevard de France", 5, 220, 650000, "Villa de 4 chambres avec jardin, garage et groupe électrogène."],
  ["Studio moderne à Marcory", "STUDIO", "Abidjan", "Marcory Zone 4", "Rue du Commerce", 1, 28, 90000, "Studio idéal pour étudiant ou jeune actif."],
  ["Appartement de standing au Plateau", "APPARTEMENT", "Abidjan", "Plateau", "Avenue 12", 4, 110, 400000, "Appartement en plein centre, proche des commerces."],
  ["Local commercial à Cocody", "MAGASIN", "Abidjan", "Cocody", "Boulevard Latrille", 2, 60, 300000, "Local avec vitrine sur axe à fort passage."],
  ["Villa familiale à Bouaké", "VILLA", "Bouaké", "Commerce", "Rue des Manguiers", 4, 150, 280000, "Villa dans un quartier calme, cour fermée."],
  ["Appartement récent à Yamoussoukro", "APPARTEMENT", "Yamoussoukro", "Habitat", "Rue des Cocotiers", 3, 85, 180000, "Appartement au deuxième étage, eau et électricité."],
  ["Bureaux climatisés à San-Pédro", "BUREAU", "San-Pédro", "Centre", "Avenue Houphouët-Boigny", 3, 90, 220000, "Plateau de bureaux avec sécurité 24h/24."],
  ["Studio en rénovation à Yopougon", "STUDIO", "Abidjan", "Yopougon", "Rue des Écoles", 1, 25, 75000, "Studio en cours de rénovation."],
];
for (const [titre, type, ville, quartier, adresse, nbrpiece, surface, prix, description] of SEED) {
  biens.push({
    id: ++sequence.b, titre, description, ville, quartier, adresse, type, nbrpiece, surface, prix,
    statutBien: titre.includes("rénovation") ? "MAINTENANCE" : "DISPONIBLE", image: null,
    utilisateurId: proprio.id, administrateurId: admin.id, createdAt: maintenant(), updatedAt: maintenant(),
  });
}

// ------------------------------------------------------------------ Vues JSON

const vueBien = (b) => ({
  id: b.id, titre: b.titre, description: b.description, ville: b.ville, quartier: b.quartier, adresse: b.adresse,
  type: b.type, nbrpiece: b.nbrpiece, surface: b.surface, prix: b.prix, statutBien: b.statutBien, image: b.image,
  proprietaire: resume(trouverU(b.utilisateurId)), administrateur: resume(trouverU(b.administrateurId)),
  createdAt: b.createdAt, updatedAt: b.updatedAt,
});
const vueLocation = (l) => ({
  id: l.id, bien: vueBien(trouverB(l.bienId)), client: resume(trouverU(l.utilisateurId)), dateDebut: l.dateDebut,
  dateFin: l.dateFin, loyerMensuel: l.loyerMensuel, caution: l.caution, avanceMois: l.avanceMois,
  statutLocation: l.statutLocation, createdAt: l.createdAt, updatedAt: l.updatedAt,
});
const vueContrat = (c) => ({
  id: c.id, referenceContrat: c.referenceContrat, typeContrat: c.typeContrat, dateContrat: c.dateContrat,
  echeanceMois: c.echeanceMois, document: c.document, signeUtilisateur: c.signeUtilisateur, locationId: c.locationId,
  bienId: c.bienId, client: resume(trouverU(c.utilisateurId)), createdAt: c.createdAt, updatedAt: c.updatedAt,
});
const vuePaiement = (p) => ({
  id: p.id, locationId: p.locationId, utilisateur: resume(trouverU(p.utilisateurId)), numeroEcheance: p.numeroEcheance,
  datePaiement: p.datePaiement, montantVerse: p.montantVerse, modePaiement: p.modePaiement, typePaiement: p.typePaiement,
  statut: p.statut, referenceRecu: p.referenceRecu, createdAt: p.createdAt, updatedAt: p.updatedAt,
});

// ------------------------------------------------------------------ Accès et règles

const trouverU = (id) => utilisateurs.find((u) => u.id === Number(id)) ?? (() => { throw introuvable("Utilisateur", id); })();
const trouverB = (id) => biens.find((b) => b.id === Number(id)) ?? (() => { throw introuvable("Bien", id); })();
const trouverL = (id) => locations.find((l) => l.id === Number(id)) ?? (() => { throw introuvable("Location", id); })();
const trouverP = (id) => paiements.find((p) => p.id === Number(id)) ?? (() => { throw introuvable("Paiement", id); })();

function trouverAdmin(id) {
  if (id === undefined || id === null || id === "") throw new Erreur(400, "Paramètre administrateurId manquant");
  const u = trouverU(id);
  if (u.role !== "ADMIN") throw interdit("Cette action est réservée aux ADMIN");
  return u;
}

function exiger(corps, champs) {
  const errors = {};
  for (const c of champs) if (corps[c] === undefined || corps[c] === null || String(corps[c]).trim() === "") errors[c] = "Ce champ est obligatoire";
  if (Object.keys(errors).length > 0) throw new Erreur(400, "Données invalides", errors);
}

function creerCompte(role, d) {
  exiger(d, ["nom", "prenom", "email", "motDePasse", "tel"]);
  if (String(d.motDePasse).length < 8) throw new Erreur(400, "Données invalides", { motDePasse: "Le mot de passe doit contenir entre 8 et 72 caractères" });
  if (!d.typePiece || !String(d.numeroPiece ?? "").trim()) throw new Erreur(400, `Le type et le numéro de pièce d'identité sont obligatoires pour un compte ${role}`);
  if (utilisateurs.some((u) => u.email === d.email.trim().toLowerCase())) throw metier(`Un compte avec l'email ${d.email.trim().toLowerCase()} existe déjà`);
  if (utilisateurs.some((u) => u.numeroPiece === d.numeroPiece.trim())) throw metier("Ce numéro de pièce d'identité est déjà enregistré");
  return ajouterUtilisateur({ ...d, role, numeroPiece: d.numeroPiece.trim() });
}

function verifierProprietaire(id) {
  const p = trouverU(id);
  if (p.role !== "PROPRIETAIRE") throw metier(`L'utilisateur ${id} n'est pas un PROPRIETAIRE`);
  if (!p.pieceVerifiee) throw metier("La pièce d'identité du propriétaire doit d'abord être vérifiée par un ADMIN (recto et verso)");
  return p;
}

function validerBien(d) {
  exiger(d, ["administrateurId", "proprietaireId", "titre", "adresse", "type", "prix"]);
  if (Number(d.prix) <= 0) throw new Erreur(400, "Données invalides", { prix: "Le prix doit être positif" });
}

const sommeValide = (locationId, type) => paiements.filter((p) => p.locationId === locationId && p.typePaiement === type && p.statut === "VALIDE").reduce((t, p) => t + p.montantVerse, 0);
const sommeTous = (locationId, type) => paiements.filter((p) => p.locationId === locationId && p.typePaiement === type && p.statut !== "REJETE").reduce((t, p) => t + p.montantVerse, 0);

function activerSiPret(l) {
  const c = contrats.find((x) => x.locationId === l.id);
  if (l.statutLocation !== "EN_ATTENTE" || !c || !c.signeUtilisateur) return;
  if (sommeValide(l.id, "CAUTION") + EPSILON < l.caution) return;
  if (sommeValide(l.id, "AVANCE") + EPSILON < l.avanceMois * l.loyerMensuel) return;
  l.statutLocation = "EN_COURS";
  trouverB(l.bienId).statutBien = "LOUE";
}

function page(liste, url) {
  const taille = Math.max(1, Number(url.searchParams.get("size") ?? 12));
  const numero = Math.max(0, Number(url.searchParams.get("page") ?? 0));
  const [champ, sens] = (url.searchParams.get("sort") ?? "createdAt,desc").split(",");
  const tri = [...liste].sort((a, b) => (a[champ] > b[champ] ? 1 : a[champ] < b[champ] ? -1 : a.id - b.id) * (sens === "asc" ? 1 : -1));
  return {
    content: tri.slice(numero * taille, (numero + 1) * taille).map(vueBien),
    page: numero, size: taille, totalElements: tri.length, totalPages: Math.ceil(tri.length / taille),
  };
}

// ------------------------------------------------------------------ Routes

const routes = [];
const route = (methode, motif, action) =>
  routes.push({ methode, regex: new RegExp(`^${motif.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), action });

route("POST", "/api/auth/inscription", ({ corps }) => [201, publicU(creerCompte("CLIENT", corps))]);
route("POST", "/api/auth/connexion", ({ corps }) => {
  const u = utilisateurs.find((x) => x.email === String(corps.email ?? "").trim().toLowerCase());
  if (!u || u.passwd !== corps.motDePasse) throw new Erreur(401, "Email ou mot de passe incorrect");
  return [200, publicU(u)];
});

route("GET", "/api/utilisateurs", ({ url }) => {
  const role = url.searchParams.get("role");
  const verifiee = url.searchParams.get("pieceVerifiee");
  return [200, utilisateurs.filter((u) => (!role || u.role === role) && (verifiee === null || String(u.pieceVerifiee) === verifiee)).map(publicU)];
});
route("POST", "/api/utilisateurs/proprietaires", ({ corps }) => {
  exiger(corps, ["administrateurId"]);
  trouverAdmin(corps.administrateurId);
  return [201, publicU(creerCompte("PROPRIETAIRE", corps))];
});
route("POST", "/api/utilisateurs/administrateurs", ({ corps }) => {
  exiger(corps, ["administrateurId", "nom", "prenom", "email", "motDePasse", "tel"]);
  trouverAdmin(corps.administrateurId);
  if (String(corps.motDePasse).length < 8) throw new Erreur(400, "Données invalides", { motDePasse: "Le mot de passe doit contenir entre 8 et 72 caractères" });
  const email = corps.email.trim().toLowerCase();
  if (utilisateurs.some((u) => u.email === email)) throw metier(`Un compte avec l'email ${email} existe déjà`);
  return [201, publicU(ajouterUtilisateur({ ...corps, email, role: "ADMIN" }))];
});
route("GET", "/api/utilisateurs/:id", ({ p }) => [200, publicU(trouverU(p.id))]);
route("PUT", "/api/utilisateurs/:id", ({ p, corps }) => {
  const u = trouverU(p.id);
  exiger(corps, ["nom", "prenom", "tel"]);
  if (u.role !== "ADMIN") {
    if (!corps.typePiece || !String(corps.numeroPiece ?? "").trim()) throw new Erreur(400, `Le type et le numéro de pièce d'identité sont obligatoires pour un compte ${u.role}`);
    const numero = corps.numeroPiece.trim();
    const recto = corps.documentRecto?.trim() || null;
    const verso = corps.documentVerso?.trim() || null;
    if (corps.typePiece !== u.typePiece || numero !== u.numeroPiece || recto !== u.documentRecto || verso !== u.documentVerso) {
      if (numero !== u.numeroPiece && utilisateurs.some((x) => x.numeroPiece === numero)) throw metier("Ce numéro de pièce d'identité est déjà enregistré");
      Object.assign(u, { typePiece: corps.typePiece, numeroPiece: numero, documentRecto: recto, documentVerso: verso, pieceVerifiee: false });
    }
  }
  Object.assign(u, { nom: corps.nom.trim(), prenom: corps.prenom.trim(), tel: corps.tel.trim(), adresse: corps.adresse ?? null, updatedAt: maintenant() });
  return [200, publicU(u)];
});
route("PUT", "/api/utilisateurs/:id/verifier-piece", ({ p, url }) => {
  trouverAdmin(url.searchParams.get("administrateurId"));
  const u = trouverU(p.id);
  if (u.role === "ADMIN") throw metier("Un compte ADMIN n'a pas de pièce d'identité à vérifier");
  if (!u.typePiece || !u.numeroPiece) throw metier("Cet utilisateur n'a pas renseigné sa pièce d'identité");
  if (!u.documentRecto || !u.documentVerso) throw metier("Le recto et le verso de la pièce sont obligatoires pour la vérification");
  u.pieceVerifiee = true;
  u.updatedAt = maintenant();
  return [200, publicU(u)];
});

route("GET", "/api/biens", ({ url }) => {
  const q = (cle) => url.searchParams.get(cle);
  const liste = biens.filter(
    (b) =>
      (!q("statut") || b.statutBien === q("statut")) &&
      (!q("type") || b.type === q("type")) &&
      (!q("ville") || (b.ville ?? "").toLowerCase().includes(q("ville").toLowerCase())) &&
      (!q("prixMin") || b.prix >= Number(q("prixMin"))) &&
      (!q("prixMax") || b.prix <= Number(q("prixMax"))) &&
      (!q("proprietaireId") || b.utilisateurId === Number(q("proprietaireId"))),
  );
  return [200, page(liste, url)];
});
route("GET", "/api/biens/:id", ({ p }) => [200, vueBien(trouverB(p.id))]);
route("POST", "/api/biens", ({ corps }) => {
  validerBien(corps);
  const a = trouverAdmin(corps.administrateurId);
  const prop = verifierProprietaire(corps.proprietaireId);
  const b = {
    id: ++sequence.b, titre: corps.titre, description: corps.description ?? null, ville: corps.ville ?? null,
    quartier: corps.quartier ?? null, adresse: corps.adresse, type: corps.type, nbrpiece: corps.nbrpiece ?? null,
    surface: corps.surface ?? null, prix: Number(corps.prix), image: corps.image ?? null,
    statutBien: corps.statutBien === "MAINTENANCE" ? "MAINTENANCE" : "DISPONIBLE",
    utilisateurId: prop.id, administrateurId: a.id, createdAt: maintenant(), updatedAt: maintenant(),
  };
  biens.push(b);
  return [201, vueBien(b)];
});
route("PUT", "/api/biens/:id", ({ p, corps }) => {
  validerBien(corps);
  trouverAdmin(corps.administrateurId);
  const b = trouverB(p.id);
  if (b.utilisateurId !== Number(corps.proprietaireId)) {
    if (locations.some((l) => l.bienId === b.id)) throw metier("Ce bien a une location enregistrée : son propriétaire ne peut plus être changé");
    b.utilisateurId = verifierProprietaire(corps.proprietaireId).id;
  }
  const nouveau = corps.statutBien;
  if (nouveau && nouveau !== b.statutBien) {
    if (["RESERVE", "LOUE"].includes(b.statutBien) || ["RESERVE", "LOUE"].includes(nouveau))
      throw metier("Les statuts RESERVE et LOUE sont gérés automatiquement par les locations (seuls DISPONIBLE et MAINTENANCE peuvent être modifiés à la main)");
    b.statutBien = nouveau;
  }
  Object.assign(b, {
    titre: corps.titre, description: corps.description ?? null, ville: corps.ville ?? null, quartier: corps.quartier ?? null,
    adresse: corps.adresse, type: corps.type, nbrpiece: corps.nbrpiece ?? null, surface: corps.surface ?? null,
    prix: Number(corps.prix), image: corps.image ?? null, updatedAt: maintenant(),
  });
  return [200, vueBien(b)];
});
route("DELETE", "/api/biens/:id", ({ p, url }) => {
  trouverAdmin(url.searchParams.get("administrateurId"));
  const b = trouverB(p.id);
  if (locations.some((l) => l.bienId === b.id)) throw metier("Ce bien a une location enregistrée, il ne peut pas être supprimé. Passez-le en MAINTENANCE à la place.");
  biens.splice(biens.indexOf(b), 1);
  return [204, null];
});

route("GET", "/api/locations", ({ url }) => {
  const q = (cle) => url.searchParams.get(cle);
  return [200, locations
    .filter((l) => {
      const b = trouverB(l.bienId);
      return (!q("clientId") || l.utilisateurId === Number(q("clientId"))) &&
        (!q("proprietaireId") || b.utilisateurId === Number(q("proprietaireId"))) &&
        (!q("bienId") || l.bienId === Number(q("bienId"))) && (!q("statut") || l.statutLocation === q("statut"));
    })
    .map(vueLocation)];
});
route("GET", "/api/locations/:id", ({ p }) => [200, vueLocation(trouverL(p.id))]);
route("POST", "/api/locations", ({ corps }) => {
  exiger(corps, ["utilisateurId", "bienId", "dateDebut", "dateFin"]);
  const client = trouverU(corps.utilisateurId);
  if (client.role !== "CLIENT") throw interdit("Seul un utilisateur CLIENT peut louer un bien");
  if (!client.pieceVerifiee) throw metier("Votre pièce d'identité doit d'abord être vérifiée par un administrateur");
  const b = trouverB(corps.bienId);
  if (b.statutBien !== "DISPONIBLE") throw metier(`Ce bien n'est pas disponible (statut : ${b.statutBien})`);
  if (locations.some((l) => l.bienId === b.id)) throw metier("Ce bien a déjà eu une location : le DBML n'autorise qu'une location par bien (location.bien_id est unique)");
  if (corps.dateFin <= corps.dateDebut) throw new Erreur(400, "La date de fin doit être postérieure à la date de début");
  const l = {
    id: ++sequence.l, bienId: b.id, utilisateurId: client.id, dateDebut: corps.dateDebut, dateFin: corps.dateFin,
    loyerMensuel: Number(corps.loyerMensuel ?? b.prix), caution: Number(corps.caution ?? 0), avanceMois: Number(corps.avanceMois ?? 2),
    statutLocation: "EN_ATTENTE", createdAt: maintenant(), updatedAt: maintenant(),
  };
  locations.push(l);
  b.statutBien = "RESERVE";
  return [201, vueLocation(l)];
});
for (const [action, statut] of [["terminer", "TERMINEE"], ["resilier", "RESILIEE"]]) {
  route("PUT", `/api/locations/:id/${action}`, ({ p }) => {
    const l = trouverL(p.id);
    if (l.statutLocation !== "EN_COURS") throw metier("Seule une location EN_COURS peut être clôturée");
    l.statutLocation = statut;
    trouverB(l.bienId).statutBien = "DISPONIBLE";
    return [200, vueLocation(l)];
  });
}
route("DELETE", "/api/locations/:id", ({ p }) => {
  const l = trouverL(p.id);
  if (l.statutLocation !== "EN_ATTENTE") throw metier("Seule une location EN_ATTENTE peut être annulée");
  if (paiements.some((x) => x.locationId === l.id && x.statut === "VALIDE")) throw metier("Des paiements ont déjà été validés : l'annulation est impossible");
  for (let i = paiements.length - 1; i >= 0; i--) if (paiements[i].locationId === l.id) paiements.splice(i, 1);
  for (let i = contrats.length - 1; i >= 0; i--) if (contrats[i].locationId === l.id) contrats.splice(i, 1);
  trouverB(l.bienId).statutBien = "DISPONIBLE";
  locations.splice(locations.indexOf(l), 1);
  return [204, null];
});

route("POST", "/api/locations/:id/contrat", ({ p, corps }) => {
  const l = trouverL(p.id);
  if (contrats.some((c) => c.bienId === l.bienId)) throw metier("Un contrat existe déjà pour ce bien");
  const c = {
    id: ++sequence.c, locationId: l.id, bienId: l.bienId, utilisateurId: l.utilisateurId,
    referenceContrat: `CTR-${new Date().getFullYear()}-${String(++sequence.ctr).padStart(5, "0")}`,
    typeContrat: corps.typeContrat ?? "BAIL_HABITATION", dateContrat: corps.dateContrat ?? aujourdhui(),
    echeanceMois: corps.echeanceMois ?? 12, document: corps.document ?? null, signeUtilisateur: false,
    createdAt: maintenant(), updatedAt: maintenant(),
  };
  contrats.push(c);
  return [201, vueContrat(c)];
});
route("GET", "/api/locations/:id/contrat", ({ p }) => {
  const c = contrats.find((x) => x.locationId === Number(p.id));
  if (!c) throw new Erreur(404, `Aucun contrat pour la location ${p.id}`);
  return [200, vueContrat(c)];
});
route("GET", "/api/contrats/:id", ({ p }) => [200, vueContrat(contrats.find((c) => c.id === Number(p.id)) ?? (() => { throw introuvable("Contrat", p.id); })())]);
route("PUT", "/api/contrats/:id/signer", ({ p }) => {
  const c = contrats.find((x) => x.id === Number(p.id));
  if (!c) throw introuvable("Contrat", p.id);
  if (c.signeUtilisateur) throw metier("Ce contrat est déjà signé");
  c.signeUtilisateur = true;
  c.updatedAt = maintenant();
  activerSiPret(trouverL(c.locationId));
  return [200, vueContrat(c)];
});

route("GET", "/api/locations/:id/paiements", ({ p }) => {
  trouverL(p.id);
  return [200, paiements.filter((x) => x.locationId === Number(p.id)).sort((a, b) => b.id - a.id).map(vuePaiement)];
});
route("POST", "/api/locations/:id/paiements", ({ p, corps }) => {
  const l = trouverL(p.id);
  exiger(corps, ["utilisateurId", "typePaiement", "montantVerse", "modePaiement"]);
  const acteur = trouverU(corps.utilisateurId);
  if (acteur.id !== l.utilisateurId && acteur.role !== "ADMIN") throw interdit("Seuls le client de la location ou un ADMIN peuvent enregistrer un paiement");
  const c = contrats.find((x) => x.locationId === l.id);
  if (!c) throw metier("Le contrat doit être créé avant tout paiement");
  const montant = Number(corps.montantVerse);
  if (!(montant > 0)) throw new Erreur(400, "Données invalides", { montantVerse: "Le montant doit être positif" });
  let plafond;
  if (corps.typePaiement === "CAUTION") plafond = l.caution - sommeTous(l.id, "CAUTION");
  else if (corps.typePaiement === "AVANCE") plafond = l.avanceMois * l.loyerMensuel - sommeTous(l.id, "AVANCE");
  else {
    if (l.statutLocation !== "EN_COURS") throw metier("Les loyers ne peuvent être payés qu'une fois la location EN_COURS");
    const n = Number(corps.numeroEcheance);
    if (!Number.isInteger(n) || n < 1 || n > c.echeanceMois) throw new Erreur(400, `Le numéro d'échéance doit être compris entre 1 et ${c.echeanceMois}`);
    plafond = l.loyerMensuel - paiements.filter((x) => x.locationId === l.id && x.typePaiement === "LOYER" && x.numeroEcheance === n && x.statut !== "REJETE").reduce((t, x) => t + x.montantVerse, 0);
  }
  if (montant > plafond + EPSILON) throw metier(`Le montant dépasse ce qui reste à payer (${Math.max(0, plafond)})`);
  const pay = {
    id: ++sequence.p, locationId: l.id, utilisateurId: acteur.id,
    numeroEcheance: corps.typePaiement === "LOYER" ? Number(corps.numeroEcheance) : null,
    datePaiement: corps.datePaiement ?? aujourdhui(), montantVerse: montant, modePaiement: corps.modePaiement,
    typePaiement: corps.typePaiement, statut: "EN_ATTENTE", referenceRecu: null, createdAt: maintenant(), updatedAt: maintenant(),
  };
  paiements.push(pay);
  return [201, vuePaiement(pay)];
});
route("GET", "/api/paiements/:id", ({ p }) => [200, vuePaiement(trouverP(p.id))]);
route("PUT", "/api/paiements/:id/valider", ({ p, url }) => {
  trouverAdmin(url.searchParams.get("administrateurId"));
  const pay = trouverP(p.id);
  if (pay.statut !== "EN_ATTENTE") throw metier(`Ce paiement est déjà ${pay.statut}`);
  pay.statut = "VALIDE";
  pay.referenceRecu = `REC-${new Date().getFullYear()}-${String(++sequence.recu).padStart(6, "0")}`;
  pay.updatedAt = maintenant();
  activerSiPret(trouverL(pay.locationId));
  return [200, vuePaiement(pay)];
});
route("PUT", "/api/paiements/:id/rejeter", ({ p, url }) => {
  trouverAdmin(url.searchParams.get("administrateurId"));
  const pay = trouverP(p.id);
  if (pay.statut !== "EN_ATTENTE") throw metier(`Ce paiement est déjà ${pay.statut}`);
  pay.statut = "REJETE";
  pay.updatedAt = maintenant();
  return [200, vuePaiement(pay)];
});


// ------------------------------------------------------------------ Images (POST /api/fichiers, GET /uploads/:nom)

const TYPES_IMAGE = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const TAILLE_MAX = 5 * 1024 * 1024;
const fichiers = new Map(); // nom -> { data: Buffer, type }

async function envoyerFichier(req) {
  let formulaire;
  try {
    const requete = new Request("http://mock/fichiers", { method: "POST", headers: { "content-type": req.headers["content-type"] ?? "" }, body: Readable.toWeb(req), duplex: "half" });
    formulaire = await requete.formData();
  } catch {
    throw new Erreur(400, "Aucun fichier reçu (champ « fichier »)");
  }
  const f = formulaire.get("fichier");
  if (!f || typeof f === "string" || f.size === 0) throw new Erreur(400, "Aucun fichier reçu (champ « fichier »)");
  if (f.size > TAILLE_MAX) throw new Erreur(400, "Le fichier dépasse 5 Mo");
  const extension = (f.name.includes(".") ? f.name.split(".").pop() : "").toLowerCase();
  if (!(extension in TYPES_IMAGE)) throw new Erreur(400, "Format d'image non accepté (jpg, jpeg, png, webp ou gif)");
  const nom = `${randomUUID()}.${extension}`;
  fichiers.set(nom, { data: Buffer.from(await f.arrayBuffer()), type: TYPES_IMAGE[extension] });
  return [201, { url: `http://${req.headers.host ?? `localhost:${PORT}`}/uploads/${nom}`, nom }];
}


// ------------------------------------------------------------------ Interface admin (dossier ../app, optionnel)
// Comme avec Spring Boot quand on copie le dossier dans src/main/resources/static/admin/ :
// l'interface est alors servie sur http://localhost:PORT/admin/ , sans souci de CORS.

const DOSSIER_ADMIN = process.env.ADMIN_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const TYPES_STATIQUES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};

async function servirAdmin(url, res) {
  const chemin = decodeURIComponent(url.pathname.replace(/^\/admin\/?/, "")) || "index.html";
  const fichier = normalize(join(DOSSIER_ADMIN, chemin));
  if (!fichier.startsWith(normalize(DOSSIER_ADMIN))) throw new Erreur(404, "Fichier introuvable");
  let contenu;
  try {
    contenu = await readFile(fichier);
  } catch {
    throw new Erreur(404, "Fichier introuvable");
  }
  res.writeHead(200, { "Content-Type": TYPES_STATIQUES[extname(fichier)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  res.end(contenu);
}

// ------------------------------------------------------------------ Serveur

function lireCorps(req) {
  return new Promise((resolve, reject) => {
    let texte = "";
    req.on("data", (morceau) => (texte += morceau));
    req.on("end", () => {
      if (!texte) return resolve({});
      try {
        resolve(JSON.parse(texte));
      } catch {
        reject(new Erreur(400, "Le corps de la requête n'est pas un JSON valide"));
      }
    });
    req.on("error", reject);
  });
}

const serveur = createServer(async (req, res) => {
  const origine = req.headers.origin ?? "";
  const entetes = {
    // le mock accepte tout port local (le front Next sur 3000, l'interface admin sur 5500, etc.)
    "Access-Control-Allow-Origin": /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origine) ? origine : ORIGINE,
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Accept",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, entetes);
    return res.end();
  }
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  try {
    if (req.method === "GET" && url.pathname === "/admin") {
      res.writeHead(302, { Location: "/admin/" });
      return res.end();
    }
    if (req.method === "GET" && url.pathname.startsWith("/admin/")) return await servirAdmin(url, res);
    if (req.method === "GET" && url.pathname.startsWith("/uploads/")) {
      const image = fichiers.get(decodeURIComponent(url.pathname.slice("/uploads/".length)));
      if (!image) throw new Erreur(404, "Fichier introuvable");
      res.writeHead(200, { "Content-Type": image.type, "Cache-Control": "no-store" });
      return res.end(image.data);
    }
    if (req.method === "POST" && url.pathname === "/api/fichiers") {
      const [statut, donnees] = await envoyerFichier(req);
      res.writeHead(statut, { ...entetes, "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify(donnees));
    }
    const cible = routes.find((r) => r.methode === req.method && r.regex.test(url.pathname));
    if (!cible) throw new Erreur(404, `Route introuvable : ${req.method} ${url.pathname}`);
    const corps = req.method === "GET" || req.method === "DELETE" ? {} : await lireCorps(req);
    const [status, donnees] = cible.action({ p: url.pathname.match(cible.regex).groups ?? {}, url, corps });
    res.writeHead(status, { ...entetes, "Content-Type": "application/json; charset=utf-8" });
    res.end(donnees === null ? undefined : JSON.stringify(donnees));
  } catch (e) {
    const erreur = e instanceof Erreur ? e : new Erreur(500, "Erreur interne du mock");
    if (!(e instanceof Erreur)) console.error(e);
    res.writeHead(erreur.status, { ...entetes, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ timestamp: maintenant(), status: erreur.status, message: erreur.message, ...(erreur.errors ? { errors: erreur.errors } : {}) }));
  }
});

serveur.listen(PORT, () => console.log(`Mock API sur http://localhost:${PORT}/api (comptes : mot de passe ${MOT_DE_PASSE})`));
