import { redirect } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: string }>;
};

export default async function BuyHyphaRedirect({ params }: PageProps) {
  const { lang } = await params;
  redirect(`/${lang}/invest`);
}
