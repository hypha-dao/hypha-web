'use client';

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { Image, Combobox } from '@hypha-platform/ui';
import { WalletAddress } from './wallet-address';
import { Tabs, TabsList, TabsTrigger } from '@hypha-platform/ui/server';
import { Space, Person } from '@hypha-platform/core/client';
import { useFilterSpacesListWithDiscoverability } from '@hypha-platform/epics';
import { useTranslations } from 'next-intl';

export type RecipientType = 'member' | 'space';

type RecipientProps = {
  spaces?: Space[];
  members?: Person[];
  value?: string;
  defaultRecipientType?: RecipientType;
  /** When provided, Recipient becomes a controlled component for its type tab. */
  recipientType?: RecipientType;
  onRecipientTypeChange?: (next: RecipientType) => void;
  /** Disables the member/space tab switcher while keeping the selector editable. */
  readOnlyDropdown?: boolean;
  onChange?: (selected: Person | Space | { address: string }) => void;
  readOnly?: boolean;
  emptyMembersMessage?: string;
  emptySpacesMessage?: string;
  label?: string;
  showTabs?: boolean;
  /** When false, only the member/space list can be chosen — no free-typed wallet. */
  allowManualAddress?: boolean;
};

/**
 * The tab an address belongs under: Member when it is a member's, Space when it is a space's.
 * Null when it is neither (a typed wallet address, or the lists have not loaded yet).
 */
export function recipientTypeOfAddress(
  address: string | undefined,
  members: readonly { address?: string | null }[],
  spaces: readonly { address?: string | null }[],
): RecipientType | null {
  if (!address) return null;
  const isMember = members.some((member) => member.address === address);
  const isSpace = spaces.some((space) => space.address === address);
  if (isMember === isSpace) return null;
  return isMember ? 'member' : 'space';
}

