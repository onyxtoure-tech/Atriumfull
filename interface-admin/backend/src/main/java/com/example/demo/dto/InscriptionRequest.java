package com.example.demo.dto;

import com.example.demo.enums.TypePiece;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Inscription d'un CLIENT (le seul rôle qui s'inscrit lui-même).
 * Les PROPRIETAIRE et les ADMIN sont créés par un ADMIN (POST /api/utilisateurs/proprietaires et /administrateurs) ; le premier ADMIN est créé au démarrage (AdminInitial).
 * Le type et le numéro de pièce sont obligatoires ; le recto et le verso (chemins ou URLs des scans)
 * peuvent être ajoutés plus tard via le profil, mais sont indispensables pour que l'ADMIN vérifie la pièce.
 */
public record InscriptionRequest(
        @NotBlank(message = "Le nom est obligatoire") @Size(max = 255) String nom,
        @NotBlank(message = "Le prénom est obligatoire") @Size(max = 255) String prenom,
        @NotBlank(message = "L'email est obligatoire") @Email(message = "L'email n'est pas valide") @Size(max = 255) String email,
        @NotBlank(message = "Le mot de passe est obligatoire")
        @Size(min = 8, max = 72, message = "Le mot de passe doit contenir entre 8 et 72 caractères") String motDePasse,
        @NotBlank(message = "Le téléphone est obligatoire") @Size(max = 50) String tel,
        @Size(max = 255) String adresse,
        TypePiece typePiece,
        @Size(max = 100) String numeroPiece,
        @Size(max = 255) String documentRecto,
        @Size(max = 255) String documentVerso) {
}
