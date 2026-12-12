import { VerifyBankingPage } from './_components/verify-banking-page';

type PageProps = {
  searchParams?: Promise<{ token?: string; signed_agreement_id?: string }>;
};

/**
 * Public page (#2288, #2903) — no Privy auth gate. See VerifyBankingPage for details. Bridge's
 * terms page sends the contact back here with `signed_agreement_id` appended to the same URL.
 */
export default async function Page(props: PageProps) {
  const searchParams = await props.searchParams;
  const token = searchParams?.token?.trim() || null;
  const signedAgreementId = searchParams?.signed_agreement_id?.trim() || null;

  return (
    <VerifyBankingPage token={token} signedAgreementId={signedAgreementId} />
  );
}
