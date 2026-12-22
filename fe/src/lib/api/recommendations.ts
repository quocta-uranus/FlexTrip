import { api } from './client';
import type { Listing } from '@/types/listing';

export type RecommendedListing = Listing & { aiReason: string };

export interface PersonalizationSummary {
  interests: Array<{ activity: string; label: string; source: 'declared' | 'trip' | 'bio' | 'behavior' }>;
  ageBand: string | null;
  gender: string | null;
  budget: { min: number | null; max: number | null } | null;
  missing: string[];
}

export interface RecommendationResult {
  source: 'personalized' | 'popular' | 'similar';
  items: RecommendedListing[];
  profile?: PersonalizationSummary;
}

export const recommendationsApi = {
  similar: (listingId: string, limit = 4): Promise<RecommendationResult> =>
    api.get(`/recommendations/similar/${listingId}?limit=${limit}`),
  forYou: (limit = 4): Promise<RecommendationResult> => api.get(`/recommendations/for-you?limit=${limit}`),
  recordSearch: (term: { keyword?: string; category?: string; location?: string }): Promise<void> =>
    api.post('/recommendations/searches', term),
};
