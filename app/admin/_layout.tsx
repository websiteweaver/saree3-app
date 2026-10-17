import { Redirect, Slot } from 'expo-router';
import { AdminShell } from '@/components/admin';
import { useAuth } from '@/providers/AuthProvider';

export default function AdminLayout() {
  const { profile, loading } = useAuth();
  if (loading) return null;
  if (profile?.role !== 'admin') return <Redirect href="/" />;
  return (
    <AdminShell>
      <Slot />
    </AdminShell>
  );
}
