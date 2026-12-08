package com.example.demo.controller;

import com.example.demo.dto.AdministrateurRequest;
import com.example.demo.dto.ProfilRequest;
import com.example.demo.dto.ProprietaireRequest;
import com.example.demo.dto.UtilisateurResponse;
import com.example.demo.enums.Role;
import com.example.demo.service.UtilisateurService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/utilisateurs")
public class UtilisateurController {

    private final UtilisateurService utilisateurService;

    public UtilisateurController(UtilisateurService utilisateurService) {
        this.utilisateurService = utilisateurService;
    }

    /** Ex. pour l'admin : GET /api/utilisateurs?pieceVerifiee=false&role=CLIENT (pièces à vérifier). */
    @GetMapping
    public List<UtilisateurResponse> lister(
            @RequestParam(name = "role", required = false) Role role,
            @RequestParam(name = "pieceVerifiee", required = false) Boolean pieceVerifiee) {
        return utilisateurService.lister(role, pieceVerifiee).stream().map(UtilisateurResponse::from).toList();
    }

    @GetMapping("/{id}")
    public UtilisateurResponse consulter(@PathVariable("id") Long id) {
        return UtilisateurResponse.from(utilisateurService.trouver(id));
    }

    @PutMapping("/{id}")
    public UtilisateurResponse modifierProfil(@PathVariable("id") Long id, @Valid @RequestBody ProfilRequest requete) {
        return UtilisateurResponse.from(utilisateurService.modifierProfil(id, requete));
    }

    /** Un ADMIN crée un PROPRIETAIRE (administrateurId dans le corps). Sa pièce reste à vérifier ensuite. */
    @PostMapping("/proprietaires")
    @ResponseStatus(HttpStatus.CREATED)
    public UtilisateurResponse creerProprietaire(@Valid @RequestBody ProprietaireRequest requete) {
        return UtilisateurResponse.from(utilisateurService.creerProprietaire(requete));
    }

    /** Un ADMIN crée un autre ADMIN (administrateurId dans le corps). Pas de pièce d'identité à vérifier. */
    @PostMapping("/administrateurs")
    @ResponseStatus(HttpStatus.CREATED)
    public UtilisateurResponse creerAdministrateur(@Valid @RequestBody AdministrateurRequest requete) {
        return UtilisateurResponse.from(utilisateurService.creerAdministrateur(requete));
    }

    /**
     * Action réservée aux ADMIN : valide la pièce d'identité (recto et verso obligatoires).
     * PUT /api/utilisateurs/{id}/verifier-piece?administrateurId=...
     */
    @PutMapping("/{id}/verifier-piece")
    public UtilisateurResponse verifierPiece(@PathVariable("id") Long id,
                                             @RequestParam(name = "administrateurId") Long administrateurId) {
        return UtilisateurResponse.from(utilisateurService.verifierPieceIdentite(id, administrateurId));
    }
}
