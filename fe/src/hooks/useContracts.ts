import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contractsApi, type CheckinPayload, type CheckoutPayload } from '@/lib/api/contracts';

export function useContractPreview(bookingId: string, enabled = true) {
  return useQuery({
    queryKey: ['contract-preview', bookingId],
    queryFn: () => contractsApi.preview(bookingId),
    enabled: !!bookingId && enabled,
  });
}

export function useContract(bookingId: string, enabled = true) {
  return useQuery({
    queryKey: ['contract', bookingId],
    queryFn: () => contractsApi.getByBooking(bookingId),
    enabled: !!bookingId && enabled,
    staleTime: 0,
  });
}

export function useTravelerSignContract() {
  return useMutation({
    mutationFn: ({ bookingId, signatureImage }: { bookingId: string; signatureImage?: string }) =>
      contractsApi.travelerSign(bookingId, signatureImage),
    throwOnError: false,
  });
}

export function useProviderSignContract() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, signatureImage }: { bookingId: string; signatureImage?: string }) =>
      contractsApi.providerSign(bookingId, signatureImage),
    onSuccess: (_data, { bookingId }) => {
      qc.invalidateQueries({ queryKey: ['contract', bookingId] });
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
      qc.invalidateQueries({ queryKey: ['bookings'] });
    },
  });
}

export function useCheckin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, payload }: { bookingId: string; payload: CheckinPayload }) =>
      contractsApi.checkin(bookingId, payload),
    onSuccess: (_data, { bookingId }) => {
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
      qc.invalidateQueries({ queryKey: ['bookings'] });
      qc.invalidateQueries({ queryKey: ['contract', bookingId] });
    },
  });
}

export function useCheckout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, payload }: { bookingId: string; payload: CheckoutPayload }) =>
      contractsApi.checkout(bookingId, payload),
    onSuccess: (_data, { bookingId }) => {
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
      qc.invalidateQueries({ queryKey: ['bookings'] });
      qc.invalidateQueries({ queryKey: ['contract', bookingId] });
    },
  });
}

export function useAcknowledgeHandover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, ...payload }: { bookingId: string; matches: boolean; note?: string; photos?: string[] }) =>
      contractsApi.acknowledgeHandover(bookingId, payload),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['booking', v.bookingId] });
      qc.invalidateQueries({ queryKey: ['disputes', v.bookingId] });
    },
  });
}
