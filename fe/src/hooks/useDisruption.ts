import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { disruptionApi, type DisruptionChoice } from '@/lib/api/client';

export function useDisruption(bookingId: string, enabled: boolean) {
  return useQuery({ queryKey: ['disruption', bookingId], queryFn: () => disruptionApi.get(bookingId), enabled });
}

export function useChooseDisruption(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (choice: DisruptionChoice) => disruptionApi.choose(bookingId, choice),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['disruption', bookingId] });
      qc.invalidateQueries({ queryKey: ['booking', bookingId] });
    },
  });
}
