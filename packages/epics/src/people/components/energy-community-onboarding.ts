/**
 * Address book and step rules from the Hypha Energy onboarding prototype.
 * Local fixtures only — production will replace lookup with a real grid service.
 */

export const KNOWN_ADDRESSES = [
  {
    address: 'Rue Verte 14, 1210 Brussels',
    community: 'Rue Verte · Brussels',
    homes: 64,
    solar: '380 kWp',
    storage: '620 kWh',
    price: '0.25',
    lat: 50.8571,
    lon: 4.3652,
  },
  {
    address: 'Quai du Canal 8, 1000 Brussels',
    community: 'Canal Nord · Brussels',
    homes: 41,
    solar: '210 kWp',
    storage: '340 kWh',
    price: '0.28',
    lat: 50.8605,
    lon: 4.3478,
  },
  {
    address: 'Lumenstraat 3, 2018 Antwerp',
    community: 'Parc Lumen · Antwerp',
    homes: 52,
    solar: '290 kWp',
    storage: '480 kWh',
    price: '0.26',
    lat: 51.2085,
    lon: 4.412,
  },
] as const;

export type KnownAddress = (typeof KNOWN_ADDRESSES)[number];

const BIOREGIONAL_BASE = {
  homes: 1280,
  solar: '8.4 MWp',
  storage: '12 MWh',
  price: '0.27',
  lat: 50.64,
  lon: 4.67,
};

export const EUROPEAN = {
  address: 'Europe',
  community: 'European citizen community',
  homes: 12400,
  solar: '96 MWp',
  storage: '140 MWh',
  price: '0.29',
  lat: 50.85,
  lon: 4.35,
} as const;

export type CommunityOption = {
  address: string;
  community: string;
  homes: number;
  solar: string;
  storage: string;
  price: string;
  lat: number;
  lon: number;
  region?: string;
};

export const ADDRESS_BOOK = [
  { address: 'Rue Verte 14, 1210 Brussels', region: 'Senne' },
  { address: 'Rue Verte 22, 1210 Brussels', region: 'Senne' },
  { address: 'Quai du Canal 8, 1000 Brussels', region: 'Senne' },
  { address: 'Quai du Canal 16, 1000 Brussels', region: 'Senne' },
  { address: 'Lumenstraat 3, 2018 Antwerp', region: 'Scheldeland' },
  { address: 'Lumenstraat 21, 2018 Antwerp', region: 'Scheldeland' },
  { address: 'Korte Meer 12, 9000 Ghent', region: 'Leie-Schelde' },
  { address: 'Tiensestraat 44, 3000 Leuven', region: 'Dijleland' },
  { address: 'Rue des Bouchers 5, 4000 Liège', region: 'Meuse' },
  { address: 'Aetsveld 27, 3660 Vinkeveen', region: 'De Ronde Venen' },
] as const;

/** Street alone so any house number on it resolves to the same community. */
export function streetKey(address: string): string {
  return address
    .split(',')[0]!
    .toLowerCase()
    .replace(/\s+\d+[a-z]?\s*$/, '')
    .trim();
}

export function findCommunity(query: string): KnownAddress | null {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return null;
  return (
    KNOWN_ADDRESSES.find((a) => {
      const street = streetKey(a.address);
      return (
        a.address.toLowerCase().includes(q) ||
        q.startsWith(street) ||
        street.startsWith(q)
      );
    }) ?? null
  );
}

export function bioregionFor(address: string): CommunityOption {
  const q = address.trim().toLowerCase();
  const region =
    q.length < 3
      ? undefined
      : ADDRESS_BOOK.find((a) => {
          const street = streetKey(a.address);
          return (
            a.address.toLowerCase().includes(q) ||
            q.startsWith(street) ||
            street.startsWith(q)
          );
        })?.region;
  const name = region ?? 'Flanders';
  return {
    ...BIOREGIONAL_BASE,
    address: `${name} bioregion`,
    community: `${name} citizen community`,
    region: name,
  };
}

export function suggestAddresses(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return ADDRESS_BOOK.slice(0, 6).map((a) => a.address);
  const terms = q.split(/[\s,]+/).filter(Boolean);
  return ADDRESS_BOOK.map(({ address }) => {
    const hay = address.toLowerCase();
    const position = hay.startsWith(q) ? 0 : hay.includes(q) ? 1 : 2;
    const covers = terms.every((t) => hay.includes(t)) ? 0 : 1;
    return { address, rank: position + covers };
  })
    .filter((r) => r.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 6)
    .map((r) => r.address);
}

