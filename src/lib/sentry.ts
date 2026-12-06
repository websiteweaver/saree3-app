// Error tracking (Sentry): crashes and errors on customers' phones and on the web app are reported
// automatically, with the screen and the line that failed. Off until EXPO_PUBLIC_SENTRY_DSN is set
// (the project's DSN is not a password: it only lets the app send error reports).
import * as Sentry from '@sentry/react-native';

// Tolerates a pasted "https://https//…" (the scheme typed twice).
const dsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim().replace(/^(https?:\/\/)+(https?\/\/)?/, 'https://');
export const sentryOn = !!dsn && !__DEV__;

if (sentryOn) {
  Sentry.init({
    dsn,
    environment: 'production',
    sendDefaultPii: false, // no names, emails or IPs in the reports
    tracesSampleRate: 0, // errors only, no performance tracing (stays inside the free plan)
  });
}

/** Tag reports with the account id (not the name/phone) so one person's problems can be grouped. */
export const setErrorUser = (id: string | null | undefined) => {
  if (sentryOn) Sentry.setUser(id ? { id } : null);
};

/** Wraps the root component so crashes in any screen are caught and reported. */
export const withErrorTracking = <T,>(component: T): T => (sentryOn ? (Sentry.wrap(component as never) as T) : component);
