import { Alert, Platform, type AlertButton } from 'react-native';

/**
 * Alert that also works on the website (react-native-web's Alert.alert does
 * nothing). On the web, a single action button becomes a confirm().
 */
export function notify(title: string, body = '', buttons?: AlertButton[]) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, body, buttons);
    return;
  }
  const text = body ? `${title}\n\n${body}` : title;
  const action = buttons?.find((b) => b.style !== 'cancel');
  if (action && buttons!.length > 1) {
    if (globalThis.confirm?.(text)) action.onPress?.();
  } else {
    globalThis.alert?.(text);
    action?.onPress?.();
  }
}
