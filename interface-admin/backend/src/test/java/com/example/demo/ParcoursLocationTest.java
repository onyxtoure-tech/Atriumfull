package com.example.demo;

import com.example.demo.entity.Utilisateur;
import com.example.demo.enums.Role;
import com.example.demo.repository.UtilisateurRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Teste le parcours complet sur une base H2 en mémoire (aucun MySQL nécessaire) :
 * création du propriétaire et ajout du bien par un ADMIN, inscription et vérification de pièce (recto + verso),
 * choix du bien, contrat, caution + avance validées par un ADMIN, signature, loyers, fin de location.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:testimmo;DB_CLOSE_DELAY=-1",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.seed.enabled=false"
})
class ParcoursLocationTest {

    private static final String MOT_DE_PASSE = "Passw0rd!";
    private static final AtomicLong SEQUENCE = new AtomicLong(System.currentTimeMillis());

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private UtilisateurRepository utilisateurRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private MockMvc mvc;

    @BeforeEach
    void preparer() {
        mvc = MockMvcBuilders.webAppContextSetup(context).build();
    }

    // ------------------------------------------------------------------ les tests

    @Test
    void parcoursCompletChoixDuBienContratPuisPaiements() throws Exception {
        Compte admin = creerAdmin();
        Compte proprio = creerProprietaire(admin);
        Compte client = inscrire();
        Compte autre = inscrire();

        // Seul un ADMIN ajoute un bien : un CLIENT est refusé (403)
        verifier(403, post("/api/biens", bienJson(client.id(), proprio.id(), 250000)));

        // Le propriétaire doit d'abord avoir sa pièce vérifiée par un ADMIN
        verifier(409, post("/api/biens", bienJson(admin.id(), proprio.id(), 250000)));
        verifier(403, put(verifierPiece(client.id(), proprio.id()))); // un CLIENT ne peut pas vérifier
        verifier(200, put(verifierPiece(admin.id(), proprio.id())));

        // Un CLIENT ne peut pas être propriétaire d'un bien
        verifier(200, put(verifierPiece(admin.id(), client.id())));
        verifier(409, post("/api/biens", bienJson(admin.id(), client.id(), 250000)));

        Rep bien = post("/api/biens", bienJson(admin.id(), proprio.id(), 250000));
        verifier(201, bien);
        long bienId = idRacine(bien.corps());
        assertTrue(bien.corps().contains("\"statutBien\":\"DISPONIBLE\""), bien.corps());

        // Le PROPRIETAIRE ne peut ni modifier ni supprimer son bien (403)
        verifier(403, putJson("/api/biens/" + bienId, bienJson(proprio.id(), proprio.id(), 260000)));
        verifier(403, supprimer("/api/biens/" + bienId + "?administrateurId=" + proprio.id()));

        // Le bien apparaît dans le catalogue des biens disponibles
        Rep catalogue = get("/api/biens?statut=DISPONIBLE&size=100");
        verifier(200, catalogue);
        assertTrue(catalogue.corps().contains("Appartement test parcours"), catalogue.corps());

        // Un client dont la pièce n'est pas vérifiée ne peut pas louer
        verifier(409, post("/api/locations", locationJson(autre.id(), bienId)));
        verifier(200, put(verifierPiece(admin.id(), autre.id())));

        // Un PROPRIETAIRE ne peut pas louer
        verifier(403, post("/api/locations", locationJson(proprio.id(), bienId)));

        // 1. Choix du bien : location EN_ATTENTE, bien RESERVE
        Rep location = post("/api/locations", locationJson(client.id(), bienId));
        verifier(201, location);
        long locationId = idRacine(location.corps());
        assertTrue(location.corps().contains("\"statutLocation\":\"EN_ATTENTE\""), location.corps());
        assertTrue(get("/api/biens/" + bienId).corps().contains("\"statutBien\":\"RESERVE\""));

        // Un autre client ne peut plus choisir ce bien
        verifier(409, post("/api/locations", locationJson(autre.id(), bienId)));

        String base = "/api/locations/" + locationId;

        // Pas de paiement tant que le contrat n'existe pas
        verifier(409, post(base + "/paiements", paiementJson(client.id(), "CAUTION", null, 500000)));

        // 2. Contrat (un seul par bien)
        Rep contrat = post(base + "/contrat", "{}");
        verifier(201, contrat);
        long contratId = idRacine(contrat.corps());
        assertTrue(contrat.corps().contains("\"referenceContrat\":\"CTR-"), contrat.corps());
        assertTrue(contrat.corps().contains("\"signeUtilisateur\":false"), contrat.corps());
        assertTrue(contrat.corps().contains("\"echeanceMois\":12"), contrat.corps());
        verifier(409, post(base + "/contrat", "{}"));
        verifier(200, get(base + "/contrat"));

        // Ni un tiers, ni le propriétaire ne peuvent enregistrer un paiement (le client de la location ou un ADMIN seulement)
        verifier(403, post(base + "/paiements", paiementJson(autre.id(), "CAUTION", null, 500000)));
        verifier(403, post(base + "/paiements", paiementJson(proprio.id(), "CAUTION", null, 500000)));

        // Les loyers ne se paient pas avant l'activation de la location
        verifier(409, post(base + "/paiements", paiementJson(client.id(), "LOYER", 1, 100000)));

        // 3. Caution : le plafond est respecté, puis le paiement est validé (par un ADMIN uniquement) avec un reçu
        verifier(409, post(base + "/paiements", paiementJson(client.id(), "CAUTION", null, 600000)));
        Rep caution = post(base + "/paiements", paiementJson(client.id(), "CAUTION", null, 500000));
        verifier(201, caution);
        assertTrue(caution.corps().contains("\"statut\":\"EN_ATTENTE\""), caution.corps());
        long cautionId = idRacine(caution.corps());
        verifier(403, put("/api/paiements/" + cautionId + "/valider?administrateurId=" + client.id()));
        verifier(403, put("/api/paiements/" + cautionId + "/valider?administrateurId=" + proprio.id()));
        Rep cautionValidee = put("/api/paiements/" + cautionId + "/valider?administrateurId=" + admin.id());
        verifier(200, cautionValidee);
        assertTrue(cautionValidee.corps().contains("\"referenceRecu\":\"REC-"), cautionValidee.corps());
        verifier(409, put("/api/paiements/" + cautionId + "/valider?administrateurId=" + admin.id()));

        // Avance : 2 mois x 250000
        Rep avance = post(base + "/paiements", paiementJson(client.id(), "AVANCE", null, 500000));
        verifier(201, avance);
        verifier(200, put("/api/paiements/" + idRacine(avance.corps()) + "/valider?administrateurId=" + admin.id()));

        // Caution et avance sont payées, mais le contrat n'est pas signé : la location reste EN_ATTENTE
        assertTrue(get(base).corps().contains("\"statutLocation\":\"EN_ATTENTE\""));

        // 4. Signature : la location passe EN_COURS et le bien LOUE
        Rep signe = put("/api/contrats/" + contratId + "/signer");
        verifier(200, signe);
        assertTrue(signe.corps().contains("\"signeUtilisateur\":true"), signe.corps());
        assertTrue(get(base).corps().contains("\"statutLocation\":\"EN_COURS\""));
        assertTrue(get("/api/biens/" + bienId).corps().contains("\"statutBien\":\"LOUE\""));
        verifier(409, put("/api/contrats/" + contratId + "/signer"));

        // 5. Loyers : paiements partiels acceptés, plafonnés au loyer de l'échéance ; un ADMIN peut aussi enregistrer
        verifier(201, post(base + "/paiements", paiementJson(client.id(), "LOYER", 1, 100000)));
        verifier(409, post(base + "/paiements", paiementJson(client.id(), "LOYER", 1, 200000)));
        verifier(201, post(base + "/paiements", paiementJson(admin.id(), "LOYER", 1, 150000)));
        verifier(400, post(base + "/paiements", paiementJson(client.id(), "LOYER", 13, 100000)));
        verifier(400, post(base + "/paiements", paiementJson(client.id(), "LOYER", null, 100000)));
        verifier(200, get(base + "/paiements"));

        // 6. Fin de la location : le bien redevient DISPONIBLE
        Rep fin = put(base + "/terminer");
        verifier(200, fin);
        assertTrue(fin.corps().contains("\"statutLocation\":\"TERMINEE\""), fin.corps());
        assertTrue(get("/api/biens/" + bienId).corps().contains("\"statutBien\":\"DISPONIBLE\""));

        // Conséquence du DBML (location.bien_id UNIQUE) : ce bien ne peut plus être loué une seconde fois
        verifier(409, post("/api/locations", locationJson(autre.id(), bienId)));
    }

