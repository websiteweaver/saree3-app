import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { isGuest } from '@/lib/guest';
import { ActivityIndicator, View } from 'react-native';
import { useIntroGate } from '@/components/BrandIntro';
import { Wordmark } from '@/components/ui';
import { useMyRestaurants } from '@/lib/restaurantApp';
import { useAuth } from '@/providers/AuthProvider';

/** Role-based routing on login: client / driver / admin / restaurant portals. */
export default function Index() {
  const { session, profile, driver, loading } = useAuth();
  // While the intro animation is in its first seconds, stay on this light screen (hidden under it).
  const introDone = useIntroGate();
  // Restaurant staff (linked by an admin) open straight on their kitchen screen.
  const { places, loading: placesLoading } = useMyRestaurants(session?.user.id);
  const [guest, setGuestState] = useState<boolean | null>(null);
  useEffect(() => { isGuest().then(setGuestState); }, []);

  if (!introDone || loading || (!session && guest === null) || (session && !profile) || (session && placesLoading)) {
    return (
      <View className="flex-1 items-center justify-center bg-navy-deep">
        <Wordmark light size="lg" />
        <ActivityIndicator className="mt-8" color="#F86205" />
      </View>
    );
  }

  if (!session) return <Redirect href={guest ? '/client' : '/auth/sign-in'} />;
  if (!profile?.full_name) return <Redirect href="/auth/onboarding" />;
  if (profile.role === 'admin') return <Redirect href="/admin" />;
  if (places.length && profile.role !== 'driver') return <Redirect href="/restaurant" />;
  if (profile.role === 'company') return <Redirect href="/merchant" />;
  if (profile.role === 'driver') return <Redirect href="/driver" />;
  if (driver && !driver.is_approved) return <Redirect href="/auth/pending" />;
  return <Redirect href="/client" />;
}
