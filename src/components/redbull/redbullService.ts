import { supabase } from '../../lib/supabase';
import { IMAGE_TYPES, REDBULL_IMAGE_BUCKET, readDrink, redbullLimitError, validateImage, validateNewDrink, uniqueBrands } from './redbullData';
import type { CreatedDrink, NewDrink } from './redbullData';

export async function createRedbullEntry(id: string, userId: string, draft: NewDrink, file: File | null,
  onStatus: (message: string) => void): Promise<CreatedDrink> {
  if (!supabase) throw { code: 'PGRST202' };
  const value = validateNewDrink(draft);
  let imagePath: string | null = null;
  if (file) {
    validateImage(file);
    onStatus('Uploading image…');
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    imagePath = `${userId}/${id}/${hash}.${IMAGE_TYPES[file.type]}`;
    const reservation = await supabase.rpc('reserve_energy_drink_upload', { p_path: imagePath });
    if (reservation.error) throw reservation.error;
    // False means this exact content-addressed file is already stored.
    if (reservation.data !== false) {
      const { error } = await supabase.storage.from(REDBULL_IMAGE_BUCKET).upload(imagePath, file, { contentType: file.type, upsert: false });
      if (error && String((error as { statusCode?: string }).statusCode) !== '409') {
        if (redbullLimitError(error)) throw error;
        throw { message: 'redbull_image_upload_failed' };
      }
    }
  }
  onStatus('Saving drink and rating…');
  const { data, error } = await supabase.rpc('create_redbull_entry', {
    p_id: id, p_name: value.name, p_flavour: value.flavour, p_brand: value.brand,
    p_source_url: value.sourceUrl, p_image_url: file ? null : value.imageUrl,
    p_image_path: imagePath, p_rating: value.rating, p_opinion: value.opinion,
  });
  if (error) {
    // Storage RLS prevents deleting an image referenced by a committed drink,
    // including when the RPC committed but the response was interrupted.
    if (imagePath) {
      await supabase.rpc('release_energy_drink_upload', { p_path: imagePath }).then(() => {}, () => {});
      await supabase.storage.from(REDBULL_IMAGE_BUCKET).remove([imagePath]).catch(() => {});
    }
    throw error;
  }
  return { drink: readDrink(data.drink), rating: data.rating };
}

// Catalog brands are public; reading them never requires a signed-in session.
export async function listDrinkBrands(signal: AbortSignal): Promise<string[]> {
  if (!supabase) return [];
  const brands: unknown[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase.from('redbull').select('brand').order('id').range(start, start + 499).abortSignal(signal);
    if (error) throw error;
    brands.push(...data.map(row => row.brand));
    if (data.length < 500) break;
  }
  return uniqueBrands(brands);
}
