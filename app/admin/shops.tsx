import { AdminPlaces } from './restaurants';

/** Admin → Shops: same editor as restaurants, only shop places. */
export default function AdminShops() {
  return <AdminPlaces only="shop" />;
}
