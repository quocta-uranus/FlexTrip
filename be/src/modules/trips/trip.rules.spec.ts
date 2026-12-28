import { Actor, allowed, invalid } from './trip.rules';

const members = new Set(['a', 'b']);
const expense = { amount: 100, payerId: 'a', shares: { a: 50, b: 50 } };
const leader: Actor = { userId: 'u1', memberId: 'a', isLeader: true };
const member: Actor = { userId: 'u2', memberId: 'b', isLeader: false };

describe('trip rules', () => {
  it('accepts an expense whose shares add up to the amount', () => {
    expect(invalid('EXPENSE', expense, members)).toBeNull();
  });

  it('rejects shares that do not add up, strangers and fractions', () => {
    expect(invalid('EXPENSE', { ...expense, shares: { a: 50, b: 49 } }, members)).toBe('SHARES_SUM');
    expect(invalid('EXPENSE', { ...expense, shares: { a: 50, z: 50 } }, members)).toBe('SHARES');
    expect(invalid('EXPENSE', { ...expense, payerId: 'z' }, members)).toBe('PAYER');
    expect(invalid('EXPENSE', { ...expense, amount: 100.5 }, members)).toBe('AMOUNT');
  });

  it('rejects a trip that ends before it starts', () => {
    const trip = { name: 'Da Lat', startDate: '2026-12-30', endDate: '2026-12-29', currency: 'VND' };
    expect(invalid('TRIP', trip, members)).toBe('DATE');
  });

  it('keeps the plan, budget and members for the leader', () => {
    for (const kind of ['TRIP', 'MEMBER', 'ITEM', 'BUDGET'] as const) {
      expect(allowed(leader, kind, {}, null, false)).toBe(true);
      expect(allowed(member, kind, {}, null, false)).toBe(false);
    }
  });

  it('lets a member change expenses but delete only their own', () => {
    expect(allowed(member, 'EXPENSE', {}, { createdBy: 'u1' }, false)).toBe(true);
    expect(allowed(member, 'EXPENSE', {}, { createdBy: 'u1' }, true)).toBe(false);
    expect(allowed(member, 'EXPENSE', {}, { createdBy: 'u2' }, true)).toBe(true);
  });

  it('lets only the leader or the person paid mark a payment', () => {
    expect(allowed(member, 'PAYMENT', { toId: 'b' }, null, false)).toBe(true);
    expect(allowed(member, 'PAYMENT', { toId: 'a' }, null, false)).toBe(false);
  });
});
