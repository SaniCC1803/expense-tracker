# Трошоци · Expenses

A phone-first household expense tracker in Macedonian and English.

- Add expenses by hand, or by scanning the QR code on a fiscal receipt (camera or photo)
- Import old Excel sheets: one expense per row, *or* one column per category; many sheets at once; duplicates are detected; every import can be undone
- Filter by period, category, text and amount; totals per category and per month; export to Excel
- Accounts with email + password; each person only sees their own data
- Installable on the home screen (PWA)

## Stack

- `server/`: Fastify on Node 26, run directly from TypeScript (Node strips the types). SQLite through Node's built-in `node:sqlite`; passwords hashed with Node's built-in argon2id. No native modules.
- `client/`: React 19 + Vite + Tailwind, react-i18next, SheetJS, qr-scanner.
- `shared/`: code used by both, including the parsers for dates and amounts, the Excel importer, the receipt QR parser and the API schemas.

## Develop

Requires Node 26.

```bash
npm install
npm run dev        # API on :3000, client on http://localhost:5173 (proxies /api)
npm test           # parser + API tests
```

Or run it the way production does, on one port:

```bash
npm run build
npm start          # http://localhost:3000
```

The database is `data/app.db` (set `DATABASE_FILE` to change it).

To try the camera on a phone during development you need HTTPS. The easiest way is to deploy (see [DEPLOY.md](DEPLOY.md)) and test there.

## Receipt QR codes

We couldn't find a published spec for the QR payload on Macedonian fiscal receipts, so `shared/src/receiptQr.ts` is deliberately forgiving. It understands URLs with query parameters, `key=value` pairs and delimiter-separated lists, and picks out the tax number (ЕДБ), date and total. Every scanned expense stores the raw QR text (visible under *Receipt QR text* when editing it).

**To make scanning exact:** scan a few real receipts, open each saved expense, copy the *Receipt QR text*, and add it as a case in `shared/test/receiptQr.test.ts` with the amount and date printed on the receipt. Then adjust the parser until the tests pass.

## Deploy

See [DEPLOY.md](DEPLOY.md) (Docker Compose behind the server's shared nginx proxy, same as the wedding site).
