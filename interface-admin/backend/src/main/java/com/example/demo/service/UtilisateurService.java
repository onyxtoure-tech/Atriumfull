package com.example.demo.service;

import com.example.demo.dto.AdministrateurRequest;
import com.example.demo.dto.ConnexionRequest;
import com.example.demo.dto.InscriptionRequest;
import com.example.demo.dto.ProfilRequest;
import com.example.demo.dto.ProprietaireRequest;
import com.example.demo.entity.Utilisateur;
import com.example.demo.enums.Role;
import com.example.demo.enums.TypePiece;
import com.example.demo.exception.BadRequestException;
import com.example.demo.exception.BusinessException;
import com.example.demo.exception.ForbiddenException;
import com.example.demo.exception.ResourceNotFoundException;
import com.example.demo.exception.UnauthorizedException;
import com.example.demo.repository.UtilisateurRepository;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@Transactional
public class UtilisateurService {

    private final UtilisateurRepository utilisateurRepository;
    private final PasswordEncoder passwordEncoder;

    public UtilisateurService(UtilisateurRepository utilisateurRepository, PasswordEncoder passwordEncoder) {
        this.utilisateurRepository = utilisateurRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional(readOnly = true)
    public List<Utilisateur> lister(Role role, Boolean pieceVerifiee) {
        return utilisateurRepository.findAll(Sort.by("nom", "prenom")).stream()
                .filter(u -> role == null || u.getRole() == role)
                .filter(u -> pieceVerifiee == null || u.isPieceVerifiee() == pieceVerifiee)
                .toList();
    }

    @Transactional(readOnly = true)
    public Utilisateur trouver(Long id) {
        return utilisateurRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Utilisateur introuvable (id=" + id + ")"));
    }

    /** Retrouve l'utilisateur et vérifie qu'il est ADMIN (403 sinon). Utilisé par toutes les actions d'admin. */
    @Transactional(readOnly = true)
    public Utilisateur trouverAdmin(Long id) {
        Utilisateur utilisateur = trouver(id);
        if (utilisateur.getRole() != Role.ADMIN) {
            throw new ForbiddenException("Cette action est réservée aux ADMIN");
        }
        return utilisateur;
    }

    /** Inscription : seul le rôle CLIENT peut s'inscrire lui-même. */
    public Utilisateur inscrire(InscriptionRequest requete) {
        return creerCompte(Role.CLIENT, requete.nom(), requete.prenom(), requete.email(), requete.motDePasse(),
                requete.tel(), requete.adresse(), requete.typePiece(), requete.numeroPiece(),
                requete.documentRecto(), requete.documentVerso());
    }

    /** Un PROPRIETAIRE est créé par un ADMIN ; sa pièce doit ensuite être vérifiée avant de lui attribuer des biens. */
    public Utilisateur creerProprietaire(ProprietaireRequest requete) {
        trouverAdmin(requete.administrateurId());
        return creerCompte(Role.PROPRIETAIRE, requete.nom(), requete.prenom(), requete.email(), requete.motDePasse(),
                requete.tel(), requete.adresse(), requete.typePiece(), requete.numeroPiece(),
                requete.documentRecto(), requete.documentVerso());
    }

    /**
     * Un ADMIN crée un autre ADMIN. Pas de pièce d'identité (elle ne sert qu'à louer ou posséder un bien).
     * Le tout premier ADMIN est créé au démarrage par AdminInitial.
     */
    public Utilisateur creerAdministrateur(AdministrateurRequest requete) {
        trouverAdmin(requete.administrateurId());
        String emailNormalise = requete.email().trim().toLowerCase();
        if (utilisateurRepository.existsByEmailIgnoreCase(emailNormalise)) {
            throw new BusinessException("Un compte avec l'email " + emailNormalise + " existe déjà");
        }
        Utilisateur utilisateur = new Utilisateur();
        utilisateur.setNom(requete.nom().trim());
        utilisateur.setPrenom(requete.prenom().trim());
        utilisateur.setEmail(emailNormalise);
        utilisateur.setPasswd(passwordEncoder.encode(requete.motDePasse()));
        utilisateur.setTel(requete.tel().trim());
        utilisateur.setRole(Role.ADMIN);
        utilisateur.setAdresse(nettoyer(requete.adresse()));
        utilisateur.setPieceVerifiee(false);
        return utilisateurRepository.save(utilisateur);
    }

    private Utilisateur creerCompte(Role role, String nom, String prenom, String email, String motDePasse,
                                    String tel, String adresse, TypePiece typePiece, String numeroPiece,
                                    String documentRecto, String documentVerso) {
        verifierPiece(typePiece != null, numeroPiece, role);

        String emailNormalise = email.trim().toLowerCase();
        if (utilisateurRepository.existsByEmailIgnoreCase(emailNormalise)) {
            throw new BusinessException("Un compte avec l'email " + emailNormalise + " existe déjà");
        }
        String numero = numeroPiece.trim();
        if (utilisateurRepository.existsByNumeroPiece(numero)) {
            throw new BusinessException("Ce numéro de pièce d'identité est déjà enregistré");
        }

        Utilisateur utilisateur = new Utilisateur();
        utilisateur.setNom(nom.trim());
        utilisateur.setPrenom(prenom.trim());
        utilisateur.setEmail(emailNormalise);
        utilisateur.setPasswd(passwordEncoder.encode(motDePasse));
        utilisateur.setTel(tel.trim());
        utilisateur.setRole(role);
        utilisateur.setAdresse(adresse);
        utilisateur.setTypePiece(typePiece);
        utilisateur.setNumeroPiece(numero);
        utilisateur.setDocumentRecto(nettoyer(documentRecto));
        utilisateur.setDocumentVerso(nettoyer(documentVerso));
        utilisateur.setPieceVerifiee(false);
        return utilisateurRepository.save(utilisateur);
    }

    /**
     * Vérifie l'email et le mot de passe. Même message d'erreur dans les deux cas
     * pour ne pas révéler quels emails existent.
     */
    @Transactional(readOnly = true)
    public Utilisateur connecter(ConnexionRequest requete) {
        Utilisateur utilisateur = utilisateurRepository.findByEmailIgnoreCase(requete.email().trim()).orElse(null);
        if (utilisateur == null || !passwordEncoder.matches(requete.motDePasse(), utilisateur.getPasswd())) {
            throw new UnauthorizedException("Email ou mot de passe incorrect");
        }
        return utilisateur;
    }

    /** Modification du profil : changer la pièce (type, numéro, recto ou verso) remet pieceVerifiee à false. */
    public Utilisateur modifierProfil(Long id, ProfilRequest requete) {
        Utilisateur utilisateur = trouver(id);

        if (utilisateur.getRole() != Role.ADMIN) {
            verifierPiece(requete.typePiece() != null, requete.numeroPiece(), utilisateur.getRole());
            String numeroPiece = requete.numeroPiece().trim();
            String recto = nettoyer(requete.documentRecto());
            String verso = nettoyer(requete.documentVerso());

            boolean pieceChange = requete.typePiece() != utilisateur.getTypePiece()
                    || !numeroPiece.equals(utilisateur.getNumeroPiece())
                    || !Objects.equals(recto, utilisateur.getDocumentRecto())
                    || !Objects.equals(verso, utilisateur.getDocumentVerso());

            if (pieceChange) {
                if (!numeroPiece.equals(utilisateur.getNumeroPiece())
                        && utilisateurRepository.existsByNumeroPiece(numeroPiece)) {
                    throw new BusinessException("Ce numéro de pièce d'identité est déjà enregistré");
                }
                utilisateur.setTypePiece(requete.typePiece());
                utilisateur.setNumeroPiece(numeroPiece);
                utilisateur.setDocumentRecto(recto);
                utilisateur.setDocumentVerso(verso);
                utilisateur.setPieceVerifiee(false); // la nouvelle pièce doit être revérifiée par un ADMIN
            }
        }

        utilisateur.setNom(requete.nom().trim());
        utilisateur.setPrenom(requete.prenom().trim());
        utilisateur.setTel(requete.tel().trim());
        utilisateur.setAdresse(requete.adresse());
        return utilisateurRepository.save(utilisateur);
    }

    /**
     * Action réservée aux ADMIN : valide la pièce d'identité d'un CLIENT ou d'un PROPRIETAIRE.
     * Le recto ET le verso doivent avoir été fournis.
     */
    public Utilisateur verifierPieceIdentite(Long id, Long administrateurId) {
        trouverAdmin(administrateurId);

        Utilisateur utilisateur = trouver(id);
        if (utilisateur.getRole() == Role.ADMIN) {
            throw new BusinessException("Un compte ADMIN n'a pas de pièce d'identité à vérifier");
        }
        if (utilisateur.getTypePiece() == null || estVide(utilisateur.getNumeroPiece())) {
            throw new BusinessException("Cet utilisateur n'a pas renseigné sa pièce d'identité");
        }
        if (estVide(utilisateur.getDocumentRecto()) || estVide(utilisateur.getDocumentVerso())) {
            throw new BusinessException("Le recto et le verso de la pièce sont obligatoires pour la vérification");
        }
        utilisateur.setPieceVerifiee(true);
        return utilisateurRepository.save(utilisateur);
    }

    private void verifierPiece(boolean typeRenseigne, String numeroPiece, Role role) {
        if (!typeRenseigne || estVide(numeroPiece)) {
            throw new BadRequestException(
                    "Le type et le numéro de pièce d'identité sont obligatoires pour un compte " + role);
        }
    }

    private static boolean estVide(String texte) {
        return texte == null || texte.isBlank();
    }

    /** Une chaîne vide ou blanche est enregistrée comme « absente » (null). */
    private static String nettoyer(String texte) {
        return estVide(texte) ? null : texte.trim();
    }
}
