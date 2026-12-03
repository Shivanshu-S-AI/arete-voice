import React from 'react';
import { LandingExperience } from '@/components/landing/LandingExperience';
import { getServerAuthContext } from '@/lib/auth';
import { getWebPublicEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { actor } = await getServerAuthContext();
  const env = getWebPublicEnv();

  return <LandingExperience actor={actor} studentAppUrl={env.studentAppUrl} />;
}
