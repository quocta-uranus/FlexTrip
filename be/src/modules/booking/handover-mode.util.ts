import { DeliveryMethod, HandoverMode } from '@prisma/client';

export interface HandoverFacts {
  deliveryMethod: DeliveryMethod;
  adminOverride: boolean;
}

// Nhận tại chỗ thì khách tự kiểm tra máy trước mặt Provider nên hai bên tự chịu trách nhiệm; chỉ giao tận nơi mới cần Staff.
export function decideHandoverMode(f: HandoverFacts): { mode: HandoverMode; reason: string } {
  if (f.adminOverride) return { mode: HandoverMode.STAFF, reason: 'Admin yêu cầu nhân viên kiểm định đơn này' };
  if (f.deliveryMethod === DeliveryMethod.DELIVERY)
    return { mode: HandoverMode.STAFF, reason: 'Giao tận nơi: nhân viên FlexTrip giao, kiểm tra và nhận lại thiết bị' };
  return { mode: HandoverMode.SELF, reason: 'Khách đến nhận trực tiếp, hai bên tự bàn giao có ảnh và biên bản' };
}
