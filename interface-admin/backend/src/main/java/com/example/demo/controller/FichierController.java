package com.example.demo.controller;

import com.example.demo.service.FichierService;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.util.Map;

/**
 * POST /api/fichiers  (multipart/form-data, champ « fichier »)
 * Réponse 201 : { "url": "http://localhost:8080/uploads/3f2a….jpg", "nom": "3f2a….jpg" }
 * L'URL est à recopier dans bien.image, utilisateur.documentRecto ou utilisateur.documentVerso.
 */
@RestController
@RequestMapping("/api/fichiers")
public class FichierController {

    private final FichierService service;

    public FichierController(FichierService service) {
        this.service = service;
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, String>> envoyer(@RequestParam("fichier") MultipartFile fichier) {
        String nom = service.enregistrer(fichier);
        String url = ServletUriComponentsBuilder.fromCurrentContextPath().path("/uploads/").path(nom).toUriString();
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("url", url, "nom", nom));
    }
}