export function mapEmbedUrl(lat: number, lon: number, delta = 0.006): string {
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lon - delta},${
    lat - delta / 1.6
  },${lon + delta},${lat + delta / 1.6}&layer=mapnik`;
}

export const BATTERIES = [
  { id: 'tesla-powerwall-2', name: 'Tesla Powerwall 2', kwh: 13.5, kw: 5 },
  { id: 'tesla-powerwall-3', name: 'Tesla Powerwall 3', kwh: 13.5, kw: 11.5 },
  {
    id: 'byd-hvm-11',
    name: 'BYD Battery-Box Premium HVM 11.0',
    kwh: 11,
    kw: 6,
  },
  { id: 'sonnen-evo-10', name: 'sonnenBatterie evo 10', kwh: 10, kw: 6 },
  { id: 'enphase-iq-5p', name: 'Enphase IQ Battery 5P', kwh: 5, kw: 3.84 },
  { id: 'huawei-luna-2000', name: 'Huawei Luna 2000 · 5 kWh', kwh: 5, kw: 5 },
  { id: 'e3dc-s10e', name: 'E3/DC S10E', kwh: 10, kw: 9 },
  { id: 'other', name: 'Another model', kwh: 0, kw: 0 },
] as const;

export type BatteryModelId = (typeof BATTERIES)[number]['id'] | 'unknown' | '';

export const CONNECT_OPTIONS = [
  {
    id: '1',
    titleKey: 'connect.smartMeter.title',
    noteKey: 'connect.smartMeter.note',
    deliveryKey: 'connect.smartMeter.delivery',
  },
  {
    id: '2',
    titleKey: 'connect.meterReader.title',
    noteKey: 'connect.meterReader.note',
    deliveryKey: 'connect.meterReader.delivery',
  },
  {
    id: '3',
    titleKey: 'connect.devices.title',
    noteKey: 'connect.devices.note',
    deliveryKey: 'connect.devices.delivery',
  },
] as const;

export const SHARE_OPTIONS = [
  {
    id: 'own',
    titleKey: 'share.own.title',
    noteKey: 'share.own.note',
    deliveryKey: 'share.own.delivery',
  },
  {
    id: 'loan',
    titleKey: 'share.loan.title',
    noteKey: 'share.loan.note',
    deliveryKey: 'share.loan.delivery',
  },
  {
    id: 'none',
    titleKey: 'share.none.title',
    noteKey: 'share.none.note',
    deliveryKey: 'share.none.delivery',
  },
] as const;

export type EnergySignupStepKind =
  | 'you'
  | 'address'
  | 'community'
  | 'home'
  | 'share'
  | 'connect'
  | 'done';

export const ENERGY_SIGNUP_STEPS: {
  kind: EnergySignupStepKind;
  labelKey: string;
  titleKey: string;
  bodyKey?: string;
}[] = [
  {
    kind: 'you',
    labelKey: 'steps.you.label',
    titleKey: 'steps.you.title',
  },
  {
    kind: 'address',
    labelKey: 'steps.address.label',
    titleKey: 'steps.address.title',
    bodyKey: 'steps.address.body',
  },
  {
    kind: 'community',
    labelKey: 'steps.community.label',
    titleKey: 'steps.community.title',
    bodyKey: 'steps.community.body',
  },
  {
    kind: 'home',
    labelKey: 'steps.home.label',
    titleKey: 'steps.home.title',
    bodyKey: 'steps.home.body',
  },
  {
    kind: 'share',
    labelKey: 'steps.share.label',
    titleKey: 'steps.share.title',
    bodyKey: 'steps.share.body',
  },
  {
    kind: 'connect',
    labelKey: 'steps.connect.label',
    titleKey: 'steps.connect.title',
    bodyKey: 'steps.connect.body',
  },
  {
    kind: 'done',
    labelKey: 'steps.done.label',
    titleKey: 'steps.done.title',
    bodyKey: 'steps.done.body',
  },
];

export type EnergyHomeAnswers = {
  roof: string;
  battery: string;
  batteryModel: string;
};

export function energyHomeStepBlocked(answers: EnergyHomeAnswers): boolean {
  if (!answers.roof || !answers.battery) return true;
  if (answers.battery === 'yes' && !answers.batteryModel) return true;
  return false;
}

export function energyShareStepBlocked(input: {
  share: string;
  bringOwn: string;
  hasProduction: boolean;
}): boolean {
  if (!input.share) return true;
  if (input.hasProduction && !input.bringOwn) return true;
  return false;
}

export function energyAddressStepBlocked(address: string): boolean {
  return address.trim().length < 3;
}

/** Reveal a newly opened field inside the scroll pane, not the fixed chrome. */
export function revealOnboardingField(
  scroller: HTMLElement,
  field: HTMLElement,
  reducedMotion: boolean,
): void {
  const viewport = scroller.getBoundingClientRect();
  const target = field.getBoundingClientRect();
  const inset = 12;
  let delta = 0;
  if (
    target.height > scroller.clientHeight - inset * 2 ||
    target.top < viewport.top + inset
  ) {
    delta = target.top - viewport.top - inset;
  } else if (target.bottom > viewport.bottom - inset) {
    delta = target.bottom - viewport.bottom + inset;
  }
  if (delta !== 0) {
    scroller.scrollTo({
      top: Math.max(0, scroller.scrollTop + delta),
      behavior: reducedMotion ? 'instant' : 'smooth',
    });
  }
}

const DHO_SPACE_SLUG = /^\/[^/]+\/dho\/([^/?#]+)/;

/** Space slug from a stored auth return path (`/{lang}/dho/{slug}/…`). */
export function spaceSlugFromAuthReturnPath(
  path: string | null | undefined,
): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  const queryIndex = trimmed.indexOf('?');
  const pathname = queryIndex === -1 ? trimmed : trimmed.slice(0, queryIndex);
  const match = pathname.match(DHO_SPACE_SLUG);
  const slug = match?.[1]?.trim();
  return slug || null;
}

export function cityOfAddress(address: CommunityOption | KnownAddress): string {
  return address.address.split(' ').pop() ?? '';
}

export function communitiesNearHome(
  home: CommunityOption,
  bioregion: CommunityOption,
): CommunityOption[] {
  const local = KNOWN_ADDRESSES.some((a) => a.community === home.community);
  if (local) {
    const city = cityOfAddress(home);
    return [
      ...KNOWN_ADDRESSES.filter((a) => cityOfAddress(a) === city),
      bioregion,
      EUROPEAN,
    ];
  }
  return [bioregion, EUROPEAN];
}
