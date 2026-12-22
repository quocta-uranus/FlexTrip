import { decideHandoverMode } from '../handover-mode.util';

describe('decideHandoverMode', () => {
  it('khách đến nhận tại chỗ: hai bên tự bàn giao, không Staff', () => {
    expect(decideHandoverMode({ deliveryMethod: 'PICKUP', adminOverride: false }).mode).toBe('SELF');
  });
  it('giao tận nơi: có Staff giao nhận', () => {
    const r = decideHandoverMode({ deliveryMethod: 'DELIVERY', adminOverride: false });
    expect(r.mode).toBe('STAFF');
    expect(r.reason).toContain('Giao tận nơi');
  });
  it('Admin ép kiểm định: có Staff, kể cả nhận tại chỗ', () => {
    const r = decideHandoverMode({ deliveryMethod: 'PICKUP', adminOverride: true });
    expect(r.mode).toBe('STAFF');
    expect(r.reason).toContain('Admin');
  });
});
