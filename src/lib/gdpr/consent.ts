/** Clé et version du consentement cookies (localStorage). */
export const COOKIE_CONSENT_KEY = "edupilot_cookie_consent";
export const COOKIE_CONSENT_VERSION = "1";

/**
 * Script inline exécuté dans le <head> avec le nonce CSP, avant le premier
 * rendu : masque le bandeau déjà consenti sans attendre l'hydratation. Le
 * bandeau est rendu côté serveur pour être peint immédiatement (LCP).
 */
export const COOKIE_CONSENT_BOOT_SCRIPT = `(function(){try{if(localStorage.getItem("edupilot_cookie_consent")==="1"){document.documentElement.setAttribute("data-cookie-consent","1")}}catch(e){}})();`;
