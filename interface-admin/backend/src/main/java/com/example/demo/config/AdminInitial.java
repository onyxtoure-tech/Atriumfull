package com.example.demo.config;

import com.example.demo.entity.Utilisateur;
import com.example.demo.enums.Role;
import com.example.demo.repository.UtilisateurRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Crée le premier administrateur au démarrage.
 *
 * Seul un ADMIN existant peut créer un autre ADMIN (POST /api/utilisateurs/administrateurs) : sans ce démarrage,
 * personne ne pourrait se connecter la première fois à l'interface d'administration. Si aucun compte ADMIN n'existe,
 * celui décrit par app.admin.* (application.properties) est créé. Sinon, il ne se passe rien.
 * Pour désactiver : retirer app.admin.email ou app.admin.password.
 *
 * S'exécute APRÈS DonneesDemo (@Order(1)) : avec app.seed.enabled=true sur une base vide, ce sont les comptes de démo qui sont créés.
 */
@Component
@Order(2)
public class AdminInitial implements CommandLineRunner {

    private static final Logger LOG = LoggerFactory.getLogger(AdminInitial.class);

    private final UtilisateurRepository utilisateurRepository;
    private final PasswordEncoder passwordEncoder;
    private final String email;
    private final String motDePasse;
    private final String nom;
    private final String prenom;
    private final String tel;

    public AdminInitial(UtilisateurRepository utilisateurRepository,
                        PasswordEncoder passwordEncoder,
                        @Value("${app.admin.email:}") String email,
                        @Value("${app.admin.password:}") String motDePasse,
                        @Value("${app.admin.nom:Admin}") String nom,
                        @Value("${app.admin.prenom:Système}") String prenom,
                        @Value("${app.admin.tel:0700000000}") String tel) {
        this.utilisateurRepository = utilisateurRepository;
        this.passwordEncoder = passwordEncoder;
        this.email = email;
        this.motDePasse = motDePasse;
        this.nom = nom;
        this.prenom = prenom;
        this.tel = tel;
    }

    @Override
    public void run(String... args) {
        if (email.isBlank() || motDePasse.isBlank()) {
            return;
        }
        boolean adminExiste = utilisateurRepository.findAll().stream().anyMatch(u -> u.getRole() == Role.ADMIN);
        if (adminExiste) {
            return;
        }
        String emailNormalise = email.trim().toLowerCase();
        if (utilisateurRepository.existsByEmailIgnoreCase(emailNormalise)) {
            LOG.warn("Aucun ADMIN n'existe, mais l'e-mail {} est déjà utilisé par un autre compte : "
                    + "changez app.admin.email pour créer le premier administrateur.", emailNormalise);
            return;
        }

        Utilisateur admin = new Utilisateur();
        admin.setNom(nom.trim());
        admin.setPrenom(prenom.trim());
        admin.setEmail(emailNormalise);
        admin.setPasswd(passwordEncoder.encode(motDePasse));
        admin.setTel(tel.trim());
        admin.setRole(Role.ADMIN);
        utilisateurRepository.save(admin);
        LOG.info("Premier administrateur créé : {} (pensez à changer son mot de passe avant une mise en ligne).", emailNormalise);
    }
}
