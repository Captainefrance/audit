# Audit passif de surface exposée

Outil `/fr|en/outils/` : à partir d'un nom de domaine, il collecte tout ce qui est récupérable **sans interaction
active** avec l'infrastructure cible, puis il calcule une note sur 100 et donne des recommandations priorisées.

## Règles

- **Passif uniquement.** On fait des requêtes DNS via des résolveurs publics, on lit des annuaires publics (CT logs,
  RDAP) et, au plus, on envoie une requête GET par URL connue (page d'accueil, `/.well-known/…`), soit ce que fait
  n'importe quel navigateur. On ne fait **jamais** de scan de ports, de transfert de zone (AXFR), de brute-force de
  sous-domaines au-delà d'une courte liste de sélecteurs DKIM, ni d'envoi de formulaire ou de test d'injection.
- **Aucune donnée stockée.** Le domaine analysé n'est pas journalisé. Le rapport se recalcule à partir de l'URL
  (`#d=domaine`).
- Côté navigateur : seulement DNS-over-HTTPS (Cloudflare, avec Google en secours), autorisé par la CSP `connect-src`.
  Ce que le CORS masque (en-têtes HTTP, cookies, fichiers d'un site tiers) passe par le Worker `api` (étape 3).

## Étapes

| Étape | Source | Où | État |
|---|---|---|---|
| 1. DNS et e-mail | DoH | navigateur | fait |
| 2. Sous-domaines, AC émettrices, RDAP | CT logs (crt.sh, Cert Spotter en secours), RDAP, puis DoH | Worker `workers/surface-api` + navigateur | fait |
| 3. Web, certificat, fichiers `.well-known` | HTTP GET (une requête par URL connue) | Worker `workers/surface-api` | fait |
| 4. Rapport (partage, export, lien vers le configurateur) | — | navigateur | en partie (partage par URL) |

Le certificat **servi** n'est pas lisible depuis un Worker (fetch n'expose pas la chaîne TLS) : l'outil utilise le
dernier certificat émis pour le domaine dans les journaux CT, et signale une erreur TLS si la connexion HTTPS échoue.

## Inventaire des signaux

Légende : **[1]**, **[2]** et **[3]** désignent l'étape. Gravité d'un échec : C critique, É élevée, M moyenne, F faible,
i information (pas de points).

### DNS et délégation
- [1] Le domaine existe et est résolu (NXDOMAIN signifie un arrêt de l'analyse). i
- [1] Nombre de serveurs NS : au moins 2 (M). Au moins 2 domaines de serveurs NS distincts, pour la redondance du fournisseur (F).
- [1] Les serveurs NS se résolvent (É si l'un d'eux ne se résout pas : délégation boiteuse ou détournable).
- [1] SOA : contact, valeurs refresh/retry/expire/minimum dans les plages de la RFC 1912 (F).
- [1] DNSSEC : enregistrement DS publié et réponse validée (bit AD) (M). SERVFAIL avec AD=0 sur un domaine signé signifie une signature cassée (É).
- [1] CAA : présente (M), liste des AC autorisées, `iodef` (F), cohérence avec les AC réellement utilisées ([2] via les CT logs).
- [1] DNS joker (`*.domaine` résolu) : il masque les erreurs et facilite les sous-domaines trompeurs (F).
- [1] IPv6 publié pour l'apex et www (i).
- [1] Apex et www résolus ; www absent ou incohérent (i).
- [1] Enregistrements A pointant vers des IP privées (RFC 1918, boucle locale) : fuite d'adressage interne (M).
- [1] TXT de vérification tiers (google-site-verification, MS=, atlassian…) : inventaire des services SaaS utilisés (i, utile en OSINT).
- [3] RDAP : date d'expiration du domaine (É à moins de 30 jours), verrous `clientTransferProhibited` (M), registrar, date de création.

### E-mail
- [1] MX : présents, résolus. Domaine sans MX : vérifier la protection d'un domaine qui n'envoie pas de mail (null MX, SPF `-all`, DMARC `reject`).
- [1] SPF : présent (É), un seul enregistrement (É sinon, la RFC 7208 donne alors permerror), syntaxe valide, terminaison `-all` / `~all` / `?all` / `+all` (C pour `+all`),
  au plus 10 requêtes DNS en récursif (É au-delà : permerror), lookups vides, mécanisme `ptr` (F, déconseillé),
  plages IP trop larges (/8 à /15) (M).
- [1] DMARC : présent (É), `p=none` (M), `quarantine` / `reject`, `sp=`, `pct<100` (F), `rua` présent (F), autorisation des
  destinataires de rapports externes (`*._report._dmarc`) (F), alignement `adkim` / `aspf` (i).
- [1] DKIM : sonde d'une liste courte de sélecteurs courants. Clé trouvée : taille RSA estimée (É sous 1024 bits, M à 1024 bits), clé révoquée (`p=` vide), `t=y` mode test (F).
  Aucune clé trouvée ne prouve pas son absence (i).
- [1] MTA-STS : TXT `_mta-sts` (F sans : encore rare, mais utile contre l'interception). [3] fichier de politique `https://mta-sts.<domaine>/.well-known/mta-sts.txt`, mode `enforce`.
- [1] TLS-RPT : `_smtp._tls` (F).
- [1] BIMI : `default._bimi` (i).

### Sous-domaines [2]
- Énumération par les CT logs, puis dédoublonnage et résolution DoH.
- CNAME pendant : la cible ne se résout plus (NXDOMAIN) et le CNAME pointe vers un service cloud connu (C : prise de contrôle possible).
- Noms sensibles exposés (vpn, rdp, citrix, admin, jenkins, gitlab, grafana, kibana, staging, dev, test, old…) (M, indication).
- Sous-domaines qui pointent vers des IP privées (M).
- AC émettrices observées comparées à la CAA (M si une AC hors liste a émis).
- Volume et date des derniers certificats ; certificats joker (i).

### Web et TLS [3]
- Redirection HTTP vers HTTPS (É), HSTS (`max-age` d'au moins 6 mois, `includeSubDomains`, `preload`) (M).
- En-têtes : CSP (M, et qualité : `unsafe-inline` dans les scripts, `*`), `frame-ancestors` / `X-Frame-Options` (M),
  `X-Content-Type-Options` (F), `Referrer-Policy` (F), `Permissions-Policy` (F), COOP/CORP (F).
- Divulgation de versions : `Server`, `X-Powered-By`, `<meta name="generator">` avec numéro de version (F).
- Cookies posés sur la page d'accueil : `Secure`, `HttpOnly`, `SameSite`, préfixes `__Host-` (M).
- CORS : `Access-Control-Allow-Origin: *` avec `credentials` (É).
- `/.well-known/security.txt` : présent, `Contact`, `Expires` non dépassé (F).
- `robots.txt` : chemins révélateurs (admin, backup, api…) (i).
- Scripts tiers chargés par la page d'accueil, avec ou sans SRI (F), et contenu mixte `http://` (M).
- Certificat servi : jours avant expiration (É sous 14 jours), émetteur, couverture SAN de l'apex et de www, type et taille de clé.

### Hors périmètre (volontairement)
- Scans de ports et de services, bannières, tests de vulnérabilité : c'est de l'actif, donc hors du cadre légal sans autorisation.
- Listes noires DNSBL : Spamhaus refuse les requêtes venant des résolveurs publics, ce qui rend les résultats non fiables.
- Fuites d'identifiants (HIBP et équivalents) : ils demandent une clé d'API payante et touchent des données personnelles.

## Note

Chaque contrôle échoué retire des points selon sa gravité : C −40, É −20, M −10, F −3. Un avertissement compte pour la
moitié. La note de chaque catégorie part de 100, avec un plancher à 0. La note globale est une moyenne pondérée des
catégories disponibles (DNS 25, E-mail 30, Exposition 20, Web 25 ; une catégorie non analysée, par exemple si l'API est
injoignable, n'est pas comptée et le rapport le signale). Lettres :
A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, E ≥ 20, F en dessous. Une alerte critique plafonne la note globale à 59 (C au mieux).
