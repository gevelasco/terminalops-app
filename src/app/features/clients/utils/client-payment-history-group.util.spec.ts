import { groupClientPaymentHistoryByTrip } from './client-payment-history-group.util';

describe('groupClientPaymentHistoryByTrip', () => {
  it('groups multiple cobros under one trip', () => {
    const groups = groupClientPaymentHistoryByTrip([
      {
        paymentId: 'b',
        tripId: 't1',
        maneuverCode: 'CG-0005',
        dueYmd: '2026-11-22',
        dueLabel: '22 nov 2026',
        collectedYmd: '2026-12-20',
        collectedLabel: '20 dic 2026',
        amount: 23_000,
        delayDays: 28,
        paymentKind: 'settlement',
      },
      {
        paymentId: 'a',
        tripId: 't1',
        maneuverCode: 'CG-0005',
        dueYmd: '2026-11-22',
        dueLabel: '22 nov 2026',
        collectedYmd: '2026-12-07',
        collectedLabel: '7 dic 2026',
        amount: 23_000,
        delayDays: 15,
        paymentKind: 'installment',
      },
      {
        tripId: 't2',
        maneuverCode: 'CG-0004',
        dueYmd: '2026-10-23',
        dueLabel: '23 oct 2026',
        collectedYmd: '2026-10-25',
        collectedLabel: '25 oct 2026',
        amount: 51_000,
        delayDays: 2,
        paymentKind: 'settlement',
      },
    ]);
    expect(groups.length).toBe(2);
    expect(groups[0]?.maneuverCode).toBe('CG-0005');
    expect(groups[0]?.entries.length).toBe(2);
    expect(groups[1]?.entries.length).toBe(1);
  });

});