import { expect, test } from '@playwright/test';
import { layoutLanes, monthGrid, weekStart } from '@/lib/calendar-layout';
import { addDays, addMonths, money, moneyShort, normalizePhone, roundMoney, whatsappLink } from '@/lib/format';

test.describe('calendar layout', () => {
  test('non-overlapping events each take the full width', () => {
    const out = layoutLanes([
      { id: 'a', startMin: 540, endMin: 600 },
      { id: 'b', startMin: 600, endMin: 660 },
    ]);
    expect(out.map((p) => [p.id, p.lane, p.lanes])).toEqual([
      ['a', 0, 1],
      ['b', 0, 1],
    ]);
  });

  test('overlapping events share lanes and agree on the lane count', () => {
    const out = layoutLanes([
      { id: 'a', startMin: 540, endMin: 720 },
      { id: 'b', startMin: 600, endMin: 660 },
      { id: 'c', startMin: 670, endMin: 700 },
      { id: 'd', startMin: 800, endMin: 860 },
    ]);
    const by = Object.fromEntries(out.map((p) => [p.id, p]));
    expect(by.a.lane).toBe(0);
    expect(by.b.lane).toBe(1);
    expect(by.c.lane).toBe(1); // b has ended, so c reuses its lane
    expect([by.a.lanes, by.b.lanes, by.c.lanes]).toEqual([2, 2, 2]);
    expect([by.d.lane, by.d.lanes]).toEqual([0, 1]);
  });

  test('month grid starts on Monday and covers the whole month', () => {
    const feb = monthGrid('2027-02-14'); // 1 Feb 2027 is a Monday
    expect(feb[0]).toBe('2027-02-01');
    expect(feb.length % 7).toBe(0);
    expect(feb).toContain('2027-02-28');
    const may = monthGrid('2027-05-01'); // Saturday the 1st needs six rows
    expect(may[0]).toBe('2027-04-26');
    expect(may.length).toBe(42);
    expect(may).toContain('2027-05-31');
  });

  test('week starts on Monday', () => {
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(weekStart('2026-12-14')).toBe('2026-12-14'); // Monday
  });
});

test.describe('dates and money', () => {
  test('date arithmetic never shifts by a day and clamps month ends', () => {
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-03-15', -3)).toBe('2026-12-15');
  });

  test('rupees use Indian grouping', () => {
    expect(money(180000)).toBe('₹1,80,000');
    expect(money(13500.5)).toBe('₹13,500.50');
    expect(moneyShort(150000)).toBe('₹1.5L');
    expect(moneyShort(45000)).toBe('₹45K');
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });

  test('phone numbers normalise to one form for duplicate detection', () => {
    expect(normalizePhone('98200 11122')).toBe('919820011122');
    expect(normalizePhone('+91-98200-11122')).toBe('919820011122');
    expect(normalizePhone('098200 11122')).toBe('919820011122');
    expect(normalizePhone('12')).toBeNull();
    expect(whatsappLink('+91 98200 11122', 'Hi')).toBe('https://wa.me/919820011122?text=Hi');
  });
});
