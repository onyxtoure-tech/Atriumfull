package com.example.demo.config;

import com.example.demo.service.FichierService;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Sert les images enregistrées : http://localhost:8080/uploads/<nom>. */
@Configuration
public class UploadsConfig implements WebMvcConfigurer {

    private final FichierService fichiers;

    public UploadsConfig(FichierService fichiers) {
        this.fichiers = fichiers;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String lieu = fichiers.dossier().toUri().toString();
        if (!lieu.endsWith("/")) {
            lieu += "/";
        }
        registry.addResourceHandler("/uploads/**").addResourceLocations(lieu);
    }
}
