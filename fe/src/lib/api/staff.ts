import { api, toQuery } from '@/lib/api/client';
import type { StaffBookingPage, StaffMediation, StaffMediationStatus, StaffTaskSchedule } from '@/types/staff';

export interface InspectionItem {
  label: string;
  ok: boolean;
}

export interface StaffOwnProfile {
  employeeCode: string;
  regions: string[];
  specialties: string[];
}

export const staffApi = {
  profile: () => api.get('/staff/profile') as Promise<StaffOwnProfile>,
  updateSpecialties: (specialties: string[]) =>
    api.patch('/staff/profile/specialties', { specialties }) as Promise<StaffOwnProfile>,
  tasks: (date: string) => api.get(`/staff/tasks${toQuery({ date })}`) as Promise<StaffTaskSchedule>,
  myBookings: (params: { status?: string; overdue?: 'true'; sort?: 'newest'; page?: number; limit?: number }) =>
    api.get(`/staff/bookings${toQuery(params)}`) as Promise<StaffBookingPage>,
  booking: (id: string) => api.get(`/staff/bookings/${id}`),
  confirmHandover: (id: string, body: { photoUrl: string; conditionNote?: string; checklist?: InspectionItem[] }) =>
    api.post(`/staff/bookings/${id}/handover`, body),
  confirmReturn: (id: string, body: { photoUrl: string; conditionNote?: string; checklist?: InspectionItem[] }) =>
    api.post(`/staff/bookings/${id}/return`, body),
  mediations: (status?: StaffMediationStatus) =>
    api.get(`/staff/mediations${toQuery({ status })}`) as Promise<StaffMediation[]>,
  createMediation: (bookingId: string, body: {
    issue: string;
    travelerStatement?: string;
    providerStatement?: string;
    evidenceUrls?: string[];
  }) => api.post(`/staff/bookings/${bookingId}/mediations`, body) as Promise<StaffMediation>,
  resolveMediation: (id: string, resolution: string) =>
    api.patch(`/staff/mediations/${id}/resolve`, { resolution }) as Promise<StaffMediation>,
  escalateMediation: (id: string, body: {
    type?: string;
    priority?: string;
    requestedAmount?: number;
    additionalNotes?: string;
  }) => api.post(`/staff/mediations/${id}/escalate`, body),
  uploadEvidence: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.upload<{ url: string }>('/staff/upload-evidence', form);
  },
};
