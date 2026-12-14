# Contributing to CryptoPay Button

Thank you for helping. The rules are short and plain.

## The three rules that never change

1. **Ethereum Mainnet only.** Nothing in this project may support another chain.
2. **No middleman.** The payment goes straight from the visitor to the seller.
3. **Keep it simple.** A non-technical person must understand it in one minute.

## How to help

- **Translate one language.** Copy the English strings in `cryptopay-button.js`
  (the `I18N.en` block), translate them into your language, and add your block
  next to the others. One language per change, please. See `i18n/TODO.md`.
- **Fix a bug.** Small, clear fixes are best. Say what was wrong and how you
  tested it.
- **Improve the demo or the docs.** Plain words, short sentences.

## What we do not accept

- Support for other blockchains or exchanges.
- Anything that asks for a private key, a seed phrase, or a password.
- Promises of profit, investment advice, or "guaranteed returns".
- Claims about certifications, audits, or studios we do not have.
- Code that phones home to a server or a tracker.

## Before you send your change

1. Open `demo.html` in a browser and check the button still works.
2. Try at least one language switch and one payment flow (scan → pay → paid).
3. Keep the code dependency-free: no new libraries.

Thank you — Cryptobanking.

## Tests

Run `node test/cryptopay-button.test.js` before sending a change. Add a test for bug fixes where practical. Do not claim users, downloads, stars, audits or outside adoption unless a public source proves it.
