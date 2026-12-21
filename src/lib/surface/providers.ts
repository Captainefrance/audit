/** Reconnaissance de fournisseurs à partir des noms (MX, NS) et des TXT de vérification. Texte seul, sans logo. */

const MX: [RegExp, string][] = [
  [/(^|\.)(google|googlemail)\.com$/, "Google Workspace"],
  [/\.mail\.protection\.outlook\.com$/, "Microsoft 365"],
  [/\.ovh\.(net|com)$/, "OVHcloud"],
  [/\.protonmail\.ch$/, "Proton Mail"],
  [/\.zoho\.(com|eu|in)$/, "Zoho Mail"],
  [/\.mimecast\.com$/, "Mimecast"],
  [/\.pphosted\.com$|\.ppe-hosted\.com$/, "Proofpoint"],
  [/\.messagelabs\.com$/, "Broadcom Email Security"],
  [/\.barracudanetworks\.com$/, "Barracuda"],
  [/\.(kundenserver\.de|ionos\.(fr|com|de))$/, "IONOS"],
  [/\.gandi\.net$/, "Gandi"],
  [/\.infomaniak\.ch$/, "Infomaniak"],
  [/\.vadesecure\.com$|\.vade\.com$/, "Vade"],
  [/\.mailinblack\.com$/, "Mailinblack"],
  [/\.icloud\.com$/, "iCloud Mail"],
  [/\.yandex\.(net|ru)$/, "Yandex Mail"],
  [/\.mailgun\.org$/, "Mailgun"],
  [/\.amazonaws\.com$/, "Amazon SES / WorkMail"],
  [/\.o2switch\.net$/, "o2switch"],
  [/\.hostinger\.com$/, "Hostinger"],
];

const NS: [RegExp, string][] = [
  [/\.ns\.cloudflare\.com$/, "Cloudflare"],
  [/\.(ovh\.net|anycast\.me)$/, "OVHcloud"],
  [/\.awsdns-\d+\./, "AWS Route 53"],
  [/\.azure-dns\./, "Azure DNS"],
  [/\.googledomains\.com$/, "Google Cloud DNS"],
  [/\.gandi\.net$/, "Gandi"],
  [/\.(ui-dns\.(com|org|de|biz)|ionos\.)/, "IONOS"],
  [/\.domaincontrol\.com$/, "GoDaddy"],
  [/\.registrar-servers\.com$/, "Namecheap"],
  [/\.infomaniak\.ch$/, "Infomaniak"],
  [/\.o2switch\.net$/, "o2switch"],
  [/\.dns\.hostinger\.com$|\.hostinger\./, "Hostinger"],
  [/\.nsone\.net$/, "NS1"],
  [/\.ultradns\./, "UltraDNS"],
  [/\.akam\.net$/, "Akamai"],
  [/\.dnsmadeeasy\.com$/, "DNS Made Easy"],
  [/\.(lwsdns|lws-hosting)\.com$/, "LWS"],
];

/** TXT de vérification de domaine : préfixe → service. */
const TXT: [RegExp, string][] = [
  [/^google-site-verification=/i, "Google (Search Console / Workspace)"],
  [/^MS=ms\d+/i, "Microsoft 365"],
  [/^facebook-domain-verification=/i, "Meta Business"],
  [/^atlassian-domain-verification=/i, "Atlassian"],
  [/^apple-domain-verification=/i, "Apple"],
  [/^docusign=/i, "DocuSign"],
  [/^ZOOM_verify_/i, "Zoom"],
  [/^adobe-idp-site-verification=|^adobe-sign-verification=/i, "Adobe"],
  [/^stripe-verification=/i, "Stripe"],
  [/^globalsign-domain-verification=|^_globalsign-domain-verification=/i, "GlobalSign"],
  [/^hubspot-developer-verification=|^hs-site-verification/i, "HubSpot"],
  [/^slack-domain-verification=/i, "Slack"],
  [/^dropbox-domain-verification=/i, "Dropbox"],
  [/^miro-verification=/i, "Miro"],
  [/^canva-site-verification=/i, "Canva"],
  [/^openai-domain-verification=/i, "OpenAI"],
  [/^anthropic-domain-verification/i, "Anthropic"],
  [/^cisco-ci-domain-verification=/i, "Cisco Webex"],
  [/^webexdomainverification/i, "Cisco Webex"],
  [/^knowbe4-site-verification=/i, "KnowBe4"],
  [/^mailjet-domain-validation=|^mailjet/i, "Mailjet"],
  [/^brevo-code:|^Sendinblue-code:/i, "Brevo"],
  [/^yandex-verification:/i, "Yandex"],
  [/^citrix-verification-code=/i, "Citrix"],
  [/^onetrust-domain-verification=/i, "OneTrust"],
  [/^teamviewer-sso-verification=/i, "TeamViewer"],
  [/^wrike-verification=/i, "Wrike"],
  [/^zapier-domain-verification/i, "Zapier"],
  [/^notion-domain-verification=/i, "Notion"],
  [/^figma-domain-verification=/i, "Figma"],
  [/^github-verification=|^_github-challenge/i, "GitHub"],
  [/^shopify-verification-code=/i, "Shopify"],
  [/^wix-verification-code=/i, "Wix"],
  [/^amazonses:/i, "Amazon SES"],
  [/^mongodb-site-verification=/i, "MongoDB Atlas"],
  [/^jamf-site-verification=/i, "Jamf"],
  [/^intercom-domain-validation=/i, "Intercom"],
];

const match = (list: [RegExp, string][], s: string) => list.find(([re]) => re.test(s))?.[1];

export const mxProvider = (host: string) => match(MX, host.toLowerCase());
export const nsProvider = (host: string) => match(NS, host.toLowerCase());
export const txtService = (txt: string) => match(TXT, txt.trim());

/** Sélecteurs DKIM courants (sondés un par un : une absence ne prouve rien). */
export const DKIM_SELECTORS = [
  "default", "selector1", "selector2", "google", "k1", "k2", "k3", "s1", "s2", "mail", "dkim", "smtp",
  "mandrill", "mxvault", "zoho", "protonmail", "protonmail2", "sig1", "everlytickey1", "cm", "ovh", "mailjet", "sendgrid", "pm",
];
