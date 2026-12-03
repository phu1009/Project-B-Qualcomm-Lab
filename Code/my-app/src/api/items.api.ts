import { ApiError, client } from './client';

export interface CatalogItem {
  id: number;
  name: string;
  kit_type_id: number | null;
  total_units: number;
  available_units: number;
  watching: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export async function getCatalogApi(): Promise<CatalogItem[]> {
  const response = await client.get('/api/items/catalog');
  if (!isRecord(response) || !Array.isArray(response.data)) {
    throw new ApiError('The API returned an invalid catalog.');
  }
  return response.data as CatalogItem[];
}

export const watchItemApi = async (itemId: number) => {
  await client.post(`/api/items/${itemId}/watch`, {});
};

export const unwatchItemApi = async (itemId: number) => {
  await client.delete(`/api/items/${itemId}/watch`);
};
