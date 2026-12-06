import { Redirect } from 'expo-router';

/** Pharmacies were removed from SAREE3; old links go to the restaurants page. (This file can be deleted.) */
export default function AdminPharmacies() {
  return <Redirect href="/admin/restaurants" />;
}
