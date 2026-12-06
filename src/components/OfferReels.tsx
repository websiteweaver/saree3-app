import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { offerLive, offerVideoUrl, posterLive, posterUrl, type RestaurantOffer, type RestaurantPoster } from '@/lib/offers';
import { beirutToday } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/providers/LanguageProvider';

type Reel = RestaurantOffer & { restaurants: { id: string; name: string; name_ar: string | null; is_active: boolean } | null };

type PosterRow = RestaurantPoster & { restaurants: { id: string; name: string; name_ar: string | null; is_active: boolean } | null };

function PosterCard({ r }: { r: PosterRow }) {
  const { lang } = useI18n();
  const name = lang === 'ar' ? r.restaurants?.name_ar ?? r.restaurants?.name : r.restaurants?.name;
  return (
    <Pressable onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.restaurant_id } })}
      accessibilityRole="button" accessibilityLabel={name ?? ''}
      className="overflow-hidden rounded-3xl bg-navy-deep" style={{ width: 150, height: 260 }}>
      <Image source={{ uri: posterUrl(r.image_path) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      <View className="absolute bottom-0 left-0 right-0 p-2" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <Text numberOfLines={1} className="text-sm font-black text-white">{name}</Text>
      </View>
    </Pressable>
  );
}

function ReelCard({ r }: { r: Reel }) {
  const { lang } = useI18n();
  const player = useVideoPlayer(offerVideoUrl(r.video_path!), (p) => { p.loop = true; p.muted = true; p.play(); });
  const name = lang === 'ar' ? r.restaurants?.name_ar ?? r.restaurants?.name : r.restaurants?.name;
  return (
    <Pressable onPress={() => router.push({ pathname: '/client/restaurant/[id]', params: { id: r.restaurant_id } })}
      accessibilityRole="button" accessibilityLabel={`${name} -${r.pct}%`}
      className="overflow-hidden rounded-3xl bg-navy-deep" style={{ width: 150, height: 260 }}>
      <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="cover" nativeControls={false} />
      <View className="absolute left-2 top-2 rounded-full bg-danger px-2 py-0.5"><Text className="text-xs font-black text-white">-{r.pct}%</Text></View>
      <View className="absolute bottom-0 left-0 right-0 p-2" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <Text numberOfLines={1} className="text-sm font-black text-white">{name}</Text>
      </View>
    </Pressable>
  );
}

/** Home "🔥 Offers": the restaurants' offer reels. Hidden when no live offer has a video or an image. */
export function OfferReels() {
  const { t, textStart } = useI18n();
  const [reels, setReels] = useState<Reel[]>([]);
  const [posters, setPosters] = useState<PosterRow[]>([]);
  useEffect(() => {
    (async () => {
      const [{ data }, { data: pdata }, today] = await Promise.all([
        supabase.from('menu_offers').select('*, restaurants(id, name, name_ar, is_active)').eq('is_active', true).not('video_path', 'is', null).order('created_at', { ascending: false }).limit(12),
        supabase.from('restaurant_posters').select('*, restaurants(id, name, name_ar, is_active)').eq('is_active', true).order('created_at', { ascending: false }).limit(12),
        beirutToday(),
      ]);
      setPosters(((pdata as PosterRow[]) ?? []).filter((x) => x.restaurants?.is_active && posterLive(x, today)));
      setReels(((data as Reel[]) ?? []).filter((o) => o.restaurants?.is_active && offerLive(o, today)));
    })();
  }, []);
  if (!reels.length && !posters.length) return null;
  return (
    <View className="gap-3">
      <Text className={`text-xl font-black text-navy ${textStart}`}>🔥 {t('home.offerReels')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3">
        {posters.map((r) => <PosterCard key={`p${r.id}`} r={r} />)}
        {reels.map((r) => <ReelCard key={r.id} r={r} />)}
      </ScrollView>
    </View>
  );
}
