import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { listingApi } from '@/lib/api/client';
import type { ListingFormPayload } from '@/components/listing/listing-form';

export function useListings(params?: { status?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['listings', params],
    queryFn: () => listingApi.list(params),
  });
}

export function useValueTiers() {
  return useQuery({
    queryKey: ['listing-value-tiers'],
    queryFn: () => listingApi.valueTiers(),
    staleTime: 5 * 60_000,
  });
}

export function useDepositEstimate(listingId: string, quantity: number) {
  return useQuery({
    queryKey: ['listing-deposit-estimate', listingId, quantity],
    queryFn: () => listingApi.depositEstimate(listingId, quantity),
    enabled: !!listingId,
  });
}

export function useDeliveryFeeEstimate(listingId: string, rental: number, enabled: boolean) {
  return useQuery({
    queryKey: ['listing-delivery-fee-estimate', listingId, Math.round(rental)],
    queryFn: () => listingApi.deliveryFeeEstimate(listingId, rental),
    enabled: enabled && !!listingId,
    staleTime: 60_000,
  });
}

export function useMyListings(params?: { page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['my-listings', params],
    queryFn: () => listingApi.myListings(params),
  });
}

export function useListing(id: string) {
  return useQuery({
    queryKey: ['listing', id],
    queryFn: () => listingApi.get(id),
    enabled: !!id,
  });
}

export function useCreateListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ListingFormPayload) =>
      listingApi.create({
        ...data,
        price: Number(data.price),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });
}

export function useUpdateListing(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ListingFormPayload) =>
      listingApi.update(id, { ...data, price: Number(data.price) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['listing', id] });
      qc.invalidateQueries({ queryKey: ['my-listings'] });
    },
  });
}

export function useDeleteListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => listingApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-listings'] });
      qc.invalidateQueries({ queryKey: ['listings'] });
    },
  });
}

export function usePublishListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => listingApi.publish(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-listings'] }); },
  });
}

export function usePauseListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => listingApi.pause(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-listings'] }); },
  });
}

export function useResumeListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => listingApi.resume(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-listings'] }); },
  });
}

export function useBulkUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => listingApi.bulkUpload(file),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['my-listings'] }); },
  });
}
