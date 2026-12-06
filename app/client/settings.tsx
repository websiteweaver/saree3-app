import { SettingsScreen } from '@/components/SettingsScreen';
import { SignInGate } from '@/components/SignInGate';

export default function ClientSettings() {
  return (
    <SignInGate>
      <SettingsScreen />
    </SignInGate>
  );
}
