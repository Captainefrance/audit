/**
 * Icônes de la vue réseau, dessinées pour le site (aucun logo d'éditeur).
 *
 * Boîte de 48 × 48 centrée sur 0,0. Classes :
 * - `ti-b` : silhouette (couleur du niveau, reflet ajouté par-dessus) ;
 * - `ti-l` : traits de détail ; `ti-f` : aplats de détail ;
 * - `ti-a` : pastille d'accent (bouclier, entonnoir…).
 * Les couleurs viennent des variables CSS du nœud (--i-fill, --i-stroke, --i-detail).
 */
export interface Icon { b: string; d: string }

const CLOUD = '<path class="ti-b" d="M-17 15 H18 A12 12 0 0 0 20 -8 A15 15 0 0 0 -7 -15 A12 12 0 0 0 -24 -3 A10 10 0 0 0 -17 15 Z"/>';
const SCREEN = '<path class="ti-b" d="M-24 -21 H24 V9 H-24 Z M-6 9 H6 L8 16 H-8 Z M-16 16 H16 V20 H-16 Z"/>';
const TOWER = '<rect class="ti-b" x="-14" y="-24" width="28" height="48" rx="3"/>';
const SHIELD = '<path class="ti-b" d="M0 -23 L21 -15 V2 C21 14 11 21 0 25 C-11 21 -21 14 -21 2 V-15 Z"/>';
const BUILDING = '<path class="ti-b" d="M-21 23 V-13 L0 -24 L21 -13 V23 Z"/>';
const globe = (cx: number, cy: number, r: number) =>
  `<g class="ti-l"><circle cx="${cx}" cy="${cy}" r="${r}"/><path d="M${cx - r} ${cy}h${2 * r}M${cx} ${cy - r}c${-r * 0.45} ${r * 0.5} ${-r * 0.45} ${r * 1.5} 0 ${2 * r}M${cx} ${cy - r}c${r * 0.45} ${r * 0.5} ${r * 0.45} ${r * 1.5} 0 ${2 * r}"/></g>`;
const gear = (cx: number, cy: number) =>
  `<g transform="translate(${cx} ${cy})"><circle class="ti-a" r="8"/><circle r="3" fill="#fff"/></g>`;

