import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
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
export type ProofResult = { media: PickedMedia } | { error: 'DENIED' | 'FAILED' } | null;

export async function captureProof(kind: 'photo' | 'video'): Promise<ProofResult> {
  try {
    let perm = await ImagePicker.getCameraPermissionsAsync();
    if (!perm.granted) perm = await ImagePicker.requestCameraPermissionsAsync();
    // Said no (or "don't ask again"): the camera can't open until it's allowed in Settings.
    if (!perm.granted) return { error: 'DENIED' };
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: kind === 'photo' ? ['images'] : ['videos'],
      quality: 0.5,
      exif: false,
      allowsEditing: false,
      videoMaxDuration: 15,
      videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    if (res.canceled) return null;
    const asset = res.assets?.[0];
    return asset ? { media: toPicked(asset) } : { error: 'FAILED' };
  } catch {
    return { error: 'FAILED' };
  }
}

/** Fallback when the camera won't open: a photo already on the phone (Android's photo picker, no permission needed). */
export async function pickProofFromGallery(): Promise<PickedMedia | null> {
  try {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.5, videoMaxDuration: 15 });
    return res.canceled || !res.assets?.[0] ? null : toPicked(res.assets[0]);
  } catch {
    return null;
  }
}

/**
 * Android can close the app while the camera is open (phones short on memory).
 * The photo isn't lost: it's waiting here when the captain comes back to the job.
 */
export async function recoverPendingProof(): Promise<PickedMedia | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const pending = await ImagePicker.getPendingResultAsync();
    const res = pending && 'assets' in pending ? pending : null;
    return res && !res.canceled && res.assets?.[0] ? toPicked(res.assets[0]) : null;
  } catch {
    return null;
  }
}

/** Uploads to a private bucket and returns the storage path. */
export async function uploadMedia(bucket: 'receipts' | 'proofs' | 'driver-docs' | 'address-hints', folder: string, name: string, media: PickedMedia) {
  const body = await (await fetch(media.uri)).arrayBuffer();
  if (!body.byteLength) throw new Error('EMPTY_FILE');
  const path = `${folder}/${name}-${Date.now()}.${media.ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: media.mimeType, upsert: false });
  if (error) throw error;
  return path;
}

export async function signedUrl(bucket: 'receipts' | 'proofs' | 'driver-docs' | 'address-hints', path: string) {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 30);
  return data?.signedUrl ?? null;
}
