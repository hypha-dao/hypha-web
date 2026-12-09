'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  MapPin,
} from 'lucide-react';
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  UploadAvatar,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import type { SignupFlowValues } from './signup-flow';
import { SignupShell } from './signup-shell';
import {
  BATTERIES,
  CONNECT_OPTIONS,
  ENERGY_SIGNUP_STEPS,
  EUROPEAN,
  SHARE_OPTIONS,
  bioregionFor,
  communitiesNearHome,
  energyAddressStepBlocked,
  energyHomeStepBlocked,
  energyShareStepBlocked,
  findCommunity,
  mapEmbedUrl,
  revealOnboardingField,
  suggestAddresses,
  type BatteryModelId,
  type CommunityOption,
  type EnergySignupStepKind,
} from './energy-community-onboarding';

type EnergyCommunitySignupFlowProps = {
  email?: string;
  walletAddress?: string;
  authLoading?: boolean;
  isCreating?: boolean;
  error?: string | null;
  onComplete: (values: SignupFlowValues) => Promise<void>;
};

/** Ink on paper — same primary action as Hypha welcome. */
const primaryActionClassName =
  '!bg-foreground !text-background hover:!bg-foreground hover:!text-background';

const signupFieldClassName = 'bg-transparent';

function profileCreateErrorText(
  message: string,
  t: ReturnType<typeof useTranslations<'WelcomeFlow'>>,
): string {
  switch (message) {
    case 'nickname_taken':
      return t('errors.nicknameTaken');
    case 'email_taken':
      return t('errors.emailTaken');
    case 'profile_create_failed':
      return t('errors.createFailed');
    case 'wallet_not_ready':
      return t('errors.walletNotReady');
    case 'wallet_lookup_failed':
      return t('errors.walletLookupFailed');
    case 'wallet_mismatch':
      return t('errors.walletMismatch');
    case 'wallet_taken':
      return t('errors.walletTaken');
    default:
      return message;
  }
}

function OpeningHomeLabel({ label }: { label: string }) {
  const text = label.replace(/[\s.…]+$/u, '');
  return (
    <span className="inline-flex items-center" aria-label={label}>
      <span aria-hidden>{text}</span>
      <span
        aria-hidden
        className="ml-[0.45em] inline-flex items-end gap-[0.22em]"
      >
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="inline-block size-[3px] rounded-full bg-current"
            style={{
              animation: 'signup-opening-dot 1.1s ease-in-out infinite',
              animationDelay: `${index * 160}ms`,
            }}
          />
        ))}
      </span>
    </span>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="grid w-full gap-1.5 text-left">
      <span className="text-1 text-neutral-11">{label}</span>
      {children}
      {hint ? <span className="text-1 text-neutral-10">{hint}</span> : null}
    </label>
  );
}