    @Test
    void laVerificationExigeLeRectoEtLeVersoEtUnChangementDeScanLaRemetAZero() throws Exception {
        Compte admin = creerAdmin();
        Compte client = inscrireSansScan();

        // Sans recto ni verso : la vérification est refusée
        verifier(409, put(verifierPiece(admin.id(), client.id())));

        // Le recto seul ne suffit pas
        verifier(200, putJson("/api/utilisateurs/" + client.id(), profilJson(client, "scans/recto.jpg", null)));
        verifier(409, put(verifierPiece(admin.id(), client.id())));

        // Recto + verso : la vérification est acceptée
        verifier(200, putJson("/api/utilisateurs/" + client.id(), profilJson(client, "scans/recto.jpg", "scans/verso.jpg")));
        Rep verifie = put(verifierPiece(admin.id(), client.id()));
        verifier(200, verifie);
        assertTrue(verifie.corps().contains("\"pieceVerifiee\":true"), verifie.corps());

        // Changer un scan remet la vérification à zéro
        Rep modifie = putJson("/api/utilisateurs/" + client.id(),
                profilJson(client, "scans/nouveau-recto.jpg", "scans/verso.jpg"));
        verifier(200, modifie);
        assertTrue(modifie.corps().contains("\"pieceVerifiee\":false"), modifie.corps());

        // Modifier seulement le téléphone ne touche pas à la vérification
        verifier(200, put(verifierPiece(admin.id(), client.id())));
        Rep telephone = putJson("/api/utilisateurs/" + client.id(),
                profilJson(client, "scans/nouveau-recto.jpg", "scans/verso.jpg").replace("0700000000", "0700000009"));
        verifier(200, telephone);
        assertTrue(telephone.corps().contains("\"pieceVerifiee\":true"), telephone.corps());
    }

