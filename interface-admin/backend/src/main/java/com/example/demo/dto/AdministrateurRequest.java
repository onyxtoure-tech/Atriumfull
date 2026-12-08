package com.example.demo.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * Création d'un ADMIN par un autre ADMIN (administrateurId = l'ADMIN qui agit).
 * Un ADMIN n'a pas de pièce d'identité : elle ne sert qu'à louer ou à posséder un bien.
 */
public record AdministrateurRequest(
        @NotNull(message = "L'administrateur est obligatoire") Long administrateurId,
        @NotBlank(message = "Le nom est obligatoire") @Size(max = 255) String nom,
        @NotBlank(message = "Le prénom est obligatoire") @Size(max = 255) String prenom,
        @NotBlank(message = "L'email est obligatoire") @Email(message = "L'email n'est pas valide") @Size(max = 255) String email,
        @NotBlank(message = "Le mot de passe est obligatoire")
        @Size(min = 8, max = 72, message = "Le mot de passe doit contenir entre 8 et 72 caractères") String motDePasse,
        @NotBlank(message = "Le téléphone est obligatoire") @Size(max = 50) String tel,
        @Size(max = 255) String adresse) {
}
