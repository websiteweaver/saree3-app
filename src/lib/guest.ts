import AsyncStorage from '@react-native-async-storage/async-storage';

/** "Enter as guest": browse restaurants and menus without an account (remembered on this phone). */
const KEY = 'saree3:guest';
export const setGuest = (on: boolean) => (on ? AsyncStorage.setItem(KEY, '1') : AsyncStorage.removeItem(KEY)).catch(() => {});
export const isGuest = async () => {
  try { return (await AsyncStorage.getItem(KEY)) === '1'; } catch { return false; }
};
