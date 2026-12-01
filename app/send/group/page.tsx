import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { WeddingWorkspace } from '@/components/wedding/WeddingWorkspace';
import { ADMIN_COOKIE_NAME } from '@/lib/admin-auth';
import { studioProfile } from '@/lib/wedding/profiles';
import { resolveThankYouRobots } from '@/lib/wedding/metadata';
import { isWeddingFounderCohortCookie } from '@/lib/wedding/server';
import '@/app/thank-you/wedding.css';

export const dynamic = 'force-dynamic';
const profile = 'corporate';
export function generateMetadata(): Metadata {
  const studio=studioProfile(profile);
  return {title:{absolute:studio.label+' | SendMyNotes'},description:studio.description,robots:resolveThankYouRobots(),alternates:{canonical:'https://sendmynotes.com'+studio.path}};
}
export default async function StudioPage() {
  const store=await cookies();
  const founder=isWeddingFounderCohortCookie(store.get(ADMIN_COOKIE_NAME)?.value);
  if(process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED !== 'true' && !founder) notFound();
  return <WeddingWorkspace profile={profile} purchasingOpen={process.env.WEDDING_CHECKOUT_ENABLED==='true'||founder} stagingReviewOnly={process.env.STAGING_REVIEW_ONLY==='true'}/>;
}
