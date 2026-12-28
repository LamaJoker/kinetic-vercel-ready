/**
 * Adresse des liens envoyés, à part du reste du partage (share-link.domain) : le démarrage la
 * reconnaît, le code qui écrit et lit ces liens n'est chargé que s'il sert.
 */

/**
 * Adresse réservée aux liens envoyés, sans page à elle : le site affiche l'accueil. Android ouvre
 * l'app installée pour elle seule (AndroidManifest.xml, assetlinks.json) : un lien vers une page du
 * site, ou un retour de connexion, reste dans le navigateur. Avant la 10.15.3, les liens partaient
 * vers l'accueil (`/#import=…`) : ils restent lus.
 */
export const SHARE_PATH = '/partage';

/** L'adresse est celle d'un lien envoyé, même coupé avant son contenu. */
export function isShareAddress(address: string): boolean {
  return /^https?:\/\/[^/]+\/partage\b/.test(address);
}