export const Recipient = ({
  members = [],
  spaces = [],
  onChange,
  value,
  defaultRecipientType = 'member',
  recipientType: controlledRecipientType,
  onRecipientTypeChange,
  readOnlyDropdown,
  readOnly,
  emptyMembersMessage,
  emptySpacesMessage,
  label,
  showTabs = true,
  allowManualAddress = true,
}: RecipientProps) => {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { filteredSpaces } = useFilterSpacesListWithDiscoverability({
    spaces,
    useGeneralState: true,
  });
  const [uncontrolledRecipientType, setUncontrolledRecipientType] =
    useState<RecipientType>(
      () =>
        recipientTypeOfAddress(value, members, filteredSpaces) ??
        defaultRecipientType,
    );
  const recipientType = controlledRecipientType ?? uncontrolledRecipientType;
  // True once the person has picked a tab or a recipient here themselves.
  const chosenByPersonRef = useRef(false);
  const setRecipientType = (next: RecipientType) => {
    chosenByPersonRef.current = true;
    if (controlledRecipientType === undefined) {
      setUncontrolledRecipientType(next);
    }
    onRecipientTypeChange?.(next);
  };
  const [selected, setSelected] = useState<
    Person | Space | { address: string } | null
  >(null);
  const [manualAddress, setManualAddress] = useState(value || '');

  // The form keeps only the address. An address that was not picked here (a saved draft, a
  // resubmitted proposal) is shown under the tab it belongs to, also when the members and
  // spaces arrive after it. A tab the person picked themselves is never changed.
  useEffect(() => {
    if (controlledRecipientType !== undefined) return;
    if (!value) {
      chosenByPersonRef.current = false;
      return;
    }
    if (chosenByPersonRef.current) return;
    const type = recipientTypeOfAddress(value, members, filteredSpaces);
    if (type) setUncontrolledRecipientType(type);
  }, [value, members, filteredSpaces, controlledRecipientType]);

  useEffect(() => {
    if (value) {
      const foundMember = members.find((r) => r.address === value);
      const foundSpace = filteredSpaces.find((s) => s.address === value);
      setSelected(foundMember || foundSpace || { address: value });
      setManualAddress(value);
    }
  }, [value, members, filteredSpaces]);

  const placeholder =
    recipientType === 'member'
      ? tAgreementFlow('plugins.recipient.selectMemberPlaceholder')
      : tAgreementFlow('plugins.recipient.selectSpacePlaceholder');
  const resolvedLabel = label ?? tAgreementFlow('plugins.recipient.recipient');

  const memberOptions = useMemo(
    () =>
      members.map((member) => ({
        value: String(member.address),
        label: `${member.name} ${member.surname}`,
        searchText: `${member.name} ${member.surname}`.toLowerCase(),
        avatarUrl: member.avatarUrl,
        address: member.address,
      })),
    [members],
  );

  const spaceOptions = useMemo(
    () =>
      filteredSpaces.map((space) => ({
        value: String(space.address),
        label: space.title,
        searchText: space.title.toLowerCase(),
        avatarUrl: space.logoUrl,
        address: space.address,
      })),
    [filteredSpaces],
  );

  const currentOptions =
    recipientType === 'member' ? memberOptions : spaceOptions;

  const handleChange = useCallback(
    (value: string) => {
      if (readOnly) return;
      chosenByPersonRef.current = true;
      const found = currentOptions.find((option) => option.value === value);

      if (found) {
        const source = recipientType === 'member' ? members : filteredSpaces;
        const originalItem = source.find(
          (item) => item.address === found.value,
        );

        if (originalItem) {
          setSelected(originalItem);
          setManualAddress(originalItem.address || '');
          onChange?.(originalItem);
        }
      }
    },
    [
      currentOptions,
      members,
      filteredSpaces,
      recipientType,
      onChange,
      readOnly,
    ],
  );

  const handleAddressChange = useCallback(
    (address: string) => {
      if (readOnly) return;
      chosenByPersonRef.current = true;
      setManualAddress(address);
      const foundMember = members.find((r) => r.address === address);
      const foundSpace = filteredSpaces.find((s) => s.address === address);

      if (foundMember || foundSpace) {
        setSelected(foundMember || foundSpace || null);
        onChange?.(foundMember || foundSpace!);
      } else {
        setSelected(null);
        onChange?.({ address });
      }
    },
    [members, filteredSpaces, onChange, readOnly],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col md:flex-row md:items-center w-full gap-2">
        <div className="flex items-center justify-between gap-2 w-full">
          <label className="text-sm text-neutral-11">{resolvedLabel}</label>
          {showTabs && (
            <Tabs
              value={recipientType}
              onValueChange={(value) =>
                !readOnly &&
                !readOnlyDropdown &&
                setRecipientType(value as 'member' | 'space')
              }
              disabled={readOnly || readOnlyDropdown}
            >
              <TabsList triggerVariant="switch">
                <TabsTrigger variant="switch" value="member">
                  {tAgreementFlow('plugins.recipient.member')}
                </TabsTrigger>
                <TabsTrigger variant="switch" value="space">
                  {tAgreementFlow('plugins.recipient.space')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
        </div>
        <div className="min-w-72 w-full md:w-auto">
          <Combobox
            options={currentOptions}
            placeholder={placeholder}
            onChange={handleChange}
            initialValue={value}
            disabled={readOnly}
            emptyListMessage={
              recipientType === 'member'
                ? emptyMembersMessage
                : emptySpacesMessage
            }
            renderOption={(option) => (
              <>
                {option.avatarUrl && (
                  <Image
                    src={option.avatarUrl}
                    alt={option.label}
                    width={24}
                    height={24}
                    className="rounded-full min-h-5"
                  />
                )}
                <span className="text-ellipsis overflow-hidden text-nowrap">
                  {option.label}
                </span>
              </>
            )}
            renderValue={(option) =>
              option ? (
                <div className="flex items-center gap-2 truncate">
                  {option.avatarUrl && (
                    <Image
                      src={option.avatarUrl}
                      alt={option.label}
                      width={24}
                      height={24}
                      className="rounded-full min-h-5"
                    />
                  )}
                  <span className="truncate text-ellipsis overflow-hidden text-nowrap">
                    {option.label}
                  </span>
                </div>
              ) : (
                placeholder
              )
            }
          />
        </div>
      </div>
      {allowManualAddress ? (
        <WalletAddress
          address={manualAddress}
          onChange={handleAddressChange}
          disabled={readOnly}
        />
      ) : null}
    </div>
  );
};
