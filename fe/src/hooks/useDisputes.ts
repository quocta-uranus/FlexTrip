import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { disputeApi, type DisputeScenarioKey } from '@/lib/api/client';

export function useBookingDisputes(bookingId: string) {
  return useQuery({ queryKey: ['disputes', bookingId], queryFn: () => disputeApi.forBooking(bookingId) });
}

export function useOpenDispute(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { scenario: DisputeScenarioKey; statement: string; photoUrls: string[]; requestedAmount?: number }) =>
      disputeApi.open(bookingId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['disputes', bookingId] });
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
    },
  });
}

export function usePayExcess(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => disputeApi.payExcess(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['disputes', bookingId] });
      qc.invalidateQueries({ queryKey: ['wallet'] });
      qc.invalidateQueries({ queryKey: ['wallet-transactions'] });
    },
  });
}

export function useSubmitDispute(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; statement: string; photoUrls?: string[]; agrees?: boolean; amount?: number }) =>
      disputeApi.submit(id, body),
    // Bên kia đồng ý thì tranh chấp được xử lý ngay nên đơn, cọc và ví đều có thể đã đổi
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['disputes', bookingId] });
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
      qc.invalidateQueries({ queryKey: ['wallet'] });
    },
  });
}
