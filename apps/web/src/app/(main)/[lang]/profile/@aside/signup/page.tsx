'use client';

import {
  EnergyCommunitySignupFlow,
  SignupFlow,
  useEnergyCommunitySignup,
  type SignupFlowValues,
} from '@hypha-platform/epics';
import { useAuthentication } from '@hypha-platform/authentication';
import { useCreateProfile } from '@web/hooks/use-create-profile';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export default function SignupPage() {
  const { createProfile, isCreating, error } = useCreateProfile();
  const { user, isLoading } = useAuthentication();
  const { enabled: energySignup, isLoading: energyLoading } =
    useEnergyCommunitySignup();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const onComplete = async (values: SignupFlowValues) => {
    await createProfile(values);
  };

  const flow = energyLoading ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background text-2 text-neutral-11">
      Loading…
    </div>
  ) : energySignup ? (
    <EnergyCommunitySignupFlow
      email={user?.email}
      walletAddress={user?.wallet?.address}
      authLoading={isLoading}
      isCreating={isCreating}
      error={error}
      onComplete={onComplete}
    />
  ) : (
    <SignupFlow
      email={user?.email}
      walletAddress={user?.wallet?.address}
      authLoading={isLoading}
      isCreating={isCreating}
      error={error}
      onComplete={onComplete}
    />
  );

  if (!mounted) return flow;
  return createPortal(flow, document.body);
}
