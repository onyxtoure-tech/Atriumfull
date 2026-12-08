/* Atrium – interface d'administration (sans framework, sans étape de build).
 * Fonctions : ajouter / modifier / supprimer des biens avec photo, inscrire des utilisateurs,
 * vérifier les pièces d'identité (recto ET verso), valider ou rejeter les paiements. Réservé aux comptes ADMIN.
 * Rappel : l'API n'a pas encore de jeton (JWT) ; l'identifiant de l'administrateur est envoyé avec chaque action. */
(() => {
  "use strict";

  const API = String((window.ADMIN_CONFIG && window.ADMIN_CONFIG.apiUrl) || "http://localhost:8080/api").replace(/\/$/, "");
  const CLE_SESSION = "atrium.admin";
  const TAILLE_MAX = 5 * 1024 * 1024;
  const EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif"];

  const TYPES_BIEN = { APPARTEMENT: "Appartement", VILLA: "Villa", STUDIO: "Studio", CHAMBRE: "Chambre", MAGASIN: "Magasin", BUREAU: "Bureau" };
  const STATUTS_BIEN = { DISPONIBLE: ["Disponible", "ok"], RESERVE: ["Réservé", "attente"], LOUE: ["Loué", "info"], MAINTENANCE: ["En maintenance", ""] };
  const TYPES_PIECE = { CNI: "Carte d'identité", PASSEPORT: "Passeport", ATTESTATION: "Attestation" };
  const ROLES = { ADMIN: "Administrateur", PROPRIETAIRE: "Propriétaire", CLIENT: "Client" };
  const STATUTS_PAIEMENT = { EN_ATTENTE: ["À valider", "attente"], VALIDE: ["Validé", "ok"], REJETE: ["Rejeté", "non"] };
  const TYPES_PAIEMENT = { CAUTION: "Caution", AVANCE: "Avance sur loyers", LOYER: "Loyer" };
  const MODES_PAIEMENT = { ESPECES: "Espèces", MOBILE_MONEY: "Mobile money", VIREMENT: "Virement", CHEQUE: "Chèque" };

  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#17414c"/><path d="M9 24V14a7 7 0 0 1 14 0v10" fill="none" stroke="#e3a33a" stroke-width="3"/></svg>';
  const ICONE_BATIMENT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M3 21h18M8 8h2M8 12h2M8 16h2"/></svg>';

  const etat = {
    admin: lireSession(), biens: [], utilisateurs: [], paiements: [], erreurPaiements: null,
    chargement: false, erreur: null, onglet: "biens", filtre: "tous", recherche: "", filtrePaiements: "attente",
  };

  // ------------------------------------------------------------------ utilitaires

  const $ = (sel, racine = document) => racine.querySelector(sel);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fcfa = (n) => `${Number(n).toLocaleString("fr-FR")} FCFA`;
  const dateFr = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s)) ? String(s).slice(0, 10).split("-").reverse().join("/") : String(s ?? ""));
  const nom = (u) => `${u.prenom} ${u.nom}`;
  const urlUtilisable = (v) => typeof v === "string" && (/^(https?:)?\/\//.test(v.trim()) || v.trim().startsWith("/"));
  const aTexte = (v) => typeof v === "string" && v.trim() !== "";
  const vide = (v) => (aTexte(v) ? v.trim() : undefined);
  const nombre = (v) => (aTexte(v) && !Number.isNaN(Number(v)) ? Number(v) : undefined);

  function lireSession() {
    try {
      const brut = window.sessionStorage.getItem(CLE_SESSION);
      return brut ? JSON.parse(brut) : null;
    } catch {
      return null;
    }
  }
  function ecrireSession(admin) {
    try {
      if (admin) window.sessionStorage.setItem(CLE_SESSION, JSON.stringify(admin));
      else window.sessionStorage.removeItem(CLE_SESSION);
    } catch {
      /* stockage indisponible : la session reste en mémoire */
    }
  }

  let minuteur = 0;
  function message(texte, erreur = false) {
    const el = $("#toast");
    el.textContent = texte;
    el.className = erreur ? "toast erreur-toast" : "toast";
    el.hidden = false;
    window.clearTimeout(minuteur);
    minuteur = window.setTimeout(() => (el.hidden = true), erreur ? 7000 : 4000);
  }

  function controlerImage(fichier) {
    const extension = (fichier.name.split(".").pop() || "").toLowerCase();
    if (!EXTENSIONS.includes(extension)) return "Format non accepté : choisissez une image jpg, png, webp ou gif.";
    if (fichier.size > TAILLE_MAX) return "Cette image dépasse 5 Mo.";
    return null;
  }

  function motDePasseAleatoire() {
    const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const octets = new Uint32Array(12);
    window.crypto.getRandomValues(octets);
    return Array.from(octets, (o) => alphabet[o % alphabet.length]).join("");
  }

  // ------------------------------------------------------------------ appels à l'API

  async function appeler(chemin, { methode = "GET", corps } = {}) {
    const entetes = { Accept: "application/json" };
    let body;
    if (corps instanceof FormData) body = corps;
    else if (corps !== undefined) {
      entetes["Content-Type"] = "application/json";
      body = JSON.stringify(corps);
    }
    let reponse;
    try {
      reponse = await fetch(API + chemin, { method: methode, headers: entetes, body });
    } catch {
      throw new Error(`Le serveur est injoignable. Vérifiez que l'API est démarrée (${API}).`);
    }
    if (!reponse.ok) {
      let json = {};
      try {
        json = await reponse.json();
      } catch {
        /* réponse sans JSON */
      }
      const base = json.message || (reponse.status === 413 ? "Le fichier est trop volumineux (5 Mo maximum)" : `Erreur ${reponse.status}`);
      const details = json.errors ? Object.values(json.errors).join(", ") : "";
      throw new Error(details ? `${base} : ${details}` : base);
    }
    return reponse.status === 204 ? null : reponse.json();
  }

  const enListe = (v) => (Array.isArray(v) ? v : v.content);
  const idAdmin = () => `administrateurId=${encodeURIComponent(etat.admin.id)}`;

  const api = {
    connexion: (email, motDePasse) => appeler("/auth/connexion", { methode: "POST", corps: { email, motDePasse } }),
    utilisateurs: async () => enListe(await appeler("/utilisateurs")),
    biens: async () => {
      const tous = [];
      for (let page = 0; page < 50; page++) {
        const reponse = await appeler(`/biens?size=100&page=${page}&sort=createdAt,desc`);
        tous.push(...reponse.content);
        if (page + 1 >= reponse.totalPages) break;
      }
      return tous;
    },
    locations: async () => enListe(await appeler("/locations")),
    paiementsDe: async (locationId) => enListe(await appeler(`/locations/${locationId}/paiements`)),
    validerPaiement: (id) => appeler(`/paiements/${id}/valider?${idAdmin()}`, { methode: "PUT" }),
    rejeterPaiement: (id) => appeler(`/paiements/${id}/rejeter?${idAdmin()}`, { methode: "PUT" }),
    creerBien: (corps) => appeler("/biens", { methode: "POST", corps }),
    modifierBien: (id, corps) => appeler(`/biens/${id}`, { methode: "PUT", corps }),
    supprimerBien: (id) => appeler(`/biens/${id}?${idAdmin()}`, { methode: "DELETE" }),
    inscrireClient: (corps) => appeler("/auth/inscription", { methode: "POST", corps }),
    creerAdministrateur: (corps) => appeler("/utilisateurs/administrateurs", { methode: "POST", corps: { ...corps, administrateurId: etat.admin.id } }),
    creerProprietaire: (corps) => appeler("/utilisateurs/proprietaires", { methode: "POST", corps: { ...corps, administrateurId: etat.admin.id } }),
    modifierProfil: (id, corps) => appeler(`/utilisateurs/${id}`, { methode: "PUT", corps }),
    verifierPiece: (id) => appeler(`/utilisateurs/${id}/verifier-piece?${idAdmin()}`, { methode: "PUT" }),
    envoyerImage: async (fichier) => {
      const formulaire = new FormData();
      formulaire.append("fichier", fichier);
      return (await appeler("/fichiers", { methode: "POST", corps: formulaire })).url;
    },
  };

  /** L'API donne les paiements location par location : on les rassemble ici (le plus récent en premier). */
  async function lirePaiements() {
    const locations = await api.locations();
    const groupes = await Promise.all(locations.map(async (l) => (await api.paiementsDe(l.id)).map((p) => ({ ...p, location: l }))));
    return groupes.flat().sort((a, b) => b.id - a.id);
  }

  async function chargerPaiements() {
    try {
      etat.paiements = await lirePaiements();
      etat.erreurPaiements = null;
    } catch (e) {
      etat.erreurPaiements = e.message;
    }
  }

  async function chargerDonnees() {
    etat.chargement = true;
    etat.erreur = null;
    rendre();
    try {
      const [biens, utilisateurs] = await Promise.all([api.biens(), api.utilisateurs(), chargerPaiements()]);
      etat.biens = biens;
      etat.utilisateurs = utilisateurs;
    } catch (e) {
      etat.erreur = e.message;
    }
    etat.chargement = false;
    rendre();
  }

  // ------------------------------------------------------------------ choix d'une image

  /** Remplit `conteneur` d'un aperçu + d'un bouton « choisir une image ». Renvoie de quoi lire le choix. */
  function choixImage(conteneur, { libelle, urlActuelle = null, retirable = false, onChange = () => {} }) {
    let fichier = null;
    let apercu = null;
    let retire = false;
    const aValeur = aTexte(urlActuelle);

    conteneur.innerHTML = `
      <div class="image-champ">
        <div class="apercu"></div>
        <div class="image-actions">
          <label class="btn btn-petit"><span data-choisir></span>
            <input type="file" class="fichier-cache" accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif" aria-label="${esc(libelle)}">
          </label>
          <button type="button" class="btn btn-petit" data-annuler hidden></button>
        </div>
        <small class="msg-erreur" data-msg hidden></small>
      </div>`;
    const zone = $(".apercu", conteneur);
    const entree = $("input", conteneur);
    const texteChoisir = $("[data-choisir]", conteneur);
    const annuler = $("[data-annuler]", conteneur);
    const msg = $("[data-msg]", conteneur);

    function texteVide(titre, detail) {
      const bloc = document.createElement("div");
      bloc.className = "sans-photo";
      bloc.innerHTML = `${ICONE_BATIMENT}<span>${esc(titre)}</span>${detail ? `<small>${esc(detail)}</small>` : ""}`;
      return bloc;
    }
    function creerImage(src) {
      const img = new Image();
      img.alt = libelle;
      img.src = src;
      img.onerror = () => zone.replaceChildren(texteVide("Image introuvable", aValeur ? urlActuelle : ""));
      return img;
    }

    function maj() {
      zone.replaceChildren();
      if (fichier) {
        zone.append(creerImage(apercu));
      } else if (aValeur && !retire) {
        if (urlUtilisable(urlActuelle)) {
          const lien = document.createElement("a");
          lien.href = urlActuelle;
          lien.target = "_blank";
          lien.rel = "noopener";
          lien.title = "Ouvrir en grand";
          lien.append(creerImage(urlActuelle));
          zone.append(lien);
        } else {
          zone.append(texteVide("Scan enregistré", urlActuelle));
        }
      } else {
        zone.append(texteVide(retire ? "La photo sera retirée à l'enregistrement" : "Aucune image", ""));
      }
      texteChoisir.textContent = fichier || (aValeur && !retire) ? "Remplacer l'image" : "Choisir une image";
      if (fichier) {
        annuler.hidden = false;
        annuler.textContent = "Annuler ce choix";
      } else if (retire) {
        annuler.hidden = false;
        annuler.textContent = "Garder la photo actuelle";
      } else if (retirable && aValeur) {
        annuler.hidden = false;
        annuler.textContent = "Retirer la photo";
      } else {
        annuler.hidden = true;
      }
    }

    entree.addEventListener("change", () => {
      const choisi = entree.files && entree.files[0];
      entree.value = "";
      if (!choisi) return;
      const probleme = controlerImage(choisi);
      msg.hidden = !probleme;
      msg.textContent = probleme || "";
      if (probleme) return;
      if (apercu) URL.revokeObjectURL(apercu);
      fichier = choisi;
      apercu = URL.createObjectURL(choisi);
      retire = false;
      maj();
      onChange();
    });
    annuler.addEventListener("click", () => {
      msg.hidden = true;
      if (fichier) {
        fichier = null;
        if (apercu) URL.revokeObjectURL(apercu);
        apercu = null;
      } else if (retire) {
        retire = false;
      } else {
        retire = true;
      }
      maj();
      onChange();
    });

    maj();
    return {
      fichier: () => fichier,
      retire: () => retire,
      /** Il y aura une image après enregistrement (nouvelle, ou l'ancienne conservée). */
      aImage: () => Boolean(fichier) || (aValeur && !retire),
      /** Envoie la nouvelle image si besoin et renvoie la valeur à enregistrer (URL, ou undefined s'il n'y en a pas). */
      valeur: async () => {
        if (fichier) return api.envoyerImage(fichier);
        return aValeur && !retire ? urlActuelle : undefined;
      },
    };
  }

  // ------------------------------------------------------------------ boîtes de dialogue

  function dialogue(titre, sousTitre) {
    const d = document.createElement("dialog");
    d.innerHTML = `
      <div class="dialogue-tete">
        <div><h2>${esc(titre)}</h2>${sousTitre ? `<p>${esc(sousTitre)}</p>` : ""}</div>
        <button type="button" class="fermer" aria-label="Fermer">×</button>
      </div>
      <form>
        <div class="dialogue-corps"></div>
        <div class="dialogue-pied"></div>
      </form>`;
    $(".fermer", d).addEventListener("click", () => d.close());
    d.addEventListener("close", () => d.remove());
    document.body.append(d);
    d.showModal();
    return { d, form: $("form", d), corps: $(".dialogue-corps", d), pied: $(".dialogue-pied", d) };
  }

  function boutonCharge(bouton, enCours) {
    bouton.disabled = enCours;
    bouton.classList.toggle("charge", enCours);
  }

  function afficherErreur(zone, texte) {
    zone.hidden = !texte;
    zone.textContent = texte || "";
  }

  const champ = (id, libelle, controle, aide = "", classe = "") =>
    `<div class="champ ${classe}"><label for="${id}">${esc(libelle)}</label>${controle}${aide ? `<small>${aide}</small>` : ""}</div>`;
  const options = (dico, choisie = "") => Object.entries(dico).map(([v, l]) => `<option value="${v}"${v === choisie ? " selected" : ""}>${esc(l)}</option>`).join("");

  // ------------------------------------------------------------------ biens (ajout, modification)

  function ouvrirBien(bien) {
    const proprietaires = etat.utilisateurs.filter((u) => u.role === "PROPRIETAIRE");
    const verifies = proprietaires.filter((p) => p.pieceVerifiee);
    if (!bien && verifies.length === 0) {
      message("Inscrivez d'abord un propriétaire et vérifiez sa pièce : un bien appartient toujours à un propriétaire vérifié.", true);
      etat.onglet = "utilisateurs";
      etat.filtre = "proprietaires";
      rendre();
      return;
    }
    const figé = bien && (bien.statutBien === "RESERVE" || bien.statutBien === "LOUE");
    const { d, form, corps, pied } = dialogue(bien ? "Modifier le bien" : "Ajouter un bien", bien ? bien.titre : "Il sera visible par les clients dès qu'il est disponible.");

    const optionsProprietaires =
      (bien ? "" : '<option value="">Choisir un propriétaire…</option>') +
      proprietaires
        .map((p) => `<option value="${p.id}"${bien && bien.proprietaire.id === p.id ? " selected" : ""}${p.pieceVerifiee ? "" : " disabled"}>${esc(nom(p))}${p.pieceVerifiee ? "" : " (pièce à vérifier)"}</option>`)
        .join("");

    corps.innerHTML = `
      <div class="champ"><span class="etiquette">Photo du bien</span><div data-photo></div></div>
      <div class="grille-champs">
        ${champ("b-titre", "Titre", `<input id="b-titre" name="titre" required maxlength="255" value="${esc(bien?.titre)}" placeholder="Appartement lumineux à Cocody">`, "", "pleine")}
        ${champ("b-type", "Type de bien", `<select id="b-type" name="type" required>${options(TYPES_BIEN, bien?.type || "APPARTEMENT")}</select>`)}
        ${champ("b-prix", "Loyer mensuel (FCFA)", `<input id="b-prix" name="prix" type="number" required min="1" step="1" value="${esc(bien?.prix)}" inputmode="numeric">`)}
        ${champ("b-prop", "Propriétaire", `<select id="b-prop" name="proprietaireId" required>${optionsProprietaires}</select>`, "Seuls les propriétaires à la pièce vérifiée peuvent être choisis.", "pleine")}
        ${champ("b-ville", "Ville", `<input id="b-ville" name="ville" maxlength="100" value="${esc(bien?.ville)}" placeholder="Abidjan">`)}
        ${champ("b-quartier", "Quartier", `<input id="b-quartier" name="quartier" maxlength="100" value="${esc(bien?.quartier)}" placeholder="Cocody Angré">`)}
        ${champ("b-adresse", "Adresse", `<input id="b-adresse" name="adresse" required maxlength="255" value="${esc(bien?.adresse)}">`, "", "pleine")}
        ${champ("b-pieces", "Nombre de pièces", `<input id="b-pieces" name="nbrpiece" type="number" min="1" step="1" value="${esc(bien?.nbrpiece)}">`)}
        ${champ("b-surface", "Surface (m²)", `<input id="b-surface" name="surface" type="number" min="1" step="any" value="${esc(bien?.surface)}">`)}
        ${champ("b-desc", "Description", `<textarea id="b-desc" name="description">${esc(bien?.description)}</textarea>`, "", "pleine")}
        ${champ(
          "b-statut",
          "Disponibilité",
          `<select id="b-statut" name="statutBien"${figé ? " disabled" : ""}>${figé ? `<option>${esc(STATUTS_BIEN[bien.statutBien][0])}</option>` : options({ DISPONIBLE: "Disponible", MAINTENANCE: "En maintenance (masqué des clients)" }, bien?.statutBien === "MAINTENANCE" ? "MAINTENANCE" : "DISPONIBLE")}</select>`,
          figé ? "Réservé et Loué sont gérés automatiquement par les locations." : "",
          "pleine",
        )}
      </div>
      <div class="erreur" data-erreur hidden></div>`;
    pied.innerHTML = `<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn btn-primary">${bien ? "Enregistrer" : "Ajouter le bien"}</button>`;
    $("[data-fermer]", pied).addEventListener("click", () => d.close());

    const photo = choixImage($("[data-photo]", corps), { libelle: "Photo du bien", urlActuelle: bien?.image, retirable: true });
    const zoneErreur = $("[data-erreur]", corps);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bouton = $("[type=submit]", pied);
      afficherErreur(zoneErreur, "");
      boutonCharge(bouton, true);
      try {
        const f = new FormData(form);
        const image = await photo.valeur();
        const requete = {
          administrateurId: etat.admin.id,
          proprietaireId: Number(f.get("proprietaireId")),
          titre: String(f.get("titre")).trim(),
          description: vide(f.get("description")),
          ville: vide(f.get("ville")),
          quartier: vide(f.get("quartier")),
          adresse: String(f.get("adresse")).trim(),
          type: f.get("type"),
          nbrpiece: nombre(f.get("nbrpiece")),
          surface: nombre(f.get("surface")),
          prix: Number(f.get("prix")),
          image,
        };
        if (!figé) requete.statutBien = f.get("statutBien");
        if (bien) await api.modifierBien(bien.id, requete);
        else await api.creerBien(requete);
        d.close();
        message(bien ? "Bien modifié." : "Bien ajouté.");
        await chargerDonnees();
      } catch (err) {
        afficherErreur(zoneErreur, err.message);
        boutonCharge(bouton, false);
      }
    });
  }

  async function supprimerBien(id) {
    const bien = etat.biens.find((b) => b.id === id);
    if (!bien || !window.confirm(`Supprimer « ${bien.titre} » ?\nCette action est définitive.`)) return;
    try {
      await api.supprimerBien(id);
      message("Bien supprimé.");
      await chargerDonnees();
    } catch (e) {
      message(e.message, true);
    }
  }

  // ------------------------------------------------------------------ utilisateurs : pièce d'identité

  function etatPiece(u) {
    if (u.pieceVerifiee) return ["Vérifiée", "ok"];
    const complet = u.typePiece && aTexte(u.numeroPiece) && aTexte(u.documentRecto) && aTexte(u.documentVerso);
    return complet ? ["À vérifier", "attente"] : ["Incomplète", "non"];
  }

  function ouvrirPiece(id) {
    const u = etat.utilisateurs.find((x) => x.id === id);
    if (!u) return;
    const { d, form, corps, pied } = dialogue(`Pièce de ${nom(u)}`, `${ROLES[u.role]} · ${u.email}`);
    corps.innerHTML = `
      <div class="grille-champs">
        ${champ("p-type", "Type de pièce", `<select id="p-type" name="typePiece"><option value="">—</option>${options(TYPES_PIECE, u.typePiece || "")}</select>`)}
        ${champ("p-numero", "Numéro de la pièce", `<input id="p-numero" name="numeroPiece" maxlength="100" value="${esc(u.numeroPiece)}">`)}
      </div>
      <div class="deux-pieces">
        <div class="champ"><span class="etiquette">Recto</span><div data-recto></div></div>
        <div class="champ"><span class="etiquette">Verso</span><div data-verso></div></div>
      </div>
      <p class="aide" data-aide></p>
      <div class="erreur" data-erreur hidden></div>`;
    pied.innerHTML = `
      <button type="button" class="btn" data-fermer>Fermer</button>
      <button type="button" class="btn" data-enregistrer hidden>Enregistrer sans vérifier</button>
      <button type="submit" class="btn btn-primary" data-verifier${u.pieceVerifiee ? " hidden" : ""}>Vérifier la pièce</button>`;
    $("[data-fermer]", pied).addEventListener("click", () => d.close());

    const type = $("#p-type", corps);
    const numero = $("#p-numero", corps);
    const aide = $("[data-aide]", corps);
    const zoneErreur = $("[data-erreur]", corps);
    const boutonEnregistrer = $("[data-enregistrer]", pied);
    const boutonVerifier = $("[data-verifier]", pied);
    const options_ = { onChange: () => majEtat() };
    const recto = choixImage($("[data-recto]", corps), { ...options_, libelle: "Recto de la pièce", urlActuelle: u.documentRecto });
    const verso = choixImage($("[data-verso]", corps), { ...options_, libelle: "Verso de la pièce", urlActuelle: u.documentVerso });

    const modifie = () => type.value !== (u.typePiece || "") || numero.value.trim() !== (u.numeroPiece || "") || Boolean(recto.fichier()) || Boolean(verso.fichier());

    function majEtat() {
      const manque = [];
      if (!type.value) manque.push("le type de pièce");
      if (!numero.value.trim()) manque.push("le numéro");
      if (!recto.aImage()) manque.push("le recto");
      if (!verso.aImage()) manque.push("le verso");
      const change = modifie();
      boutonEnregistrer.hidden = !change;
      boutonVerifier.disabled = manque.length > 0;
      boutonVerifier.textContent = change ? "Enregistrer et vérifier" : "Vérifier la pièce";
      if (u.pieceVerifiee) {
        aide.className = change ? "aide alerte" : "aide";
        aide.textContent = change
          ? "Attention : enregistrer ces changements annule la vérification, la pièce devra être contrôlée de nouveau."
          : "Cette pièce est vérifiée. Vous pouvez encore remplacer un scan ou corriger le numéro.";
        boutonEnregistrer.textContent = "Enregistrer (annule la vérification)";
      } else {
        aide.className = "aide";
        aide.textContent = manque.length
          ? `Pour vérifier la pièce, il manque : ${manque.join(", ")}. Le recto et le verso sont tous deux obligatoires.`
          : "Comparez les scans avec les informations du compte, puis vérifiez la pièce.";
        boutonEnregistrer.textContent = "Enregistrer sans vérifier";
      }
    }
    type.addEventListener("change", majEtat);
    numero.addEventListener("input", majEtat);
    majEtat();

    async function enregistrer() {
      const [documentRecto, documentVerso] = [await recto.valeur(), await verso.valeur()];
      return api.modifierProfil(u.id, {
        nom: u.nom,
        prenom: u.prenom,
        tel: u.tel,
        adresse: vide(u.adresse),
        typePiece: type.value || undefined,
        numeroPiece: vide(numero.value),
        documentRecto,
        documentVerso,
      });
    }

    async function lancer(bouton, verifier) {
      afficherErreur(zoneErreur, "");
      boutonCharge(bouton, true);
      try {
        if (modifie()) await enregistrer();
        if (verifier) await api.verifierPiece(u.id);
        d.close();
        message(verifier ? `Pièce de ${nom(u)} vérifiée.` : "Pièce enregistrée.");
        await chargerDonnees();
      } catch (err) {
        afficherErreur(zoneErreur, err.message);
        boutonCharge(bouton, false);
        majEtat();
      }
    }
    boutonEnregistrer.addEventListener("click", () => lancer(boutonEnregistrer, false));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      // pièce déjà vérifiée : la touche Entrée ne doit pas re-vérifier sans contrôle
      if (u.pieceVerifiee || boutonVerifier.disabled) return;
      lancer(boutonVerifier, true);
    });
  }

  // ------------------------------------------------------------------ utilisateurs : inscription

  function ouvrirInscription() {
    const { d, form, corps, pied } = dialogue("Inscrire un utilisateur", "La personne pourra ensuite se connecter avec ces identifiants.");
    corps.innerHTML = `
      <div class="grille-champs">
        ${champ("r-role", "Type de compte", `<select id="r-role" name="role"><option value="CLIENT">Client : loue des biens</option><option value="PROPRIETAIRE">Propriétaire : possède des biens</option><option value="ADMIN">Administrateur : gère la plateforme</option></select>`, "", "pleine")}
        <p class="aide alerte pleine" data-aide-admin hidden>Un administrateur peut tout faire : ajouter des biens, vérifier les pièces, valider les paiements et créer d'autres administrateurs. Il n'a pas de pièce d'identité à fournir.</p>
        ${champ("r-prenom", "Prénom", `<input id="r-prenom" name="prenom" required maxlength="255" autocomplete="off">`)}
        ${champ("r-nom", "Nom", `<input id="r-nom" name="nom" required maxlength="255" autocomplete="off">`)}
        ${champ("r-email", "E-mail", `<input id="r-email" name="email" type="email" required maxlength="255" autocomplete="off">`)}
        ${champ("r-tel", "Téléphone", `<input id="r-tel" name="tel" type="tel" required maxlength="50" autocomplete="off">`)}
        ${champ("r-mdp", "Mot de passe", `<div class="ligne-champ"><input id="r-mdp" name="motDePasse" required minlength="8" maxlength="72" autocomplete="off"><button type="button" class="btn btn-petit" data-generer>Générer</button></div>`, "8 caractères au moins. Vous pourrez le copier à la fin pour le transmettre.", "pleine")}
        ${champ("r-adresse", "Adresse (facultatif)", `<input id="r-adresse" name="adresse" maxlength="255" autocomplete="off">`, "", "pleine")}
      </div>
      <div data-piece>
      <div class="grille-champs">
        ${champ("r-type", "Type de pièce", `<select id="r-type" name="typePiece" required>${options(TYPES_PIECE, "CNI")}</select>`)}
        ${champ("r-numero", "Numéro de la pièce", `<input id="r-numero" name="numeroPiece" required maxlength="100" autocomplete="off">`)}
      </div>
      <div class="deux-pieces">
        <div class="champ"><span class="etiquette">Recto de la pièce</span><div data-recto></div></div>
        <div class="champ"><span class="etiquette">Verso de la pièce</span><div data-verso></div></div>
      </div>
      <label class="case"><input type="checkbox" name="verifier" disabled><span>J'ai contrôlé la pièce : la marquer comme vérifiée tout de suite</span></label>
      <p class="aide" data-aide-verif>Disponible quand le recto et le verso sont ajoutés.</p>
      </div>
      <div class="erreur" data-erreur hidden></div>`;
    pied.innerHTML = `<button type="button" class="btn" data-fermer>Annuler</button><button type="submit" class="btn btn-primary">Inscrire</button>`;
    $("[data-fermer]", pied).addEventListener("click", () => d.close());

    const caseVerifier = $("[name=verifier]", corps);
    const aideVerif = $("[data-aide-verif]", corps);
    const zoneErreur = $("[data-erreur]", corps);
    const majVerif = () => {
      const pret = Boolean(recto.fichier() && verso.fichier());
      caseVerifier.disabled = !pret;
      if (!pret) caseVerifier.checked = false;
      aideVerif.textContent = pret ? "" : "Disponible quand le recto et le verso sont ajoutés.";
    };
    const recto = choixImage($("[data-recto]", corps), { libelle: "Recto de la pièce", onChange: majVerif });
    const verso = choixImage($("[data-verso]", corps), { libelle: "Verso de la pièce", onChange: majVerif });
    const choixRole = $("#r-role", corps);
    const blocPiece = $("[data-piece]", corps);
    const aideAdmin = $("[data-aide-admin]", corps);
    choixRole.addEventListener("change", () => {
      const estAdmin = choixRole.value === "ADMIN";
      blocPiece.hidden = estAdmin;
      aideAdmin.hidden = !estAdmin;
      // des champs désactivés ne sont ni contrôlés ni envoyés : un administrateur n'a pas de pièce
      blocPiece.querySelectorAll("input, select").forEach((el) => (el.disabled = estAdmin));
      if (!estAdmin) majVerif();
    });
    $("[data-generer]", corps).addEventListener("click", () => {
      $("#r-mdp", corps).value = motDePasseAleatoire();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bouton = $("[type=submit]", pied);
      afficherErreur(zoneErreur, "");
      boutonCharge(bouton, true);
      try {
        const f = new FormData(form);
        const role = f.get("role");
        const requete = {
          nom: String(f.get("nom")).trim(),
          prenom: String(f.get("prenom")).trim(),
          email: String(f.get("email")).trim(),
          motDePasse: String(f.get("motDePasse")),
          tel: String(f.get("tel")).trim(),
          adresse: vide(f.get("adresse")),
        };
        if (role !== "ADMIN") {
          requete.typePiece = f.get("typePiece");
          requete.numeroPiece = String(f.get("numeroPiece")).trim();
          requete.documentRecto = await recto.valeur();
          requete.documentVerso = await verso.valeur();
        }
        let cree = role === "ADMIN" ? await api.creerAdministrateur(requete) : role === "PROPRIETAIRE" ? await api.creerProprietaire(requete) : await api.inscrireClient(requete);
        let avertissement = "";
        if (role !== "ADMIN" && caseVerifier.checked) {
          try {
            cree = await api.verifierPiece(cree.id);
          } catch (err) {
            avertissement = `Le compte est créé, mais la pièce n'a pas pu être vérifiée : ${err.message}`;
          }
        }
        etat.onglet = "utilisateurs";
        resumeInscription({ d, corps, pied, cree, motDePasse: requete.motDePasse, avertissement });
        await chargerDonnees();
      } catch (err) {
        afficherErreur(zoneErreur, err.message);
        boutonCharge(bouton, false);
      }
    });
  }

  function resumeInscription({ d, corps, pied, cree, motDePasse, avertissement }) {
    corps.innerHTML = `
      <div class="recap">
        <strong>${esc(nom(cree))} est inscrit${cree.role === "ADMIN" ? " comme administrateur" : cree.role === "PROPRIETAIRE" ? " comme propriétaire" : " comme client"}.</strong>
        <span>Identifiant : <code>${esc(cree.email)}</code></span>
        <span>Mot de passe : <code>${esc(motDePasse)}</code></span>
        ${cree.role === "ADMIN" ? "" : `<span>Pièce : <span class="badge ${cree.pieceVerifiee ? "ok" : "attente"}">${cree.pieceVerifiee ? "Vérifiée" : "À vérifier"}</span></span>`}
      </div>
      ${avertissement ? `<div class="erreur">${esc(avertissement)}</div>` : ""}
      <p class="aide">Notez le mot de passe maintenant : il ne sera plus affiché.</p>`;
    pied.innerHTML = `<button type="button" class="btn" data-copier>Copier les identifiants</button><button type="button" class="btn" data-autre>Inscrire un autre</button><button type="button" class="btn btn-primary" data-fermer>Terminer</button>`;
    $("[data-fermer]", pied).addEventListener("click", () => d.close());
    $("[data-autre]", pied).addEventListener("click", () => {
      d.close();
      ouvrirInscription();
    });
    $("[data-copier]", pied).addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(`Identifiant : ${cree.email}\nMot de passe : ${motDePasse}`);
        message("Identifiants copiés.");
      } catch {
        message("Copie impossible : sélectionnez le texte à la main.", true);
      }
    });
    // le formulaire a disparu : le bouton « Terminer » ne doit pas soumettre
    $("form", d).addEventListener("submit", (e) => e.preventDefault());
  }

  // ------------------------------------------------------------------ affichage

  function rendreConnexion(racine) {
    racine.innerHTML = `
      <div class="connexion">
        <form class="connexion-carte">
          <div class="marque">${LOGO}Atrium</div>
          <h1>Espace administrateur</h1>
          <p class="aide">Ajoutez des biens, inscrivez des utilisateurs, vérifiez leurs pièces et validez les paiements.</p>
          ${champ("c-email", "E-mail", '<input id="c-email" name="email" type="email" required autocomplete="username">')}
          ${champ("c-mdp", "Mot de passe", '<input id="c-mdp" name="motDePasse" type="password" required autocomplete="current-password">')}
          <div class="erreur" data-erreur hidden></div>
          <button type="submit" class="btn btn-primary" style="width:100%;margin-top:1.25rem">Se connecter</button>
          <p class="aide">Pas encore de compte administrateur ? Le premier est créé au démarrage du serveur (<code>app.admin.email</code> et <code>app.admin.password</code> dans <code>application.properties</code>).</p>
        </form>
      </div>`;
    const form = $("form", racine);
    const zoneErreur = $("[data-erreur]", racine);
    $("#c-email", racine).focus();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bouton = $("[type=submit]", form);
      afficherErreur(zoneErreur, "");
      boutonCharge(bouton, true);
      try {
        const f = new FormData(form);
        const utilisateur = await api.connexion(String(f.get("email")).trim(), String(f.get("motDePasse")));
        if (utilisateur.role !== "ADMIN") throw new Error("Ce compte n'est pas administrateur. Cette interface est réservée aux administrateurs.");
        etat.admin = utilisateur;
        ecrireSession(utilisateur);
        chargerDonnees();
      } catch (err) {
        afficherErreur(zoneErreur, err.message);
        boutonCharge(bouton, false);
      }
    });
  }

  function carteBien(b) {
    const [libelleStatut, classeStatut] = STATUTS_BIEN[b.statutBien] || [b.statutBien, ""];
    const lieu = [b.quartier, b.ville].filter(Boolean).join(", ");
    return `
      <article class="bien">
        <div class="bien-photo" data-photo="${b.id}">
          <span class="badge ${classeStatut}">${esc(libelleStatut)}</span>
        </div>
        <div class="bien-corps">
          <h3>${esc(b.titre)}</h3>
          <p class="meta">${esc(TYPES_BIEN[b.type] || b.type)}${lieu ? ` · ${esc(lieu)}` : ""}</p>
          <p class="meta">Propriétaire : ${esc(nom(b.proprietaire))}</p>
          <p class="prix">${esc(fcfa(b.prix))} <small>par mois</small></p>
        </div>
        <div class="bien-actions">
          <button type="button" class="btn btn-petit" data-action="modifier-bien" data-id="${b.id}">Modifier</button>
          <button type="button" class="btn btn-petit btn-danger" data-action="supprimer-bien" data-id="${b.id}">Supprimer</button>
        </div>
      </article>`;
  }

  /** Les photos sont posées avec le DOM (pas de HTML) : une URL étrange ne peut rien casser. */
  function poserPhotos(racine) {
    racine.querySelectorAll("[data-photo]").forEach((zone) => {
      const bien = etat.biens.find((b) => b.id === Number(zone.dataset.photo));
      if (bien && urlUtilisable(bien.image)) {
        const img = new Image();
        img.alt = bien.titre;
        img.loading = "lazy";
        img.src = bien.image;
        img.onerror = () => img.replaceWith(sansPhoto());
        zone.prepend(img);
      } else {
        zone.prepend(sansPhoto());
      }
    });
  }
  function sansPhoto() {
    const bloc = document.createElement("div");
    bloc.className = "sans-photo";
    bloc.innerHTML = `${ICONE_BATIMENT}<span>Pas de photo</span>`;
    return bloc;
  }

  function contenuBiens() {
    const verifies = etat.utilisateurs.filter((u) => u.role === "PROPRIETAIRE" && u.pieceVerifiee);
    const sansProprietaire = verifies.length === 0
      ? `<div class="bandeau"><span>Pour ajouter un bien, il faut d'abord un <strong>propriétaire dont la pièce est vérifiée</strong>.</span><button type="button" class="btn btn-petit" data-action="inscrire">Inscrire un propriétaire</button></div>`
      : "";
    const liste = etat.biens.length
      ? `<div class="biens">${etat.biens.map(carteBien).join("")}</div>`
      : `<div class="vide"><strong>Aucun bien pour le moment</strong>Ajoutez le premier avec le bouton « Ajouter un bien ».</div>`;
    return `
      <div class="barre">
        <div><h2>Biens</h2><p>${etat.biens.length} bien${etat.biens.length > 1 ? "s" : ""} enregistré${etat.biens.length > 1 ? "s" : ""}</p></div>
        <button type="button" class="btn btn-primary" data-action="ajouter-bien">Ajouter un bien</button>
      </div>
      ${sansProprietaire}${liste}`;
  }

  const FILTRES = {
    tous: ["Tous", (u) => u.role !== "ADMIN"],
    verifier: ["Pièces à vérifier", (u) => u.role !== "ADMIN" && !u.pieceVerifiee],
    proprietaires: ["Propriétaires", (u) => u.role === "PROPRIETAIRE"],
    clients: ["Clients", (u) => u.role === "CLIENT"],
    administrateurs: ["Administrateurs", (u) => u.role === "ADMIN"],
  };
  const gens = () => etat.utilisateurs.filter((u) => u.role !== "ADMIN");

  function lignesUtilisateurs() {
    const q = etat.recherche.trim().toLowerCase();
    const liste = etat.utilisateurs
      .filter(FILTRES[etat.filtre][1])
      .filter((u) => !q || `${u.prenom} ${u.nom} ${u.email} ${u.tel}`.toLowerCase().includes(q))
      .sort((a, b) => Number(a.pieceVerifiee) - Number(b.pieceVerifiee) || b.id - a.id);
    if (!liste.length) {
      return `<div class="vide"><strong>Aucun utilisateur</strong>${q || etat.filtre !== "tous" ? "Changez le filtre ou la recherche." : "Inscrivez le premier avec le bouton « Inscrire un utilisateur »."}</div>`;
    }
    const lignes = liste
      .map((u) => {
        if (u.role === "ADMIN") {
          return `
        <tr>
          <td><strong>${esc(nom(u))}</strong>${u.id === etat.admin.id ? ' <span class="badge ok">vous</span>' : ""}<div class="sous">${esc(u.email)} · ${esc(u.tel)}</div></td>
          <td><span class="badge info">${esc(ROLES[u.role])}</span></td>
          <td>—</td><td>—</td><td class="droite"></td>
        </tr>`;
        }
        const [libelle, classe] = etatPiece(u);
        return `
        <tr>
          <td><strong>${esc(nom(u))}</strong><div class="sous">${esc(u.email)} · ${esc(u.tel)}</div></td>
          <td><span class="badge info">${esc(ROLES[u.role])}</span></td>
          <td>${u.typePiece ? esc(TYPES_PIECE[u.typePiece]) : "—"}<div class="sous">${esc(u.numeroPiece || "")}</div></td>
          <td><span class="badge ${classe}">${esc(libelle)}</span></td>
          <td class="droite"><button type="button" class="btn btn-petit${u.pieceVerifiee ? "" : " btn-primary"}" data-action="piece" data-id="${u.id}">${u.pieceVerifiee ? "Voir la pièce" : libelle === "Incomplète" ? "Compléter" : "Vérifier la pièce"}</button></td>
        </tr>`;
      })
      .join("");
    return `<div class="tableau-cadre"><table class="table-cartes"><thead><tr><th>Utilisateur</th><th>Compte</th><th>Pièce</th><th>État</th><th class="droite">Action</th></tr></thead><tbody>${lignes}</tbody></table></div>`;
  }

  function contenuUtilisateurs() {
    const pastilles = Object.entries(FILTRES)
      .map(([cle, [libelle, test]]) => `<button type="button" class="pastille" aria-pressed="${etat.filtre === cle}" data-action="filtre" data-valeur="${cle}">${esc(libelle)} (${etat.utilisateurs.filter(test).length})</button>`)
      .join("");
    return `
      <div class="barre">
        <div><h2>Utilisateurs</h2><p>Les clients s'inscrivent aussi seuls ; vous inscrivez les propriétaires et les administrateurs, et vous vérifiez toutes les pièces.</p></div>
        <button type="button" class="btn btn-primary" data-action="inscrire">Inscrire un utilisateur</button>
      </div>
      <details class="aide-comptes">
        <summary>Comment créer des comptes ?</summary>
        <ul>
          <li><strong>Client</strong> : il s'inscrit seul sur le site (page « Inscription »), ou vous l'inscrivez ici avec le bouton ci-dessus.</li>
          <li><strong>Propriétaire</strong> : c'est vous qui l'inscrivez ici (type de compte « Propriétaire »). Vérifiez ensuite sa pièce pour pouvoir lui attribuer des biens.</li>
          <li><strong>Administrateur</strong> : un administrateur peut en créer d'autres ici (type de compte « Administrateur », sans pièce d'identité). Le tout premier est créé au démarrage du serveur, avec les lignes <code>app.admin.*</code> de <code>application.properties</code>.</li>
        </ul>
      </details>
      <div class="filtres">${pastilles}<input type="search" placeholder="Rechercher un nom, un e-mail…" aria-label="Rechercher un utilisateur" value="${esc(etat.recherche)}" data-recherche></div>
      <div data-lignes>${lignesUtilisateurs()}</div>`;
  }

  const FILTRES_PAIEMENTS = {
    attente: ["À valider", (p) => p.statut === "EN_ATTENTE"],
    valides: ["Validés", (p) => p.statut === "VALIDE"],
    rejetes: ["Rejetés", (p) => p.statut === "REJETE"],
    tous: ["Tous", () => true],
  };
  const nbAValider = () => etat.paiements.filter((p) => p.statut === "EN_ATTENTE").length;

  function lignesPaiements() {
    const liste = etat.paiements.filter(FILTRES_PAIEMENTS[etat.filtrePaiements][1]);
    if (!liste.length) {
      return `<div class="vide"><strong>${etat.filtrePaiements === "attente" ? "Aucun paiement à valider" : "Aucun paiement"}</strong>${
        etat.filtrePaiements === "attente" ? "Les paiements enregistrés par les clients apparaîtront ici." : "Changez de filtre pour voir les autres."
      }</div>`;
    }
    const lignes = liste
      .map((p) => {
        const [libelle, classe] = STATUTS_PAIEMENT[p.statut] || [p.statut, ""];
        const titreBien = p.location && p.location.bien ? p.location.bien.titre : "";
        const actions =
          p.statut === "EN_ATTENTE"
            ? `<button type="button" class="btn btn-petit btn-primary" data-action="valider-paiement" data-id="${p.id}">Valider</button>
               <button type="button" class="btn btn-petit btn-danger" data-action="rejeter-paiement" data-id="${p.id}">Rejeter</button>`
            : "";
        return `
        <tr>
          <td><strong>${esc(TYPES_PAIEMENT[p.typePaiement] || p.typePaiement)}</strong>${p.numeroEcheance ? `<div class="sous">Échéance n°${esc(p.numeroEcheance)}</div>` : ""}</td>
          <td><strong>${esc(nom(p.utilisateur))}</strong><div class="sous">Location n°${esc(p.locationId)}${titreBien ? ` · ${esc(titreBien)}` : ""}</div></td>
          <td><strong>${esc(fcfa(p.montantVerse))}</strong><div class="sous">${esc(MODES_PAIEMENT[p.modePaiement] || p.modePaiement)} · ${esc(dateFr(p.datePaiement))}</div></td>
          <td><span class="badge ${classe}">${esc(libelle)}</span>${p.referenceRecu ? `<div class="sous">Reçu <code>${esc(p.referenceRecu)}</code></div>` : ""}</td>
          <td class="droite actions-ligne">${actions}</td>
        </tr>`;
      })
      .join("");
    return `<div class="tableau-cadre"><table class="table-cartes"><thead><tr><th>Paiement</th><th>Client</th><th>Montant</th><th>État</th><th class="droite">Action</th></tr></thead><tbody>${lignes}</tbody></table></div>`;
  }

  function contenuPaiements() {
    const enAttente = etat.paiements.filter((p) => p.statut === "EN_ATTENTE");
    const total = enAttente.reduce((somme, p) => somme + Number(p.montantVerse), 0);
    const pastilles = Object.entries(FILTRES_PAIEMENTS)
      .map(([cle, [libelle, test]]) => `<button type="button" class="pastille" aria-pressed="${etat.filtrePaiements === cle}" data-action="filtre-paiement" data-valeur="${cle}">${esc(libelle)} (${etat.paiements.filter(test).length})</button>`)
      .join("");
    const sousTitre = enAttente.length
      ? `${enAttente.length} paiement${enAttente.length > 1 ? "s" : ""} à valider · ${fcfa(total)}`
      : "Aucun paiement en attente";
    return `
      <div class="barre">
        <div><h2>Paiements</h2><p>${esc(sousTitre)}</p></div>
        <button type="button" class="btn" data-action="recharger-paiements">Actualiser</button>
      </div>
      ${etat.erreurPaiements ? `<div class="erreur">Impossible de charger les paiements : ${esc(etat.erreurPaiements)}</div>` : ""}
      <div class="filtres">${pastilles}</div>
      <div data-paiements>${lignesPaiements()}</div>
      <p class="aide">Valider un paiement génère son reçu. Quand le contrat est signé et que la caution et l'avance sont validées, la location devient active automatiquement.</p>`;
  }

  async function traiterPaiement(bouton, id, valider) {
    const p = etat.paiements.find((x) => x.id === id);
    if (!p) return;
    if (!valider && !window.confirm(`Rejeter ce paiement de ${fcfa(p.montantVerse)} (${nom(p.utilisateur)}) ?`)) return;
    boutonCharge(bouton, true);
    try {
      const resultat = valider ? await api.validerPaiement(id) : await api.rejeterPaiement(id);
      message(valider ? `Paiement validé${resultat && resultat.referenceRecu ? ` · reçu ${resultat.referenceRecu}` : ""}.` : "Paiement rejeté.");
      await chargerPaiements();
      rendre();
    } catch (e) {
      message(e.message, true);
      boutonCharge(bouton, false);
    }
  }

  function rendre() {
    const racine = $("#app");
    if (!etat.admin) return rendreConnexion(racine);

    const aVerifier = gens().filter((u) => !u.pieceVerifiee).length;
    const aValider = nbAValider();
    let contenu;
    if (etat.chargement && !etat.biens.length && !etat.utilisateurs.length) contenu = '<div class="chargement">Chargement…</div>';
    else if (etat.erreur) contenu = `<div class="erreur">${esc(etat.erreur)}</div><p style="margin-top:1rem"><button type="button" class="btn" data-action="recharger">Réessayer</button></p>`;
    else contenu = etat.onglet === "biens" ? contenuBiens() : etat.onglet === "paiements" ? contenuPaiements() : contenuUtilisateurs();

    racine.innerHTML = `
      <header class="entete"><div class="entete-contenu">
        <div class="marque">${LOGO}<span>Atrium <small>Administration</small></span></div>
        <div class="qui"><span>${esc(nom(etat.admin))}</span><button type="button" class="btn btn-petit" data-action="deconnexion">Se déconnecter</button></div>
      </div></header>
      <nav class="onglets" role="tablist" aria-label="Sections">
        <button type="button" class="onglet" role="tab" aria-selected="${etat.onglet === "biens"}" data-action="onglet" data-valeur="biens">Biens</button>
        <button type="button" class="onglet" role="tab" aria-selected="${etat.onglet === "utilisateurs"}" data-action="onglet" data-valeur="utilisateurs">Utilisateurs${aVerifier ? `<span class="compteur" title="Pièces à vérifier">${aVerifier}</span>` : ""}</button>
        <button type="button" class="onglet" role="tab" aria-selected="${etat.onglet === "paiements"}" data-action="onglet" data-valeur="paiements">Paiements${aValider ? `<span class="compteur" title="Paiements à valider">${aValider}</span>` : ""}</button>
      </nav>
      <main role="tabpanel">${contenu}</main>`;
    poserPhotos(racine);
  }

  // ------------------------------------------------------------------ événements

  document.addEventListener("click", (e) => {
    const cible = e.target.closest("[data-action]");
    if (!cible || !$("#app").contains(cible)) return;
    const id = Number(cible.dataset.id);
    switch (cible.dataset.action) {
      case "deconnexion":
        etat.admin = null;
        etat.biens = [];
        etat.utilisateurs = [];
        etat.paiements = [];
        etat.onglet = "biens";
        etat.filtre = "tous";
        etat.recherche = "";
        etat.filtrePaiements = "attente";
        ecrireSession(null);
        rendre();
        break;
      case "onglet":
        etat.onglet = cible.dataset.valeur;
        rendre();
        break;
      case "filtre":
        etat.filtre = cible.dataset.valeur;
        rendre();
        break;
      case "recharger":
        chargerDonnees();
        break;
      case "recharger-paiements":
        chargerPaiements().then(() => {
          rendre();
          message("Liste des paiements actualisée.");
        });
        break;
      case "filtre-paiement":
        etat.filtrePaiements = cible.dataset.valeur;
        rendre();
        break;
      case "valider-paiement":
        traiterPaiement(cible, id, true);
        break;
      case "rejeter-paiement":
        traiterPaiement(cible, id, false);
        break;
      case "ajouter-bien":
        ouvrirBien(null);
        break;
      case "modifier-bien":
        ouvrirBien(etat.biens.find((b) => b.id === id) || null);
        break;
      case "supprimer-bien":
        supprimerBien(id);
        break;
      case "inscrire":
        ouvrirInscription();
        break;
      case "piece":
        ouvrirPiece(id);
        break;
    }
  });

  document.addEventListener("input", (e) => {
    if (!e.target.matches("[data-recherche]")) return;
    etat.recherche = e.target.value;
    $("[data-lignes]").innerHTML = lignesUtilisateurs();
  });

  if (etat.admin) chargerDonnees();
  else rendre();
})();
