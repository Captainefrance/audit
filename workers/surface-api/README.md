# API de l'audit passif de surface

Worker Cloudflare séparé du site (`audit-surface-api`), servi sur `https://api.audit-hq.dev`. Il lit pour le
navigateur ce que le CORS lui interdit : en-têtes et page d'accueil d'un site tiers, `security.txt`, `robots.txt`,
politique MTA-STS, journaux CT (crt.sh, Cert Spotter en secours) et RDAP.

| Route | Rôle |
|---|---|
| `GET /v1/web?domain=` | redirections HTTP→HTTPS, en-têtes de sécurité, cookies (noms et attributs, jamais les valeurs), analyse HTML (generator, scripts tiers et SRI, contenu mixte, formulaires HTTP), fichiers `.well-known` |
| `GET /v1/ct?domain=` | noms de sous-domaines, émetteurs, dernier certificat couvrant le domaine |
| `GET /v1/rdap?domain=` | registrar, dates, statuts (verrou de transfert), DNSSEC |

Garde-fous : GET seulement, chemins fixes, domaine validé, chaque hôte résolu (DoH) et refusé s'il pointe vers une IP
privée, 5 redirections au plus, corps tronqués (512 Ko pour la page, 8 à 16 Ko pour les fichiers), délais courts,
limite de 12 requêtes par minute et par IP, cache d'une heure par domaine, CORS limité à `ALLOWED_ORIGINS`, aucun
journal (observability désactivée).

## Développement

```sh
cd workers/surface-api
npm install
npm run check   # types
npm test        # tests dans le runtime workerd (Miniflare), Internet simulé
```

## Déploiement (à faire une fois, par alan)

Le site lui-même n'a pas besoin de ce Worker pour fonctionner : sans lui, l'outil affiche DNS et messagerie et marque
« Exposition » et « Web et TLS » comme indisponibles.

1. **Déployer le Worker** depuis ce dossier : `npx wrangler login` puis `npm run deploy`. La route
   `custom_domain` de `wrangler.jsonc` crée l'enregistrement DNS `api.audit-hq.dev` et son certificat (le domaine
   audit-hq.dev doit être une zone de ce compte Cloudflare, ce qui est le cas).
   Variante sans terminal : Workers & Pages → Create → Import a repository → ce dépôt, *Root directory*
   `workers/surface-api`, commande de déploiement `npx wrangler deploy`.
2. **Vérifier** : `curl "https://api.audit-hq.dev/v1/rdap?domain=audit-hq.dev"` doit répondre en JSON.
3. **Limite de débit** : le binding `LIMITER` (Workers Rate Limiting) est déclaré dans `wrangler.jsonc` ; rien à
   créer dans le tableau de bord. Pour la modifier, changer `limit` (période 10 ou 60 s).
4. Optionnel plus tard : Turnstile (preuve anti-robot) si la limite par IP ne suffit pas. Il faudra alors autoriser
   `challenges.cloudflare.com` dans la CSP du site (script-src et frame-src).