export const ICONS: Record<string, Icon> = {
  internet: { b: CLOUD, d: globe(0, 2, 8.5) },
  saas: {
    b: CLOUD,
    d: '<g class="ti-f"><rect x="-9" y="-5" width="7" height="7" rx="1.5"/><rect x="1" y="-5" width="7" height="7" rx="1.5"/><rect x="-9" y="5" width="7" height="7" rx="1.5"/><rect x="1" y="5" width="7" height="7" rx="1.5"/></g>',
  },
  iaas: { b: CLOUD, d: '<g class="ti-f"><rect x="-10" y="-6" width="20" height="5" rx="1.5"/><rect x="-10" y="1" width="20" height="5" rx="1.5"/><rect x="-10" y="8" width="20" height="5" rx="1.5"/></g>' },
  laptop: { b: '<path class="ti-b" d="M-19 -19 H19 V7 H-19 Z M-26 9 H26 L22 16 H-22 Z"/>', d: '<rect class="ti-f ti-screen" x="-15" y="-15" width="30" height="18" rx="1.5"/>' },
  site: { b: BUILDING, d: '<g class="ti-f"><rect x="-14" y="-8" width="8" height="7"/><rect x="6" y="-8" width="8" height="7"/><rect x="-14" y="4" width="8" height="7"/><rect x="6" y="4" width="8" height="7"/><rect x="-4" y="11" width="8" height="12"/></g>' },
  mail: {
    b: '<rect class="ti-b" x="-24" y="-16" width="48" height="32" rx="3"/>',
    d: '<path class="ti-l" d="M-24 -14 L0 4 L24 -14"/><path class="ti-a" d="M13 3 l9 3 v7 c0 6 -5 9 -9 11 c-4 -2 -9 -5 -9 -11 v-7 Z"/>',
  },
  router: {
    b: '<path class="ti-b" d="M-25 -6 A25 9 0 0 1 25 -6 V8 A25 9 0 0 1 -25 8 Z"/>',
    d: '<ellipse class="ti-rim" cx="0" cy="-6" rx="25" ry="9"/><path class="ti-l ti-thick" d="M-15 -6h9M-9 -9l3 3-3 3M15 -6h-9M9 -9l-3 3 3 3"/>',
  },
  ddos: { b: SHIELD, d: '<path class="ti-l ti-thick" d="M-11 -6h16M1 -10l5 4-5 4M-11 3h16M1 -1l5 4-5 4M-11 12h11"/>' },
  vpn: {
    b: '<path class="ti-b" d="M-13 -5 V-11 A13 13 0 0 1 13 -11 V-5 H8 V-11 A8 8 0 0 0 -8 -11 V-5 Z M-19 -5 H19 V23 H-19 Z"/>',
    d: '<circle class="ti-f" cx="0" cy="6" r="4"/><path class="ti-l ti-thick" d="M0 8v8"/>',
  },
  webfilter: { b: '<circle class="ti-b" cx="0" cy="0" r="21"/>', d: `${globe(0, 0, 21)}<path class="ti-a" d="M7 8 h18 l-7 8 v7 l-4 2 v-9 Z"/>` },
  firewall: {
    b: '<rect class="ti-b" x="-25" y="-18" width="50" height="36" rx="4"/>',
    d: '<path class="ti-l" d="M-25 -6H25M-25 6H25M-8 -18V-6M12 -18V-6M-18 -6V6M2 -6V6M20 -6V6M-8 6V18M12 6V18"/>',
  },
  waf: { b: SHIELD, d: globe(0, 1, 10) },
  ndr: {
    b: '<rect class="ti-b" x="-24" y="-14" width="48" height="28" rx="4"/>',
    d: '<path class="ti-l" d="M-18 4 L-10 4 L-6 -6 L-1 9 L3 0 L7 4 L18 4"/><g transform="translate(14 -9)"><circle class="ti-a" r="8"/><path d="M-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 M2.5 2.5 l3 3" stroke="#fff" stroke-width="1.6" fill="none"/></g>',
  },
  switch: {
    b: '<path class="ti-b" d="M-25 -4 L-15 -13 H25 V5 L15 14 H-25 Z"/>',
    d: '<path class="ti-rim" d="M-25 -4 H15 L25 -13 M15 -4 V14"/><path class="ti-l ti-thick" d="M-19 3h26M2 0l5 3-5 3M7 9h-26M-14 6l-5 3 5 3"/>',
  },
  workstation: { b: SCREEN, d: '<rect class="ti-f ti-screen" x="-19" y="-16" width="38" height="21" rx="1.5"/>' },
  wifi: {
    b: '<rect class="ti-b" x="-22" y="6" width="44" height="14" rx="4"/>',
    d: '<g class="ti-l ti-thick"><path d="M-14 -4 A20 20 0 0 1 14 -4"/><path d="M-8 1 A11 11 0 0 1 8 1"/></g><circle class="ti-f" cx="0" cy="13" r="2.5"/><circle class="ti-f ti-led" cx="14" cy="13" r="2"/>',
  },
  server: { b: TOWER, d: '<path class="ti-l" d="M-9 -15h18M-9 -8h18M-9 -1h18"/><circle class="ti-f" cx="-6" cy="15" r="2"/><circle class="ti-f" cx="1" cy="15" r="2"/>' },
  directory: {
    b: '<rect class="ti-b" x="-23" y="-21" width="46" height="42" rx="5"/>',
    d: '<g class="ti-f"><circle cx="-7" cy="-5" r="6"/><path d="M-19 15 c0 -9 5 -13 12 -13 s12 4 12 13 Z"/><circle cx="10" cy="-2" r="5" opacity="0.8"/><path d="M5 15 c0 -5 2 -10 7 -11 c5 1 8 5 8 11 Z" opacity="0.8"/></g>',
  },
  webserver: { b: TOWER, d: `<path class="ti-l" d="M-9 -15h18M-9 -8h18"/>${'<g transform="translate(8 10)"><circle class="ti-a" r="9"/><path d="M-9 0h18M0 -9c-4 4 -4 14 0 18M0 -9c4 4 4 14 0 18" stroke="#fff" stroke-width="1.3" fill="none"/></g>'}` },
  bastion: {
    b: '<rect class="ti-b" x="-24" y="-18" width="48" height="36" rx="4"/>',
    d: '<path class="ti-l ti-thick" d="M-16 -6 l6 5 -6 5 M-5 6 h10"/><g transform="translate(13 -6)"><circle class="ti-a" r="8"/><circle cx="-2" cy="0" r="2.4" fill="#fff"/><path d="M0 0 h5 v3" stroke="#fff" stroke-width="1.6" fill="none"/></g>',
  },
  storage: {
    b: '<path class="ti-b" d="M-20 -15 A20 7 0 0 1 20 -15 V15 A20 7 0 0 1 -20 15 Z"/>',
    d: '<ellipse class="ti-rim" cx="0" cy="-15" rx="20" ry="7"/><g class="ti-l ti-thick"><path d="M8 6 A9 9 0 1 1 5 -2"/><path d="M5 -7 v6 h6"/></g>',
  },
  otgw: { b: '<rect class="ti-b" x="-25" y="-18" width="50" height="36" rx="4"/>', d: `<path class="ti-l" d="M-25 -6H6M-25 6H6M-8 -18V-6M-18 -6V6M-8 6V18"/>${gear(13, 0)}` },
  plc: {
    b: '<rect class="ti-b" x="-22" y="-20" width="44" height="40" rx="3"/>',
    d: '<path class="ti-l" d="M-22 -10H22M-22 12H22"/><g class="ti-f"><circle cx="-14" cy="-15" r="1.8"/><circle cx="-8" cy="-15" r="1.8"/><circle cx="-2" cy="-15" r="1.8"/><circle cx="-14" cy="16" r="1.8"/><circle cx="-8" cy="16" r="1.8"/><circle cx="-2" cy="16" r="1.8"/><rect x="-16" y="-5" width="14" height="12" rx="1.5"/></g>' + gear(11, 1),
  },
  logs: { b: '<path class="ti-b" d="M-14 -23 H9 L17 -15 V23 H-14 Z"/>', d: '<path class="ti-l" d="M-8 -11h18M-8 -4h18M-8 3h18M-8 10h12M-8 17h15"/>' },
  siem: { b: SCREEN, d: '<polyline class="ti-l ti-thick" points="-18,1 -10,-3 -4,-12 3,-5 10,-14 18,-8"/>' },
  soc: {
    b: '<circle class="ti-b" cx="0" cy="-7" r="11"/><path class="ti-b" d="M-20 23 C-20 9 -11 4 0 4 C11 4 20 9 20 23 Z"/>',
    d: '<path class="ti-l ti-thick" d="M-12 -6 A12 12 0 0 1 12 -6"/><rect class="ti-f" x="-15" y="-8" width="5" height="9" rx="2"/><rect class="ti-f" x="10" y="-8" width="5" height="9" rx="2"/><path class="ti-l" d="M12 1 Q10 7 3 7"/>',
  },
  attacker: {
    b: '<path class="ti-b" d="M0 -25 C14 -25 20 -13 20 -2 C20 8 16 12 22 23 H-22 C-16 12 -20 8 -20 -2 C-20 -13 -14 -25 0 -25 Z"/>',
    d: '<path d="M-10 -6 C-10 -16 10 -16 10 -6 C10 4 -10 4 -10 -6 Z" fill="#3b0d0a"/><circle cx="-4" cy="-6" r="1.6" fill="#fca5a5"/><circle cx="4" cy="-6" r="1.6" fill="#fca5a5"/>',
  },
};

/** Icône de chaque nœud de la vue réseau. */
export const NODE_ICON: Record<string, string> = {
  internet: "internet",
  cloudApps: "saas",
  iaas: "iaas",
  attacker: "attacker",
  remoteUsers: "laptop",
  branches: "site",
  mailsec: "mail",
  wan: "router",
  ddos: "ddos",
  remote: "vpn",
  webfilter: "webfilter",
  firewall: "firewall",
  waf: "waf",
  ndr: "ndr",
  switch: "switch",
  postes: "workstation",
  wifi: "wifi",
  compute: "server",
  idp: "directory",
  dmz: "webserver",
  bastion: "bastion",
  backup: "storage",
  otgw: "otgw",
  plc: "plc",
  logs: "logs",
  siem: "siem",
  soc: "soc",
  drsite: "site",
};
