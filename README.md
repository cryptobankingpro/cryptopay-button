# CryptoPay Button 💰

An open-source, **Ethereum-only** payment button any website can add.

A visitor scans or clicks → pays ETH → receives the token directly.
**No middleman. No exchange. No account. No server.**

In 200 languages planned, like [cryptobanking.pro](https://cryptobanking.pro):
10 fully translated today, the other 190 fall back to English until translated.

## The rules

1. **Ethereum Mainnet only** (chainId 1). The button refuses every other chain, in code.
2. **No intermediary.** The payment goes straight to the seller's address. The seller sends the tokens.
3. **Simple enough for non-technical people.** Scan → pay ETH → receive the token.
4. **No private keys, no seed phrases, no server.** Everything runs in the visitor's browser.

## Use it in 3 steps

**1.** Copy `cryptopay-button.js` and `cryptopay-button.css` into your site.

**2.** Add a place for the button:

```html
<link rel="stylesheet" href="cryptopay-button.css">
<div id="pay"></div>
<script src="cryptopay-button.js"></script>
```

**3.** Mount it with your token and your price:

```html
<script>
  CryptoPayButton.mount('#pay', {
    tokenAddress: '0x579fa40bef2afb93115f12c1deb5baf88cfddde0', // your token
    tokenSymbol: 'CANADA',
    tokenName: 'CANADA',
    recipientAddress: '0x264FA871D82443E92f7cc99E1759395441Be6E20', // where the ETH goes
    ethPerToken: '0.001',   // your price: ETH for 1 token
    defaultAmount: '10',
    language: 'en'
  });
</script>
```

That is all. No build step, no dependencies, no account.

## How payment works

The button builds an [EIP-681](https://eips.ethereum.org/EIPS/eip-681) payment link:

```
ethereum:<seller-address>?value=<amount-in-wei>
```

It shows this link as a QR code (generated in the browser, no external service)
and as an "Open in wallet" link. The visitor pays ETH directly to the seller.
The seller then sends the tokens to the visitor's wallet.

The button does **not** watch the blockchain and does **not** move tokens by
itself. If you need automatic on-chain confirmation, add it on your own server
— the button stays simple on purpose.

## Configuration

| Option | Required | What it is |
|---|---|---|
| `tokenAddress` | yes | The ERC-20 token contract address (0x + 40 hex characters). |
| `recipientAddress` | yes | The address that receives the ETH. Usually the seller. |
| `ethPerToken` | yes | Your price, in ETH for 1 token, as a string, e.g. `"0.001"`. |
| `tokenSymbol` | no | Short name, e.g. `"CANADA"`. Default: `"TOKEN"`. |
| `tokenName` | no | Full name shown on the button. Default: the symbol. |
| `tokenDecimals` | no | Token decimals. Default: `18`. |
| `defaultAmount` | no | Starting amount in the box. Default: `"10"`. |
| `language` | no | Language code, e.g. `"fr"`. Default: `"en"`. |
| `onPaid` | no | A function called when the visitor clicks "I have paid". |

If `chainId` is given and it is not `1`, the button refuses to start and
throws an error. Ethereum Mainnet only.

## Languages — 200 planned, 10 done

Fully translated: English, French, Spanish, German, Portuguese, Italian,
Dutch, Arabic, Chinese, Hindi.

The other 190 languages from cryptobanking.pro fall back to English until
translated. See [`i18n/TODO.md`](i18n/TODO.md) for the list and how to add
one. Every new translation is welcome — one language, one small pull request.

## Why not just an EIP-681 link or QR code?

EIP-681 is the payment-request format. CryptoPay Button is the small,
ready-to-embed experience around it for a non-technical visitor:

| Plain EIP-681 link / QR | CryptoPay Button |
|---|---|
| Developer builds the amount form, price math, QR, copy/open-wallet actions and wording | One `mount()` call provides amount form, exact BigInt price math, in-browser QR, copy link and open-in-wallet |
| Easy to accidentally encode another chain or a rounded floating-point amount | Ethereum Mainnet only in code; other `chainId` values are refused; money math uses BigInt wei |
| Usually one language and developer wording | Plain words, 10 fully translated languages today, 200 planned with honest English fallback, RTL support |
| May depend on a wallet library, hosted checkout, account or external QR service | Zero dependencies, no account, no server, no tracker, QR generated locally in the browser |
| Visitor may not know what happens next | Scan → pay ETH directly to seller → seller sends tokens, with no-custody and not-financial-advice wording |

It does not replace a wallet, watch the blockchain, custody funds, exchange
assets, or deliver tokens automatically. That narrow scope is intentional:
a free public-good embed for direct Ethereum payment requests.

## Quality and tests

Run the dependency-free Node test suite:

```sh
node test/cryptopay-button.test.js
```

Tests cover mainnet-only refusal in source, address validation, exact
EIP-681 link and BigInt wei math, QR matrix generation and limits, honest
language counts, no network calls in the library source, and no invented
usage claims in this README.

## Usage invitation — honest status

No outside website or project is known to be using CryptoPay Button yet.
That is stated plainly; no users, stars, downloads or adoption are claimed.

If you add it to a real website or project, please open an issue or pull
request with the public URL so usage can be listed truthfully. Translation,
accessibility, documentation and bug-fix contributions are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md).

Suggested ethereum.org fit: a developer-tools/payment-tools listing, or a
new payment-tools section if maintainers prefer, because no current
developer page lists payment tools.

## Demo

Open `demo.html` in a browser. It shows the button for two example tokens:

- **CANADA** — `0x579fa40bef2afb93115f12c1deb5baf88cfddde0`
- **Stable money (SM)** — `0x92d2cd89f35031d543fe4da931add4e9cb5309ef`

The demo prices are **examples only**. Set your own price with `ethPerToken`.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md). Short version: keep it simple, keep it
Ethereum-only, keep it in plain words, and never promise profit.

## License

MIT License — Copyright (c) 2026 Hans Mondé — Cryptobanking. See [LICENSE](LICENSE).

## Not financial advice

This project is not financial advice. It never promises profit or investment
returns. Prices go up and down. Never pay money you cannot afford to lose.
