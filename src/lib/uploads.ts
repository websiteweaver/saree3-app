import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';

export type PickedMedia = { uri: string; mimeType: string; ext: string };

function toPicked(asset: ImagePicker.ImagePickerAsset): PickedMedia {
  const isVideo = asset.type === 'video';
  const mimeType = asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg');
  const ext = mimeType.split('/')[1]?.replace('quicktime', 'mov') ?? (isVideo ? 'mp4' : 'jpg');
  return { uri: asset.uri, mimeType, ext };
}

/** Payment receipt: pick a screenshot from the gallery. */
export async function pickReceipt(): Promise<PickedMedia | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
  return res.canceled ? null : toPicked(res.assets[0]);
}

/** Driver document: photo from the gallery. */
export async function pickDocument(): Promise<PickedMedia | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
  return res.canceled ? null : toPicked(res.assets[0]);
}

/** Proof of delivery: camera photo or a short (≤15 s) video. */
export async function captureProof(kind: 'photo' | 'video'): Promise<PickedMedia | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({
    mediaTypes: kind === 'photo' ? ['images'] : ['videos'],
    quality: 0.5,
    videoMaxDuration: 15,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
  });
  return res.canceled ? null : toPicked(res.assets[0]);
}

/** Uploads to a private bucket and returns the storage path. */
export async function uploadMedia(bucket: 'receipts' | 'proofs' | 'driver-docs', folder: string, name: string, media: PickedMedia) {
  const body = await (await fetch(media.uri)).arrayBuffer();
  const path = `${folder}/${name}-${Date.now()}.${media.ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: media.mimeType, upsert: false });
  if (error) throw error;
  return path;
}

export async function signedUrl(bucket: 'receipts' | 'proofs' | 'driver-docs', path: string) {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 30);
  return data?.signedUrl ?? null;
}