    @Test
    void annulerUneLocationEnAttenteLiberelBien() throws Exception {
        Compte admin = creerAdmin();
        Compte proprio = creerProprietaire(admin);
        Compte client = inscrire();
        verifier(200, put(verifierPiece(admin.id(), proprio.id())));
        verifier(200, put(verifierPiece(admin.id(), client.id())));

        Rep bien = post("/api/biens", bienJson(admin.id(), proprio.id(), 120000));
        verifier(201, bien);
        long bienId = idRacine(bien.corps());

        Rep location = post("/api/locations", locationJson(client.id(), bienId));
        verifier(201, location);
        long locationId = idRacine(location.corps());
        verifier(201, post("/api/locations/" + locationId + "/contrat", "{}"));
        verifier(201, post("/api/locations/" + locationId + "/paiements",
                paiementJson(client.id(), "CAUTION", null, 100000)));

        // Le client renonce : location, contrat et paiements non validés sont supprimés
        verifier(204, supprimer("/api/locations/" + locationId));
        verifier(404, get("/api/locations/" + locationId));
        assertTrue(get("/api/biens/" + bienId).corps().contains("\"statutBien\":\"DISPONIBLE\""));

        // Le bien peut être choisi de nouveau
        verifier(201, post("/api/locations", locationJson(client.id(), bienId)));
    }

