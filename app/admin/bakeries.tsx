import { AdminPlaces } from './restaurants';

/** Admin → Bakeries: same editor as restaurants, only bakery places. */
export default function AdminBakeries() {
  return <AdminPlaces only="bakery" />;
}
