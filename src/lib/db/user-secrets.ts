/**
 * Secrets d'un compte, jamais renvoyés au navigateur : à exclure de tout `include` d'un utilisateur
 * dont le résultat peut sortir de l'API (`user: { omit: USER_SECRETS_OMIT }` au lieu de `user: true`).
 */
export const USER_SECRETS_OMIT = { password: true, twoFactorSecret: true, twoFactorBackupCodes: true } as const;
