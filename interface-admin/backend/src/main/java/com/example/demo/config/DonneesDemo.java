package com.example.demo.config;

import com.example.demo.entity.Bien;
import com.example.demo.entity.Utilisateur;
import com.example.demo.enums.Role;
import com.example.demo.enums.StatutBien;
import com.example.demo.enums.TypeBien;
import com.example.demo.enums.TypePiece;
import com.example.demo.repository.BienRepository;
import com.example.demo.repository.UtilisateurRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Données de démonstration pour travailler le front-end sans tout saisir à la main.
 * Actif si app.seed.enabled=true ; n'agit que si la table utilisateur est vide.
 *
 * Comptes créés (mot de passe de tous : Passw0rd!) :
 *   admin@immobilier.test        ADMIN : a ajouté les 9 biens
 *   proprietaire@immobilier.test PROPRIETAIRE (pièce vérifiée, recto + verso) : propriétaire des 9 biens
 *   client@immobilier.test       CLIENT (pièce vérifiée, recto + verso)
 *   client2@immobilier.test      CLIENT (pièce NON vérifiée et sans scan : la vérification sera refusée)
 */
@Component
@Order(1) // avant AdminInitial : le seed ne s'exécute que sur une base sans aucun utilisateur
@ConditionalOnProperty(name = "app.seed.enabled", havingValue = "true")
public class DonneesDemo implements CommandLineRunner {

    private static final String MOT_DE_PASSE_DEMO = "Passw0rd!";

    private final UtilisateurRepository utilisateurRepository;
    private final BienRepository bienRepository;
    private final PasswordEncoder passwordEncoder;

    public DonneesDemo(UtilisateurRepository utilisateurRepository, BienRepository bienRepository,
                       PasswordEncoder passwordEncoder) {
        this.utilisateurRepository = utilisateurRepository;
        this.bienRepository = bienRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(String... args) {
        if (utilisateurRepository.count() > 0) {
            return;
        }

        Utilisateur admin = utilisateur("Admin", "Système", "admin@immobilier.test", "0700000000",
                Role.ADMIN, null, null, false, false);
        Utilisateur proprietaire = utilisateur("Koné", "Moussa", "proprietaire@immobilier.test", "0700000001",
                Role.PROPRIETAIRE, TypePiece.CNI, "CI-PROP-0001", true, true);
        utilisateur("Traoré", "Awa", "client@immobilier.test", "0500000002",
                Role.CLIENT, TypePiece.CNI, "CI-CLI-0001", true, true);
        utilisateur("Yao", "Kouadio", "client2@immobilier.test", "0500000003",
                Role.CLIENT, TypePiece.CNI, "CI-CLI-0002", false, false);

        if (bienRepository.count() == 0) {
            bienRepository.saveAll(List.of(
                    bien(admin, proprietaire, "Appartement 3 pièces à Cocody Angré", TypeBien.APPARTEMENT, "Abidjan", "Cocody Angré",
                            "Rue des Jardins", 3, 78.0, 250000, "Appartement lumineux, cuisine équipée, balcon et parking."),
                    bien(admin, proprietaire, "Villa avec jardin à la Riviera Palmeraie", TypeBien.VILLA, "Abidjan", "Riviera Palmeraie",
                            "Boulevard de France", 5, 220.0, 650000, "Villa de 4 chambres avec jardin, garage et groupe électrogène."),
                    bien(admin, proprietaire, "Studio moderne à Marcory", TypeBien.STUDIO, "Abidjan", "Marcory Zone 4",
                            "Rue du Commerce", 1, 28.0, 90000, "Studio idéal pour étudiant ou jeune actif."),
                    bien(admin, proprietaire, "Appartement de standing au Plateau", TypeBien.APPARTEMENT, "Abidjan", "Plateau",
                            "Avenue 12", 4, 110.0, 400000, "Appartement en plein centre, proche des commerces."),
                    bien(admin, proprietaire, "Local commercial à Cocody", TypeBien.MAGASIN, "Abidjan", "Cocody",
                            "Boulevard Latrille", 2, 60.0, 300000, "Local avec vitrine sur axe à fort passage."),
                    bien(admin, proprietaire, "Villa familiale à Bouaké", TypeBien.VILLA, "Bouaké", "Commerce",
                            "Rue des Manguiers", 4, 150.0, 280000, "Villa dans un quartier calme, cour fermée."),
                    bien(admin, proprietaire, "Appartement récent à Yamoussoukro", TypeBien.APPARTEMENT, "Yamoussoukro", "Habitat",
                            "Rue des Cocotiers", 3, 85.0, 180000, "Appartement au deuxième étage, eau et électricité."),
                    bien(admin, proprietaire, "Bureaux climatisés à San-Pédro", TypeBien.BUREAU, "San-Pédro", "Centre",
                            "Avenue Houphouët-Boigny", 3, 90.0, 220000, "Plateau de bureaux avec sécurité 24h/24.")
            ));
            Bien enRenovation = bien(admin, proprietaire, "Studio en rénovation à Yopougon", TypeBien.STUDIO, "Abidjan", "Yopougon",
                    "Rue des Écoles", 1, 25.0, 75000, "Studio en cours de rénovation.");
            enRenovation.setStatutBien(StatutBien.MAINTENANCE);
            bienRepository.save(enRenovation);
        }
    }

    private Utilisateur utilisateur(String nom, String prenom, String email, String tel, Role role,
                                    TypePiece typePiece, String numeroPiece, boolean avecScans, boolean pieceVerifiee) {
        Utilisateur u = new Utilisateur();
        u.setNom(nom);
        u.setPrenom(prenom);
        u.setEmail(email);
        u.setPasswd(passwordEncoder.encode(MOT_DE_PASSE_DEMO));
        u.setTel(tel);
        u.setRole(role);
        u.setTypePiece(typePiece);
        u.setNumeroPiece(numeroPiece);
        if (avecScans) {
            u.setDocumentRecto("scans/" + numeroPiece + "-recto.jpg");
            u.setDocumentVerso("scans/" + numeroPiece + "-verso.jpg");
        }
        u.setPieceVerifiee(pieceVerifiee);
        return utilisateurRepository.save(u);
    }

    private Bien bien(Utilisateur admin, Utilisateur proprietaire, String titre, TypeBien type, String ville, String quartier,
                      String adresse, int nbrpiece, double surface, int prix, String description) {
        Bien b = new Bien();
        b.setAdministrateur(admin);
        b.setUtilisateur(proprietaire);
        b.setTitre(titre);
        b.setType(type);
        b.setVille(ville);
        b.setQuartier(quartier);
        b.setAdresse(adresse);
        b.setNbrpiece(nbrpiece);
        b.setSurface(surface);
        b.setPrix(prix);
        b.setDescription(description);
        b.setStatutBien(StatutBien.DISPONIBLE);
        return b;
    }
}
