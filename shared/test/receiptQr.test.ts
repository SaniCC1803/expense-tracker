import { describe, expect, it } from 'vitest';
import { parseReceiptQr } from '../src/receiptQr.ts';

// These payloads are made up to cover the shapes the parser supports.
// When real Macedonian receipts have been scanned, add their exact payloads here.
describe('parseReceiptQr', () => {
  it('reads a URL with query parameters', () => {
    const r = parseReceiptQr('https://e-receipt.example.mk/verify?tin=4030990123456&dt=20240305143300&total=1234.50&sig=abc');
    expect(r).toMatchObject({ tin: '4030990123456', date: '2024-03-05', amountCents: 123450 });
    expect(r.url).toContain('example.mk');
  });

  it('reads key=value pairs', () => {
    const r = parseReceiptQr('EDB=4030990123456;DATUM=05.03.2024 14:33;IZNOS=350,00;BR=1234');
    expect(r).toMatchObject({ tin: '4030990123456', date: '2024-03-05', amountCents: 35000 });
  });

  it('reads delimiter-separated values and takes the largest money amount', () => {
    const r = parseReceiptQr('4030990123456|0012345|05.03.2024|18,00|350,00|123');
    expect(r).toMatchObject({ tin: '4030990123456', date: '2024-03-05', amountCents: 35000 });
  });

  it('reads a compact date/time token', () => {
    const r = parseReceiptQr('4030990123456;20240305143300;1.234,50');
    expect(r).toMatchObject({ date: '2024-03-05', amountCents: 123450 });
  });

  it('keeps the raw text and leaves unknown fields empty', () => {
    const r = parseReceiptQr('hello world');
    expect(r).toEqual({ raw: 'hello world', tin: null, date: null, amountCents: null, url: null });
  });

  it('does not take ids or counters as the amount', () => {
    const r = parseReceiptQr('4030990123456;1234;05.03.2024');
    expect(r.amountCents).toBeNull();
  });
});