    @Test
    void unAdminPeutCreerUnAutreAdmin() throws Exception {
        Compte admin = creerAdmin();
        Compte client = inscrire();
        long n = SEQUENCE.incrementAndGet();
        String email = "nouvel-admin" + n + "@example.com";

        // Un CLIENT ne peut pas créer d'administrateur
        verifier(403, post("/api/utilisateurs/administrateurs", administrateurJson(client.id(), "intrus" + n + "@example.com")));

        // Un ADMIN le peut : le compte est ADMIN, sans pièce d'identité, et ne renvoie jamais de mot de passe
        Rep cree = post("/api/utilisateurs/administrateurs", administrateurJson(admin.id(), email));
        verifier(201, cree);
        assertTrue(cree.corps().contains("\"role\":\"ADMIN\""), cree.corps());
        assertFalse(cree.corps().contains("passwd"), cree.corps());

        // Le même e-mail ne peut pas être réutilisé
        verifier(409, post("/api/utilisateurs/administrateurs", administrateurJson(admin.id(), email)));

        // Le nouvel administrateur se connecte et peut agir (ici : vérifier la pièce d'un client)
        verifier(200, post("/api/auth/connexion", "{\"email\":\"" + email + "\",\"motDePasse\":\"" + MOT_DE_PASSE + "\"}"));
        verifier(200, put(verifierPiece(idRacine(cree.corps()), client.id())));
    }

    @Test
    void connexionVerifieLeMotDePasseEtNeRenvoieJamaisLeMotDePasse() throws Exception {
        Compte compte = inscrire();

        Rep ok = post("/api/auth/connexion",
                "{\"email\":\"" + compte.email() + "\",\"motDePasse\":\"" + MOT_DE_PASSE + "\"}");
        verifier(200, ok);
        assertTrue(ok.corps().contains(compte.email()), ok.corps());
        assertTrue(ok.corps().contains("\"role\":\"CLIENT\""), ok.corps());
        assertFalse(ok.corps().contains("passwd"), ok.corps());
        assertFalse(ok.corps().contains(MOT_DE_PASSE), ok.corps());

        verifier(401, post("/api/auth/connexion",
                "{\"email\":\"" + compte.email() + "\",\"motDePasse\":\"mauvais-mot-de-passe\"}"));
    }

    @Test
    void inscriptionCreeToujoursUnClientEtSeulUnAdminCreeUnProprietaire() throws Exception {
        // L'inscription crée un CLIENT
        long n = SEQUENCE.incrementAndGet();
        Rep client = post("/api/auth/inscription", inscriptionJson("client" + n + "@example.com", n, true));
        verifier(201, client);
        assertTrue(client.corps().contains("\"role\":\"CLIENT\""), client.corps());
        long clientId = idRacine(client.corps());

        // Un CLIENT ne peut pas créer de PROPRIETAIRE
        long n2 = SEQUENCE.incrementAndGet();
        verifier(403, post("/api/utilisateurs/proprietaires", proprietaireJson(clientId, "p" + n2 + "@example.com", n2)));

        // Un ADMIN le peut : le compte naît avec une pièce non vérifiée
        Compte admin = creerAdmin();
        long n3 = SEQUENCE.incrementAndGet();
        Rep proprio = post("/api/utilisateurs/proprietaires", proprietaireJson(admin.id(), "p" + n3 + "@example.com", n3));
        verifier(201, proprio);
        assertTrue(proprio.corps().contains("\"role\":\"PROPRIETAIRE\""), proprio.corps());
        assertTrue(proprio.corps().contains("\"pieceVerifiee\":false"), proprio.corps());
        assertFalse(proprio.corps().contains("passwd"), proprio.corps());

        // Données invalides : 400 avec le détail par champ
        Rep invalide = post("/api/auth/inscription", "{\"nom\":\"\"}");
        verifier(400, invalide);
        assertTrue(invalide.corps().contains("\"errors\""), invalide.corps());

        // Pièce d'identité obligatoire pour un CLIENT
        verifier(400, post("/api/auth/inscription",
                "{\"nom\":\"A\",\"prenom\":\"B\",\"email\":\"sans.piece" + SEQUENCE.incrementAndGet()
                        + "@example.com\",\"motDePasse\":\"" + MOT_DE_PASSE + "\",\"tel\":\"0700000000\"}"));

        // Ressource inconnue
        verifier(404, get("/api/biens/999999"));
    }

