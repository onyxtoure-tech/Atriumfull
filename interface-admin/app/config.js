// Seul réglage de l'interface : l'adresse de l'API Spring Boot (avec /api, sans slash final).
// Si l'interface est servie par Spring Boot lui-même (dossier static/admin), laissez la valeur par défaut.
window.ADMIN_CONFIG = {
  apiUrl: "http://localhost:8080/api",
};
