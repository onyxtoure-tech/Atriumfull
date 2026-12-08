package com.example.demo.service;

import com.example.demo.exception.BadRequestException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Enregistre les images envoyées par l'administrateur (photos des biens, scans recto/verso des pièces).
 * Le nom du fichier est toujours généré par le serveur : le nom envoyé par le navigateur n'est jamais utilisé.
 */
@Service
public class FichierService {

    private static final long TAILLE_MAX = 5L * 1024 * 1024; // 5 Mo
    private static final Set<String> EXTENSIONS = Set.of("jpg", "jpeg", "png", "webp", "gif");

    private final Path dossier;

    public FichierService(@Value("${app.uploads.dir:uploads}") String dossier) {
        this.dossier = Path.of(dossier).toAbsolutePath().normalize();
        try {
            Files.createDirectories(this.dossier);
        } catch (IOException e) {
            throw new UncheckedIOException("Impossible de créer le dossier des images : " + this.dossier, e);
        }
    }

    /** Dossier où sont rangées les images (servi sur /uploads/**). */
    public Path dossier() {
        return dossier;
    }

    /** Enregistre l'image et renvoie son nom de fichier (par exemple 3f2a….jpg). */
    public String enregistrer(MultipartFile fichier) {
        if (fichier == null || fichier.isEmpty()) {
            throw new BadRequestException("Aucun fichier reçu (champ « fichier »)");
        }
        if (fichier.getSize() > TAILLE_MAX) {
            throw new BadRequestException("Le fichier dépasse 5 Mo");
        }
        String extension = extension(fichier.getOriginalFilename());
        if (!EXTENSIONS.contains(extension)) {
            throw new BadRequestException("Format d'image non accepté (jpg, jpeg, png, webp ou gif)");
        }
        String nom = UUID.randomUUID() + "." + extension;
        try (InputStream flux = fichier.getInputStream()) {
            Files.copy(flux, dossier.resolve(nom), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            throw new UncheckedIOException("Impossible d'enregistrer le fichier", e);
        }
        return nom;
    }

    private static String extension(String nomOrigine) {
        if (nomOrigine == null) {
            return "";
        }
        int point = nomOrigine.lastIndexOf('.');
        return point < 0 ? "" : nomOrigine.substring(point + 1).toLowerCase(Locale.ROOT);
    }
}
