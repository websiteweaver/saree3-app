import { Redirect, Slot } from 'expo-router';
import { SwipeBack } from '@/components/SwipeBack';
import { AdminShell, NumberPromptHost } from '@/components/admin';
import { useAuth } from '@/providers/AuthProvider';

export default function AdminLayout() {
  const { profile, loading } = useAuth();
  if (loading) return null;
  if (profile?.role !== 'admin') return <Redirect href="/" />;
  return (
    <AdminShell>
      <Slot />
      <NumberPromptHost />
      <SwipeBack home="/admin" mains={['/admin']} />
    </AdminShell>
  );
}
