import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { Wordmark } from '@/components/ui';
import { useAuth } from '@/providers/AuthProvider';

/** Role-based routing on login: client / driver / admin portals. */
export default function Index() {
  const { session, profile, driver, loading } = useAuth();

  if (loading || (session && !profile)) {
    return (
      <View className="flex-1 items-center justify-center bg-navy-deep">
        <Wordmark light size="lg" />
        <ActivityIndicator className="mt-8" color="#F86205" />
      </View>
    );
  }

  if (!session) return <Redirect href="/auth/sign-in" />;
  if (!profile?.full_name) return <Redirect href="/auth/onboarding" />;
  if (profile.role === 'admin') return <Redirect href="/admin" />;
  if (profile.role === 'company') return <Redirect href="/merchant" />;
  if (profile.role === 'driver') return <Redirect href="/driver" />;
  if (driver && !driver.is_approved) return <Redirect href="/auth/pending" />;
  return <Redirect href="/client" />;
}