    // ------------------------------------------------------------------ outils

    private record Rep(int statut, String corps) {
    }

    private record Compte(long id, String email) {
    }

    private Rep appeler(MockHttpServletRequestBuilder requete) throws Exception {
        MockHttpServletResponse reponse = mvc.perform(requete).andReturn().getResponse();
        return new Rep(reponse.getStatus(), reponse.getContentAsString(StandardCharsets.UTF_8));
    }

    private Rep get(String url) throws Exception {
        return appeler(MockMvcRequestBuilders.get(url));
    }

    private Rep post(String url, String json) throws Exception {
        return appeler(MockMvcRequestBuilders.post(url).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private Rep put(String url) throws Exception {
        return appeler(MockMvcRequestBuilders.put(url));
    }

    private Rep putJson(String url, String json) throws Exception {
        return appeler(MockMvcRequestBuilders.put(url).contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private Rep supprimer(String url) throws Exception {
        return appeler(MockMvcRequestBuilders.delete(url));
    }

    private void verifier(int statutAttendu, Rep reponse) {
        assertEquals(statutAttendu, reponse.statut(), "Réponse reçue : " + reponse.corps());
    }

    /** Lit l'id de l'objet racine du JSON (et non celui d'un objet imbriqué), quel que soit l'ordre des champs. */
    private static long idRacine(String json) {
        int profondeur = 0;
        boolean dansTexte = false;
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (dansTexte) {
                if (c == '\\') {
                    i++;
                } else if (c == '"') {
                    dansTexte = false;
                }
                continue;
            }
            if (c == '"') {
                if (profondeur == 1 && json.startsWith("\"id\"", i)) {
                    int debut = json.indexOf(':', i) + 1;
                    while (Character.isWhitespace(json.charAt(debut))) {
                        debut++;
                    }
                    int fin = debut;
                    while (fin < json.length() && Character.isDigit(json.charAt(fin))) {
                        fin++;
                    }
                    return Long.parseLong(json.substring(debut, fin));
                }
                dansTexte = true;
            } else if (c == '{' || c == '[') {
                profondeur++;
            } else if (c == '}' || c == ']') {
                profondeur--;
            }
        }
        throw new AssertionError("Aucun id à la racine de : " + json);
    }

    /** Un ADMIN ne s'inscrit pas : on l'enregistre directement en base. */
    private Compte creerAdmin() {
        long n = SEQUENCE.incrementAndGet();
        Utilisateur admin = new Utilisateur();
        admin.setNom("Admin");
        admin.setPrenom("Test");
        admin.setEmail("admin" + n + "@example.com");
        admin.setPasswd(passwordEncoder.encode(MOT_DE_PASSE));
        admin.setTel("0700000000");
        admin.setRole(Role.ADMIN);
        Utilisateur enregistre = utilisateurRepository.save(admin);
        return new Compte(enregistre.getId(), enregistre.getEmail());
    }

    /** Inscription d'un CLIENT avec recto et verso. */
    private Compte inscrire() throws Exception {
        long n = SEQUENCE.incrementAndGet();
        String email = "u" + n + "@example.com";
        Rep reponse = post("/api/auth/inscription", inscriptionJson(email, n, true));
        verifier(201, reponse);
        return new Compte(idRacine(reponse.corps()), email);
    }

    /** Inscription d'un CLIENT sans aucun scan de pièce. */
    private Compte inscrireSansScan() throws Exception {
        long n = SEQUENCE.incrementAndGet();
        String email = "u" + n + "@example.com";
        Rep reponse = post("/api/auth/inscription", inscriptionJson(email, n, false));
        verifier(201, reponse);
        return new Compte(idRacine(reponse.corps()), email);
    }

    /** Création d'un PROPRIETAIRE par un ADMIN (pièce non vérifiée à la création). */
    private Compte creerProprietaire(Compte admin) throws Exception {
        long n = SEQUENCE.incrementAndGet();
        String email = "p" + n + "@example.com";
        Rep reponse = post("/api/utilisateurs/proprietaires", proprietaireJson(admin.id(), email, n));
        verifier(201, reponse);
        return new Compte(idRacine(reponse.corps()), email);
    }

    private String verifierPiece(long administrateurId, long utilisateurId) {
        return "/api/utilisateurs/" + utilisateurId + "/verifier-piece?administrateurId=" + administrateurId;
    }

    private String inscriptionJson(String email, long n, boolean avecScans) {
        String scans = avecScans
                ? ",\"documentRecto\":\"scans/" + n + "-recto.jpg\",\"documentVerso\":\"scans/" + n + "-verso.jpg\""
                : "";
        return """
                {"nom":"Test","prenom":"Compte","email":"%s","motDePasse":"%s","tel":"0700000000","typePiece":"CNI","numeroPiece":"CNI-%d"%s}
                """.formatted(email, MOT_DE_PASSE, n, scans);
    }

    private String proprietaireJson(long administrateurId, String email, long n) {
        return """
                {"administrateurId":%d,"nom":"Proprio","prenom":"Test","email":"%s","motDePasse":"%s","tel":"0700000001","typePiece":"CNI","numeroPiece":"CNI-%d","documentRecto":"scans/%d-recto.jpg","documentVerso":"scans/%d-verso.jpg"}
                """.formatted(administrateurId, email, MOT_DE_PASSE, n, n, n);
    }

    /** Profil d'un compte créé par inscription() : l'email "u123@..." donne le numéro de pièce "CNI-123". */
    private String profilJson(Compte compte, String recto, String verso) {
        String scanRecto = recto != null ? ",\"documentRecto\":\"" + recto + "\"" : "";
        String scanVerso = verso != null ? ",\"documentVerso\":\"" + verso + "\"" : "";
        String numero = compte.email().substring(1, compte.email().indexOf('@'));
        return """
                {"nom":"Test","prenom":"Compte","tel":"0700000000","typePiece":"CNI","numeroPiece":"CNI-%s"%s%s}
                """.formatted(numero, scanRecto, scanVerso);
    }

    private String administrateurJson(long administrateurId, String email) {
        return """
                {"administrateurId":%d,"nom":"Nouveau","prenom":"Admin","email":"%s","motDePasse":"%s","tel":"0700000009"}
                """.formatted(administrateurId, email, MOT_DE_PASSE);
    }

    private String bienJson(long administrateurId, long proprietaireId, int prix) {
        return """
                {"administrateurId":%d,"proprietaireId":%d,"titre":"Appartement test parcours","ville":"Abidjan","adresse":"Rue de test","type":"APPARTEMENT","nbrpiece":3,"surface":70.5,"prix":%d}
                """.formatted(administrateurId, proprietaireId, prix);
    }

    private String locationJson(long utilisateurId, long bienId) {
        return """
                {"utilisateurId":%d,"bienId":%d,"dateDebut":"2026-12-01","dateFin":"2027-11-30","caution":500000,"avanceMois":2}
                """.formatted(utilisateurId, bienId);
    }

    private String paiementJson(long utilisateurId, String type, Integer echeance, int montant) {
        String numeroEcheance = echeance != null ? ",\"numeroEcheance\":" + echeance : "";
        return """
                {"utilisateurId":%d,"typePaiement":"%s","montantVerse":%d,"modePaiement":"MOBILE_MONEY"%s}
                """.formatted(utilisateurId, type, montant, numeroEcheance);
    }
}
