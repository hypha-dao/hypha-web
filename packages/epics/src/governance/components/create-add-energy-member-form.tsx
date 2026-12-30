'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { z } from 'zod';
import {
  createAgreementFiles,
  ENERGY_ADD_MEMBER_ERRORS,
  ENERGY_MAX_MEMBER_METER_COUNT,
  prepareAddEnergyMemberOnChain,
  schemaCreateAgreementForm,
  type Person,
  type Space,
} from '@hypha-platform/core/client';
import { CreateEnergyProposalForm } from './create-energy-proposal-form';
import { AddEnergyMemberPlugin } from '../../agreements/plugins/add-energy-member/plugin';
import { useSpaceEnergy } from '../../treasury/hooks/use-space-energy';

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export const CreateAddEnergyMemberForm = ({
  spaceId,
  web3SpaceId,
  spaceSlug,
  successfulUrl,
  backUrl,
  members = [],
  spaces = [],
}: {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  spaceSlug: string;
  successfulUrl: string;
  backUrl?: string;
  members?: Person[];
  spaces?: Space[];
}) => {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const t = useTranslations('Energy');
  const { data: spaceEnergy } = useSpaceEnergy(spaceSlug);
  const communityProxyAddress = spaceEnergy?.activation?.communityProxyAddress;
  const spaceMemberAddresses = React.useMemo(() => {
    const addresses = new Set<string>();
    for (const member of members) {
      const address = member.address?.trim().toLowerCase();
      if (address) addresses.add(address);
    }
    for (const space of spaces) {
      const address = space.address?.trim().toLowerCase();
      if (address) addresses.add(address);
    }
    return addresses;
  }, [members, spaces]);

  const schema = React.useMemo(
    () =>
      schemaCreateAgreementForm.extend(createAgreementFiles).extend({
        energyMember: z.object({
          recipient: z
            .string()
            .trim()
            .regex(ADDRESS_RE, t('validation.selectMemberOrSpace'))
            .refine(
              (value) => spaceMemberAddresses.has(value.toLowerCase()),
              t('validation.mustBeSpaceMember'),
            ),
          meterCount: z
            .string()
            .trim()
            .refine((value) => /^\d+$/.test(value), t('validation.wholeMeters'))
            .refine(
              (value) => Number(value) <= ENERGY_MAX_MEMBER_METER_COUNT,
              t('validation.tooManyMeters', {
                max: ENERGY_MAX_MEMBER_METER_COUNT,
              }),
            ),
        }),
      }),
    [t, spaceMemberAddresses],
  );

  type FormValues = z.infer<typeof schema>;

  const prepareOnChain = (values: FormValues) => {
    try {
      return prepareAddEnergyMemberOnChain({
        proxy: communityProxyAddress,
        memberAddress: values.energyMember.recipient,
        meterCount: values.energyMember.meterCount,
        existingMemberAddresses: spaceEnergy?.members,
        memberDetails: spaceEnergy?.memberDetails,
        memberAddressesOk: spaceEnergy?.memberAddressesOk,
        exportDeviceId: spaceEnergy?.roles?.exportDeviceId,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === ENERGY_ADD_MEMBER_ERRORS.NO_COMMUNITY) {
        throw new Error(t('forms.noEnergyCommunity'));
      }
      if (message === ENERGY_ADD_MEMBER_ERRORS.MEMBER_EXISTS) {
        throw new Error(t('forms.alreadyEnergyMember'));
      }
      if (message === ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE) {
        throw new Error(t('forms.energyRosterUnavailable'));
      }
      if (message === ENERGY_ADD_MEMBER_ERRORS.INVALID_METER_COUNT) {
        throw new Error(
          t('validation.tooManyMeters', {
            max: ENERGY_MAX_MEMBER_METER_COUNT,
          }),
        );
      }
      throw error;
    }
  };

  return (
    <CreateEnergyProposalForm<FormValues>
      schema={schema}
      label={tAgreementFlow('labels.addEnergyMember')}
      stickyHeaderTitle={t('forms.stickyHeaders.addEnergyMember')}
      resubmitTemplateSegment="add-energy-member"
      spaceId={spaceId}
      web3SpaceId={web3SpaceId}
      successfulUrl={successfulUrl}
      backUrl={backUrl}
      plugin={<AddEnergyMemberPlugin members={members} spaces={spaces} />}
      defaultValues={
        {
          energyMember: { recipient: '', meterCount: '0' },
        } as Partial<FormValues>
      }
      mapPayload={(values) => {
        const prepared = prepareOnChain(values);
        return {
          contractMethod: 'addMember',
          communityProxyAddress: prepared.proxy,
          members: [
            t('optimization.metersPerMember', {
              address: prepared.memberAddress,
              count: prepared.deviceIds.length,
            }),
          ],
          memberAddress: prepared.memberAddress,
          deviceIds: prepared.deviceIds.map(String),
          metadataHash: prepared.metadataHash,
        };
      }}
      buildExtraTransactions={(values) => {
        const prepared = prepareOnChain(values);
        return [prepared.transaction];
      }}
    />
  );
};