function ChoiceCard({
  options,
  value,
  onChange,
}: {
  options: readonly {
    id: string;
    title: string;
    note: string;
    delivery?: string;
  }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="grid w-full gap-3" role="radiogroup">
      {options.map((option) => {
        const selected = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.id)}
            className={cn(
              'border px-4 py-4 text-left transition-colors',
              selected
                ? 'border-foreground'
                : 'border-border hover:border-neutral-8',
            )}
          >
            <strong
              className="block text-3 font-medium"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {option.title}
            </strong>
            <span className="mt-1 block text-2 leading-relaxed text-neutral-11">
              {option.note}
            </span>
            {option.delivery ? (
              <em className="mt-2 block text-1 not-italic text-neutral-10">
                {option.delivery}
              </em>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function CapacityField({
  label,
  unit,
  value,
  onChange,
  unsureLabel,
  enterLabel,
  placeholder,
  unsurePlaceholder,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  unsureLabel: string;
  enterLabel: string;
  placeholder: string;
  unsurePlaceholder: string;
}) {
  const unknown = value === 'unknown';
  return (
    <div className="onboarding-capacity grid gap-2 text-left">
      <label className="grid gap-1.5">
        <span className="text-1 text-neutral-11">{label}</span>
        <div className="flex items-center gap-2 border border-border px-3 py-2">
          <Input
            aria-label={label}
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            value={unknown ? '' : value}
            disabled={unknown}
            placeholder={unknown ? unsurePlaceholder : placeholder}
            className={cn(signupFieldClassName, 'border-0 p-0 shadow-none')}
            onChange={(event) => onChange(event.target.value)}
          />
          <span className="shrink-0 text-1 text-neutral-11">{unit}</span>
        </div>
      </label>
      <Button
        type="button"
        variant="ghost"
        colorVariant="neutral"
        className="h-auto justify-start px-0 py-0 text-1 text-neutral-11 underline-offset-2 hover:underline"
        onClick={() => onChange(unknown ? '' : 'unknown')}
      >
        {unknown ? enterLabel : unsureLabel}
      </Button>
    </div>
  );
}

function AddressStep({
  address,
  setAddress,
  t,
}: {
  address: string;
  setAddress: (value: string) => void;
  t: ReturnType<typeof useTranslations<'WelcomeFlow.energy'>>;
}) {
  const match = findCommunity(address);
  const bioregion = bioregionFor(address);
  const spot = match ?? bioregion;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = suggestAddresses(address);
  const listing = open && suggestions.length > 0;

  const pick = (value: string) => {
    setAddress(value);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const n = suggestions.length;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && n) {
      event.preventDefault();
      setOpen(true);
      setActive((current) => {
        if (current < 0) return event.key === 'ArrowDown' ? 0 : n - 1;
        return event.key === 'ArrowDown'
          ? (current + 1) % n
          : (current - 1 + n) % n;
      });
    } else if (event.key === 'Enter' && listing && active >= 0) {
      event.preventDefault();
      pick(suggestions[active]!);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="grid w-full gap-4 text-left">
      <div className="relative">
        <label className="flex items-center gap-2 border border-border px-3 py-2">
          <MapPin className="size-4 shrink-0 text-neutral-11" aria-hidden />
          <Input
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            placeholder={t('address.placeholder')}
            aria-label={t('address.label')}
            autoComplete="street-address"
            role="combobox"
            aria-expanded={listing}
            aria-controls="energy-address-suggestions"
            aria-autocomplete="list"
            aria-activedescendant={
              listing && active >= 0
                ? `energy-address-suggestion-${active}`
                : undefined
            }
            className={cn(signupFieldClassName, 'border-0 p-0 shadow-none')}
          />
        </label>
        {listing ? (
          <ul
            className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto border border-border bg-background"
            id="energy-address-suggestions"
            role="listbox"
            aria-label={t('address.suggestions')}
          >
            {suggestions.map((item, index) => {
              const [street, locality] = item.split(', ');
              const served = findCommunity(item);
              return (
                <li
                  key={item}
                  id={`energy-address-suggestion-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={cn(
                    'flex cursor-pointer items-start justify-between gap-3 px-3 py-2 text-left',
                    index === active && 'bg-neutral-3',
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => pick(item)}
                >
                  <span className="min-w-0">
                    <strong className="block text-2 font-medium">
                      {street}
                    </strong>
                    {locality ? (
                      <small className="text-1 text-neutral-11">
                        {locality}
                      </small>
                    ) : null}
                  </span>
                  <em className="shrink-0 text-1 not-italic text-neutral-10">
                    {served ? served.community : bioregionFor(item).region}
                  </em>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      <div className="relative aspect-[16/10] w-full overflow-hidden border border-border bg-neutral-3">
        <iframe
          key={spot.address}
          title={t('address.mapTitle')}
          src={mapEmbedUrl(spot.lat, spot.lon)}
          loading="lazy"
          className="h-full w-full border-0"
        />
      </div>
      <p className="text-1 text-neutral-10">
        {t('address.mapCreditPrefix')}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {t('address.mapCreditLink')}
        </a>
        {t('address.mapCreditSuffix')}
      </p>
      <p
        className="flex items-start gap-2 text-2 text-neutral-11"
        aria-live="polite"
      >
        {match ? (
          <>
            <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {t('address.served', {
                community: match.community,
                homes: match.homes,
              })}
            </span>
          </>
        ) : address.trim().length >= 3 ? (
          t('address.noLocal', { region: bioregion.region ?? '' })
        ) : (
          t('address.startTyping')
        )}
      </p>
    </div>
  );
}

function CommunityStep({
  home,
  bioregion,
  local,
  value,
  onChange,
  t,
}: {
  home: CommunityOption;
  bioregion: CommunityOption;
  local: boolean;
  value: string;
  onChange: (value: string) => void;
  t: ReturnType<typeof useTranslations<'WelcomeFlow.energy'>>;
}) {
  const near = communitiesNearHome(home, bioregion);
  const pick = near.find((item) => item.community === value) ?? home;

  return (
    <div className="grid w-full gap-4 text-left">
      {!local ? (
        <p className="text-2 leading-relaxed text-neutral-11">
          {t('community.noStreetYet')}
        </p>
      ) : null}
      <div className="relative aspect-[16/10] w-full overflow-hidden border border-border bg-neutral-3">
        <iframe
          title={t('community.mapTitle', { place: home.community })}
          src={mapEmbedUrl(home.lat, home.lon, 0.03)}
          loading="lazy"
          className="h-full w-full border-0"
          tabIndex={-1}
        />
      </div>
      <div className="grid gap-3" role="radiogroup">
        {near.map((item) => {
          const selected = pick.community === item.community;
          const closest =
            item.community === home.community && local
              ? t('community.closest')
              : '';
          return (
            <button
              key={item.community}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(item.community)}
              className={cn(
                'border px-4 py-4 text-left transition-colors',
                selected
                  ? 'border-foreground'
                  : 'border-border hover:border-neutral-8',
              )}
            >
              <strong
                className="block text-3 font-medium"
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {item.community}
              </strong>
              <small className="mt-1 block text-2 text-neutral-11">
                {t('community.homes', {
                  count: item.homes.toLocaleString(),
                })}
                {closest}
              </small>
            </button>
          );
        })}
      </div>
      <div className="grid gap-2 border border-border p-4">
        <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
          {pick.community}
        </p>
        <div className="grid gap-2 text-2">
          <div className="flex justify-between gap-4">
            <span className="text-neutral-11">
              {t('community.sharedSolar')}
            </span>
            <strong>{pick.solar}</strong>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-neutral-11">{t('community.batteries')}</span>
            <strong>{pick.storage}</strong>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-neutral-11">{t('community.rightNow')}</span>
            <strong>{t('community.price', { price: pick.price })}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

function BatteryModelField({
  value,
  onChange,
  t,
}: {
  value: BatteryModelId;
  onChange: (value: BatteryModelId) => void;
  t: ReturnType<typeof useTranslations<'WelcomeFlow.energy'>>;
}) {
  const unknown = value === 'unknown';
  const selected = BATTERIES.find((battery) => battery.id === value);
  const [open, setOpen] = useState(false);

  return (
    <div className="onboarding-battery-model grid gap-2 text-left">
      <Button
        type="button"
        variant="ghost"
        colorVariant="neutral"
        className="h-auto justify-start px-0 py-0 text-1 text-neutral-11 underline-offset-2 hover:underline"
        onClick={() => onChange(unknown ? '' : 'unknown')}
      >
        {unknown ? t('home.chooseModel') : t('home.notSure')}
      </Button>
      <label className="grid gap-1.5">
        <span className="text-1 text-neutral-11">{t('home.batteryModel')}</span>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              colorVariant="neutral"
              role="combobox"
              aria-label={t('home.batteryAria')}
              aria-expanded={open}
              disabled={unknown}
              className="h-auto min-h-10 w-full justify-between rounded-none px-3 py-2 text-left font-normal"
            >
              <span className="min-w-0 truncate">
                {unknown
                  ? t('home.notSure')
                  : selected?.name ?? t('home.selectBattery')}
              </span>
              <ChevronDown className="size-4 shrink-0 opacity-60" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-[var(--radix-popover-trigger-width)] rounded-none p-0"
          >
            <div className="max-h-64 overflow-y-auto py-1">
              {BATTERIES.filter((battery) => battery.id !== 'other').map(
                (battery) => (
                  <button
                    key={battery.id}
                    type="button"
                    role="option"
                    aria-selected={value === battery.id}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-2',
                      value === battery.id && 'bg-neutral-3',
                    )}
                    onClick={() => {
                      onChange(battery.id);
                      setOpen(false);
                    }}
                  >
                    <span>{battery.name}</span>
                    {value === battery.id ? (
                      <Check className="size-4 shrink-0" aria-hidden />
                    ) : null}
                  </button>
                ),
              )}
              <button
                type="button"
                className="w-full border-t border-border px-3 py-2 text-left text-2 text-neutral-11"
                onClick={() => {
                  onChange('other');
                  setOpen(false);
                }}
              >
                {t('home.anotherModel')}
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </label>
    </div>
  );
}

export function EnergyCommunitySignupFlow({
  email,
  walletAddress,
  authLoading = false,
  isCreating,
  error,
  onComplete,
}: EnergyCommunitySignupFlowProps) {
  const tWelcome = useTranslations('WelcomeFlow');
  const t = useTranslations('WelcomeFlow.energy');
  const tProfile = useTranslations('Profile');

  const [index, setIndex] = useState(0);
  const [name, setName] = useState('');
  const [surname, setSurname] = useState('');
  const [nickname, setNickname] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<File | null>(null);
  const [address, setAddress] = useState('');
  const [roof, setRoof] = useState<'' | 'yes' | 'no'>('');
  const [battery, setBattery] = useState<'' | 'yes' | 'no'>('');
  const [solarCapacity, setSolarCapacity] = useState('');
  const [batteryCapacity, setBatteryCapacity] = useState('');
  const [batteryPower, setBatteryPower] = useState('');
  const [batteryModel, setBatteryModel] = useState<BatteryModelId>('');
  const [share, setShare] = useState('');
  const [bringOwn, setBringOwn] = useState('');
  const [community, setCommunity] = useState('');
  const [connect, setConnect] = useState('1');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const previousHome = useRef({ index, roof, battery, batteryModel });

  const step = ENERGY_SIGNUP_STEPS[index];
  const kind: EnergySignupStepKind = step?.kind ?? 'you';
  const last = index === ENERGY_SIGNUP_STEPS.length - 1;
  const bioregion = bioregionFor(address);
  const home = findCommunity(address) ?? bioregion;
  const chosen =
    [home, bioregion, EUROPEAN, ...communitiesNearHome(home, bioregion)].find(
      (item) => item.community === community,
    ) ?? home;
  const hasProduction = roof === 'yes' || battery === 'yes';
  const model = BATTERIES.find((item) => item.id === batteryModel);

  useEffect(() => {
    if (!community && home.community) {
      setCommunity(home.community);
    }
  }, [community, home.community]);

  useEffect(() => {
    const previous = previousHome.current;
    previousHome.current = { index, roof, battery, batteryModel };
    if (kind !== 'home' || previous.index !== index) return;
    let selector = '';
    if (batteryModel !== previous.batteryModel && battery === 'yes') {
      selector =
        batteryModel === 'other'
          ? '.onboarding-battery-fields'
          : batteryModel && batteryModel !== 'unknown'
          ? '.onboarding-spec'
          : '.onboarding-battery-model';
    } else if (battery !== previous.battery && battery === 'yes') {
      selector = '.onboarding-battery-model';
    } else if (roof !== previous.roof && roof === 'yes') {
      selector = '.onboarding-capacity';
    }
    if (!selector) return;
    const frame = requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      const field = scroller?.querySelector<HTMLElement>(selector);
      if (scroller && field) {
        revealOnboardingField(
          scroller,
          field,
          window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        );
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [index, kind, roof, battery, batteryModel]);

  const youError = () => {
    if (!name.trim()) return tProfile('editForm.errors.firstNameRequired');
    if (!surname.trim()) return tProfile('editForm.errors.lastNameRequired');
    const nick = nickname.trim();
    if (!nick) return tProfile('editForm.errors.nicknameRequired');
    if (nick.length > 12) return tProfile('editForm.errors.nicknameMaxLength');
    return null;
  };

  const blocked =
    (kind === 'you' && Boolean(youError())) ||
    (kind === 'address' && energyAddressStepBlocked(address)) ||
    (kind === 'home' &&
      energyHomeStepBlocked({ roof, battery, batteryModel })) ||
    (kind === 'share' &&
      energyShareStepBlocked({ share, bringOwn, hasProduction }));

  const goNext = () => {
    setFieldError(null);
    if (kind === 'you') {
      const message = youError();
      if (message) {
        setFieldError(message);
        return;
      }
    }
    if (!last) setIndex((current) => current + 1);
  };

  const finish = async () => {
    const identityError = youError();
    if (identityError) {
      setFieldError(identityError);
      setIndex(0);
      return;
    }
    if (authLoading || isCreating) return;
    setFieldError(null);
    try {
      await onComplete({
        name: name.trim(),
        surname: surname.trim(),
        nickname: nickname.trim(),
        description: '',
        email: email?.trim() || undefined,
        address: walletAddress || undefined,
        links: [],
        location: address.trim().slice(0, 100) || undefined,
        avatarUrl: avatarUrl ?? undefined,
        // Energy community members join as members; orientation is not asked.
        primaryOrientation: 'member',
        networkOffer: '',
      });
    } catch (err) {
      setFieldError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!step) return null;

  const shownError = fieldError || error;

  return (
    <SignupShell>
      <style>{`
        @keyframes signup-opening-dot {
          0%, 70%, 100% { opacity: 0.25; transform: translateY(0); }
          35% { opacity: 1; transform: translateY(-3px); }
        }
      `}</style>
      <p className="mt-4 w-full text-1 text-neutral-11">
        {tWelcome('step', {
          current: index + 1,
          total: ENERGY_SIGNUP_STEPS.length,
        })}
        {' · '}
        {t(step.labelKey)}
      </p>
      <div className="mt-2 flex w-full justify-center gap-1" aria-hidden>
        {ENERGY_SIGNUP_STEPS.map((item, itemIndex) => (
          <span
            key={item.kind}
            className={cn(
              'h-0.5 w-8 bg-neutral-6',
              itemIndex <= index && 'bg-foreground',
            )}
          />
        ))}
      </div>

      <div className="mt-10 w-full" ref={scrollRef}>
        {kind !== 'done' ? (
          <div className="w-full">
            <h1
              id="energy-onboarding-title"
              className="text-balance text-7 leading-[1.05] font-medium tracking-[-0.03em]"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {t(step.titleKey)}
            </h1>
            {step.bodyKey ? (
              <p className="mx-auto mt-4 max-w-[42ch] text-2 leading-relaxed text-neutral-11">
                {t(step.bodyKey)}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-8 grid w-full gap-5">
          {kind === 'you' ? (
            <div className="flex items-start gap-4 text-left">
              <div className="grid shrink-0 justify-items-center gap-2">
                <span className="text-1 text-neutral-11">
                  {tWelcome('you.icon')}
                </span>
                <UploadAvatar
                  onChange={setAvatarUrl}
                  className="!h-16 !min-h-16 !w-16 !min-w-16 !rounded-none"
                />
              </div>
              <div className="grid min-w-0 flex-1 gap-2">
                <Field label={tWelcome('you.firstName')}>
                  <Input
                    value={name}
                    autoComplete="given-name"
                    required
                    className={signupFieldClassName}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Field label={tWelcome('you.lastName')}>
                  <Input
                    value={surname}
                    autoComplete="family-name"
                    required
                    className={signupFieldClassName}
                    onChange={(event) => setSurname(event.target.value)}
                  />
                </Field>
                <Field
                  label={tWelcome('you.nickname')}
                  hint={tWelcome('you.nicknameHint')}
                >
                  <Input
                    value={nickname}
                    maxLength={12}
                    autoComplete="username"
                    required
                    className={signupFieldClassName}
                    onChange={(event) => setNickname(event.target.value)}
                  />
                </Field>
              </div>
            </div>
          ) : null}

          {kind === 'address' ? (
            <AddressStep address={address} setAddress={setAddress} t={t} />
          ) : null}

          {kind === 'community' ? (
            <CommunityStep
              home={home}
              bioregion={bioregion}
              local={findCommunity(address) != null}
              value={chosen.community}
              onChange={setCommunity}
              t={t}
            />
          ) : null}

          {kind === 'home' ? (
            <div className="grid gap-5 text-left">
              <div>
                <p className="mb-3 text-1 tracking-[0.12em] text-neutral-11 uppercase">
                  {t('home.solar')}
                </p>
                <ChoiceCard
                  options={[
                    {
                      id: 'yes',
                      title: t('home.yes'),
                      note: t('home.solarYesNote'),
                    },
                    {
                      id: 'no',
                      title: t('home.no'),
                      note: t('home.solarNoNote'),
                    },
                  ]}
                  value={roof}
                  onChange={(id) => setRoof(id as 'yes' | 'no')}
                />
                {roof === 'yes' ? (
                  <div className="mt-4">
                    <CapacityField
                      label={t('home.solarGeneration')}
                      unit={t('home.kwhYear')}
                      value={solarCapacity}
                      onChange={setSolarCapacity}
                      unsureLabel={t('home.notSure')}
                      enterLabel={t('home.enterCapacity')}
                      placeholder={t('home.capacityPlaceholder')}
                      unsurePlaceholder={t('home.notSurePlaceholder')}
                    />
                  </div>
                ) : null}
              </div>
              <div>
                <p className="mb-3 text-1 tracking-[0.12em] text-neutral-11 uppercase">
                  {t('home.battery')}
                </p>
                <ChoiceCard
                  options={[
                    {
                      id: 'yes',
                      title: t('home.yes'),
                      note: t('home.batteryYesNote'),
                    },
                    {
                      id: 'no',
                      title: t('home.no'),
                      note: t('home.batteryNoNote'),
                    },
                  ]}
                  value={battery}
                  onChange={(id) => setBattery(id as 'yes' | 'no')}
                />
                {battery === 'yes' ? (
                  <div className="mt-4 grid gap-4">
                    <BatteryModelField
                      value={batteryModel}
                      onChange={setBatteryModel}
                      t={t}
                    />
                    {model && model.id !== 'other' ? (
                      <div className="onboarding-spec grid grid-cols-2 gap-3 border border-border p-3 text-2">
                        <span className="text-neutral-11">
                          {t('home.holds')}{' '}
                          <strong className="text-foreground">
                            {model.kwh} kWh
                          </strong>
                        </span>
                        <span className="text-neutral-11">
                          {t('home.givesBack')}{' '}
                          <strong className="text-foreground">
                            {model.kw} kW
                          </strong>
                        </span>
                      </div>
                    ) : null}
                    {model?.id === 'other' ? (
                      <div className="onboarding-battery-fields grid gap-4">
                        <CapacityField
                          label={t('home.batteryCapacity')}
                          unit="kWh"
                          value={batteryCapacity}
                          onChange={setBatteryCapacity}
                          unsureLabel={t('home.notSure')}
                          enterLabel={t('home.enterCapacity')}
                          placeholder={t('home.capacityPlaceholder')}
                          unsurePlaceholder={t('home.notSurePlaceholder')}
                        />
                        <CapacityField
                          label={t('home.batteryPower')}
                          unit="kW"
                          value={batteryPower}
                          onChange={setBatteryPower}
                          unsureLabel={t('home.notSure')}
                          enterLabel={t('home.enterCapacity')}
                          placeholder={t('home.capacityPlaceholder')}
                          unsurePlaceholder={t('home.notSurePlaceholder')}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {kind === 'share' ? (
            <div className="grid gap-5 text-left">
              {hasProduction ? (
                <>
                  <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
                    {t('share.bringOwnLabel')}
                  </p>
                  <ChoiceCard
                    options={[
                      {
                        id: 'yes',
                        title: t('home.yes'),
                        note: t('share.bringOwnYes'),
                      },
                      {
                        id: 'no',
                        title: t('home.no'),
                        note: t('share.bringOwnNo'),
                      },
                    ]}
                    value={bringOwn}
                    onChange={setBringOwn}
                  />
                  <p className="text-1 tracking-[0.12em] text-neutral-11 uppercase">
                    {t('share.ownLabel')}
                  </p>
                </>
              ) : null}
              <ChoiceCard
                options={SHARE_OPTIONS.map((option) => ({
                  id: option.id,
                  title: t(option.titleKey),
                  note: t(option.noteKey),
                  delivery: t(option.deliveryKey),
                }))}
                value={share}
                onChange={setShare}
              />
            </div>
          ) : null}

          {kind === 'connect' ? (
            <ChoiceCard
              options={CONNECT_OPTIONS.map((option) => ({
                id: option.id,
                title: t(option.titleKey),
                note: t(option.noteKey),
                delivery: t(option.deliveryKey),
              }))}
              value={connect}
              onChange={setConnect}
            />
          ) : null}

          {kind === 'done' ? (
            <div className="grid justify-items-center gap-4 text-center">
              <h1
                id="energy-onboarding-title"
                className="text-balance text-7 leading-[1.05] font-medium tracking-[-0.03em]"
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {t('steps.done.welcome', { community: chosen.community })}
              </h1>
              <p className="max-w-[42ch] text-2 leading-relaxed text-neutral-11">
                {t('steps.done.body')}
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {authLoading ? (
        <p className="mt-3 w-full text-1 text-neutral-11">
          {tWelcome('walletWait')}
        </p>
      ) : null}
      {shownError ? (
        <p className="mt-4 w-full text-2 text-error-11" role="alert">
          {profileCreateErrorText(shownError, tWelcome)}
        </p>
      ) : null}

      <div className="mt-6 flex w-full flex-nowrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          className="shrink-0"
          style={{ visibility: index === 0 ? 'hidden' : undefined }}
          disabled={isCreating}
          onClick={() => {
            setFieldError(null);
            setIndex((current) => Math.max(0, current - 1));
          }}
        >
          <ArrowLeft className="size-4" aria-hidden />
          {tWelcome('back')}
        </Button>
        <Button
          type="button"
          className={cn(primaryActionClassName, 'min-w-0 flex-1')}
          disabled={blocked || authLoading || (last && isCreating)}
          onClick={() => {
            if (last) {
              void finish();
              return;
            }
            goNext();
          }}
        >
          {last ? (
            isCreating ? (
              <OpeningHomeLabel label={tWelcome('saving')} />
            ) : authLoading ? (
              tWelcome('walletWait')
            ) : (
              t('createAccount')
            )
          ) : (
            <>
              {t('next')}
              <ArrowRight className="ml-1 size-4" aria-hidden />
            </>
          )}
        </Button>
      </div>
    </SignupShell>
  );
}
