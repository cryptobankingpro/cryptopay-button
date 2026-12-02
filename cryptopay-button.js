/**
 * CryptoPay Button — an open-source, Ethereum-only payment button.
 * A visitor scans or clicks, pays ETH, and receives the token directly.
 * No middleman, no exchange, no account, no server.
 *
 * MIT License — Copyright (c) 2026 Hans Mondé — Cryptobanking.
 * See LICENSE.
 *
 * Zero dependencies. Works in any modern browser.
 * Ethereum Mainnet (chainId 1) ONLY. Any other chain is refused.
 */

(function (global) {
  'use strict';

  /* ============================================================
   * Tiny QR Code encoder (byte mode, error correction level M,
   * versions 1-10, automatic version + best mask).
   * Written for this project from the public QR Code
   * specification (ISO/IEC 18004). No external code.
   * ============================================================ */

  var TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
  var ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // level M
  var NUM_BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5]; // level M
  var ALIGNMENT_POS = [
    [],
    [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]
  ];
  // Precomputed 15-bit format strings for ECC level M, masks 0-7.
  var FORMAT_BITS_M = [0x5412, 0x5125, 0x5E7C, 0x5B4B, 0x45F9, 0x40CE, 0x4F97, 0x4AA0];
  var VERSION_BITS = { 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3 };

  function getBit(x, i) { return ((x >>> i) & 1) !== 0; }

  function reedSolomonMultiply(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function reedSolomonComputeDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var j = 0; j < degree; j++) {
      for (var k = 0; k < result.length; k++) {
        result[k] = reedSolomonMultiply(result[k], root);
        if (k + 1 < result.length) result[k] ^= result[k + 1];
      }
      root = reedSolomonMultiply(root, 0x02);
    }
    return result;
  }

  function reedSolomonComputeRemainder(data, divisor) {
    var result = [];
    for (var i = 0; i < divisor.length; i++) result.push(0);
    for (var d = 0; d < data.length; d++) {
      var factor = data[d] ^ result.shift();
      result.push(0);
      for (var j = 0; j < divisor.length; j++)
        result[j] ^= reedSolomonMultiply(divisor[j], factor);
    }
    return result;
  }

  function utf8Bytes(text) {
    var bytes = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) { bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F)); }
      else if (c >= 0xD800 && c < 0xDC00 && i + 1 < text.length) {
        var c2 = text.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return bytes;
  }

  function encodeDataCodewords(text, version) {
    var data = utf8Bytes(text);
    var charCountBits = version <= 9 ? 8 : 16;
    var capacityBits = (TOTAL_CODEWORDS[version - 1] -
      ECC_PER_BLOCK[version - 1] * NUM_BLOCKS[version - 1]) * 8;
    var bits = [];
    function appendBits(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    appendBits(4, 4); // byte mode
    appendBits(data.length, charCountBits);
    for (var i = 0; i < data.length; i++) appendBits(data[i], 8);
    if (bits.length > capacityBits)
      throw new Error('CryptoPay QR: text too long for version ' + version);
    var terminator = Math.min(4, capacityBits - bits.length);
    for (var t = 0; t < terminator; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var out = [];
    for (var b = 0; b < bits.length; b += 8) {
      var byte = 0;
      for (var k = 0; k < 8; k++) byte = (byte << 1) | bits[b + k];
      out.push(byte);
    }
    var pad = [0xEC, 0x11];
    var p = 0;
    while (out.length < capacityBits / 8) out.push(pad[p++ % 2]);
    return out;
  }

  function buildMatrix(version, dataBits, mask) {
    var size = version * 4 + 17;
    var modules = [], isFunction = [];
    for (var y = 0; y < size; y++) {
      modules.push(new Array(size).fill(false));
      isFunction.push(new Array(size).fill(false));
    }
    function setFn(x, y, val) {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      modules[y][x] = val; isFunction[y][x] = true;
    }
    // Timing patterns FIRST — the finder and alignment patterns
    // drawn after this overwrite the timing where they overlap.
    for (var i = 0; i < size; i++) {
      setFn(6, i, i % 2 === 0);
      setFn(i, 6, i % 2 === 0);
    }
    // Finder patterns + separators (centres: 3,3 / size-4,3 / 3,size-4).
    var centres = [[3, 3], [size - 4, 3], [3, size - 4]];
    for (var c = 0; c < centres.length; c++) {
      var cx = centres[c][0], cy = centres[c][1];
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
    // Alignment patterns.
    var pos = ALIGNMENT_POS[version - 1];
    for (var a = 0; a < pos.length; a++) for (var b = 0; b < pos.length; b++) {
      var ax = pos[a], ay = pos[b];
      if (isFunction[ay][ax]) continue; // overlaps a finder
      for (var dy2 = -2; dy2 <= 2; dy2++) for (var dx2 = -2; dx2 <= 2; dx2++)
        setFn(ax + dx2, ay + dy2, Math.max(Math.abs(dx2), Math.abs(dy2)) !== 1);
    }
    // Dark module — set AFTER reserving the format areas (the
    // reservation below covers this position too).
    // Reserve format info areas.
    for (var f = 0; f < 9; f++) { setFn(8, f, false); setFn(f, 8, false); }
    for (var g = 0; g < 8; g++) { setFn(8, size - 1 - g, false); setFn(size - 1 - g, 8, false); }
    setFn(8, size - 8, true); // dark module: column 8, row size-8
    // Version info (versions 7+).
    if (version >= 7) {
      var vbits = VERSION_BITS[version];
      for (var v = 0; v < 18; v++) {
        var bit = getBit(vbits, v);
        var a2 = size - 11 + (v % 3), b2 = Math.floor(v / 3);
        setFn(a2, b2, bit);
        setFn(b2, a2, bit);
      }
    }
    // Data placement (zigzag, two columns at a time, right to left).
    var idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y2 = upward ? size - 1 - vert : vert;
          if (!isFunction[y2][x] && idx < dataBits.length * 8) {
            modules[y2][x] = getBit(dataBits[idx >>> 3], 7 - (idx & 7));
            idx++;
          }
        }
      }
    }
    // Mask (data modules only).
    for (var my = 0; my < size; my++) for (var mx = 0; mx < size; mx++) {
      if (isFunction[my][mx]) continue;
      var invert = false;
      switch (mask) {
        case 0: invert = (my + mx) % 2 === 0; break;
        case 1: invert = my % 2 === 0; break;
        case 2: invert = mx % 3 === 0; break;
        case 3: invert = (my + mx) % 3 === 0; break;
        case 4: invert = (Math.floor(my / 2) + Math.floor(mx / 3)) % 2 === 0; break;
        case 5: invert = (my * mx) % 2 + (my * mx) % 3 === 0; break;
        case 6: invert = ((my * mx) % 2 + (my * mx) % 3) % 2 === 0; break;
        case 7: invert = ((my + mx) % 2 + (my * mx) % 3) % 2 === 0; break;
      }
      if (invert) modules[my][mx] = !modules[my][mx];
    }
    // Format info.
    var fbits = FORMAT_BITS_M[mask];
    for (var fi = 0; fi <= 5; fi++) setFn(8, fi, getBit(fbits, fi));
    setFn(8, 7, getBit(fbits, 6));
    setFn(8, 8, getBit(fbits, 7));
    setFn(7, 8, getBit(fbits, 8));
    for (var fi2 = 9; fi2 < 15; fi2++) setFn(14 - fi2, 8, getBit(fbits, fi2));
    for (var fi3 = 0; fi3 < 8; fi3++) setFn(size - 1 - fi3, 8, getBit(fbits, fi3));
    for (var fi4 = 8; fi4 < 15; fi4++) setFn(8, size - 15 + fi4, getBit(fbits, fi4));
    setFn(8, size - 8, true); // dark module again (the format write must not clear it)
    return { size: size, modules: modules };
  }

  function penaltyScore(modules) {
    var size = modules.length, score = 0;
    // N1: runs of 5+ same colour in rows and columns.
    function runPenalty(line) {
      var s = 0, run = 1;
      for (var i = 1; i <= line.length; i++) {
        if (i < line.length && line[i] === line[i - 1]) run++;
        else { if (run >= 5) s += 3 + (run - 5); run = 1; }
      }
      return s;
    }
    for (var y = 0; y < size; y++) score += runPenalty(modules[y]);
    for (var x = 0; x < size; x++) {
      var col = [];
      for (var y2 = 0; y2 < size; y2++) col.push(modules[y2][x]);
      score += runPenalty(col);
    }
    // N2: 2x2 blocks of one colour.
    for (var y3 = 0; y3 < size - 1; y3++) for (var x3 = 0; x3 < size - 1; x3++) {
      var v = modules[y3][x3];
      if (v === modules[y3][x3 + 1] && v === modules[y3 + 1][x3] && v === modules[y3 + 1][x3 + 1]) score += 3;
    }
    // N3: finder-like patterns 10111010000 / 00001011101.
    function finderPenalty(line) {
      var s = 0;
      for (var i = 0; i + 11 <= line.length; i++) {
        var p1 = line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] &&
          !line[i + 5] && line[i + 6] && !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10];
        var p2 = !line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] && line[i + 4] &&
          !line[i + 5] && line[i + 6] && line[i + 7] && line[i + 8] && !line[i + 9] && line[i + 10];
        if (p1 || p2) s += 40;
      }
      return s;
    }
    for (var y4 = 0; y4 < size; y4++) score += finderPenalty(modules[y4]);
    for (var x4 = 0; x4 < size; x4++) {
      var col2 = [];
      for (var y5 = 0; y5 < size; y5++) col2.push(modules[y5][x4]);
      score += finderPenalty(col2);
    }
    // N4: dark-module balance.
    var dark = 0;
    for (var y6 = 0; y6 < size; y6++) for (var x6 = 0; x6 < size; x6++) if (modules[y6][x6]) dark++;
    var total = size * size;
    var k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
    score += k * 10;
    return score;
  }

  function encodeQR(text) {
    if (typeof text !== 'string' || text.length === 0)
      throw new Error('CryptoPay QR: text must be a non-empty string');
    var version = -1;
    for (var v = 1; v <= 10; v++) {
      var cap = (TOTAL_CODEWORDS[v - 1] - ECC_PER_BLOCK[v - 1] * NUM_BLOCKS[v - 1]) * 8;
      var need = 4 + (v <= 9 ? 8 : 16) + utf8Bytes(text).length * 8;
      if (need <= cap) { version = v; break; }
    }
    if (version < 0) throw new Error('CryptoPay QR: text too long (max ~210 bytes)');
    var dataWords = encodeDataCodewords(text, version);
    // Split into blocks, add Reed-Solomon ECC, interleave.
    var numBlocks = NUM_BLOCKS[version - 1];
    var eccLen = ECC_PER_BLOCK[version - 1];
    var dataLen = dataWords.length;
    var shortLen = Math.floor(dataLen / numBlocks);
    var blocks = [];
    var off = 0;
    for (var b = 0; b < numBlocks; b++) {
      var len = shortLen + (b < dataLen % numBlocks ? 1 : 0);
      var block = dataWords.slice(off, off + len);
      off += len;
      var ecc = reedSolomonComputeRemainder(block, reedSolomonComputeDivisor(eccLen));
      blocks.push({ data: block, ecc: ecc });
    }
    var final = [];
    for (var i = 0; i < shortLen + 1; i++)
      for (var b2 = 0; b2 < numBlocks; b2++)
        if (i < blocks[b2].data.length) final.push(blocks[b2].data[i]);
    for (var j = 0; j < eccLen; j++)
      for (var b3 = 0; b3 < numBlocks; b3++) final.push(blocks[b3].ecc[j]);
    // Try every mask, keep the lowest penalty.
    var best = null, bestScore = Infinity;
    for (var m = 0; m < 8; m++) {
      var mat = buildMatrix(version, final, m);
      var s = penaltyScore(mat.modules);
      if (s < bestScore) { bestScore = s; best = mat; }
    }
    return best;
  }

  function drawQR(canvas, text) {
    var qr = encodeQR(text);
    var ctx = canvas.getContext('2d');
    var quiet = 4; // quiet zone, in modules
    var total = qr.size + quiet * 2;
    var scale = Math.max(1, Math.floor(canvas.width / total));
    var px = total * scale;
    canvas.width = px; canvas.height = px;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#111111';
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++) {
      if (qr.modules[y][x])
        ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
    }
    return qr.size;
  }

  /* ============================================================
   * Languages. The full 91-language list comes from
   * cryptobanking.pro. 10 languages are fully translated here;
   * the other 81 fall back to English until translated —
   * see i18n/TODO.md in this project.
   * ============================================================ */
  var LANGUAGES = [
    ["en", "English"],
    ["en-GB", "British English"],
    ["fr", "Français"],
    ["fr-CA", "Français québécois"],
    ["de", "Deutsch"],
    ["pt", "Português"],
    ["it", "Italiano"],
    ["zh", "中文"],
    ["ja", "日本語"],
    ["uk", "Українська"],
    ["ru", "Русский"],
    ["es", "Español"],
    ["ar", "العربية"],
    ["ln", "Lingála"],
    ["el", "Ελληνικά"],
    ["ht", "Kreyòl Ayisyen"],
    ["jam", "Jamaican Patois"],
    ["mfe", "Kreol Morisien"],
    ["mq", "Créole martiniquais"],
    ["gw", "Créole guadeloupéen"],
    ["mg", "Malagasy"],
    ["km", "ខ្មែរ (Khmer)"],
    ["cs", "Čeština"],
    ["da", "Dansk"],
    ["nl", "Nederlands"],
    ["et", "Eesti"],
    ["fj", "Vosa Vakaviti"],
    ["haw", "ʻŌlelo Hawaiʻi"],
    ["kl", "Kalaallisut"],
    ["hi", "हिन्दी"],
    ["id", "Bahasa Indonesia"],
    ["bn", "বাংলা"],
    ["ta", "தமிழ்"],
    ["te", "తెలుగు"],
    ["ga", "Gaeilge"],
    ["lo", "ລາວ"],
    ["lv", "Latviešu"],
    ["rm", "Rumantsch"],
    ["mn", "Монгол"],
    ["no", "Norsk"],
    ["pl", "Polski"],
    ["pa", "ਪੰਜਾਬੀ"],
    ["qu", "Runasimi (Quechua)"],
    ["ro", "Română"],
    ["sm", "Gagana Samoa"],
    ["sr", "Српски"],
    ["he", "עברית"],
    ["sk", "Slovenčina"],
    ["zu", "isiZulu"],
    ["xh", "isiXhosa"],
    ["af", "Afrikaans"],
    ["pis", "Solomon Islands Pijin"],
    ["sw", "Kiswahili"],
    ["sv", "Svenska"],
    ["tl", "Tagalog"],
    ["ty", "Reo Tahiti"],
    ["tic", "Ticuna"],
    ["tr", "Türkçe"],
    ["tw", "Twi"],
    ["lg", "Luganda"],
    ["val", "Valencià"],
    ["vi", "Tiếng Việt"],
    ["la", "Latina"],
    ["sq", "Shqip"],
    ["bg", "Български"],
    ["bs", "Bosanski"],
    ["be", "Беларуская"],
    ["ca", "Català"],
    ["hr", "Hrvatski"],
    ["fi", "Suomi"],
    ["hu", "Magyar"],
    ["is", "Íslenska"],
    ["lt", "Lietuvių"],
    ["mk", "Македонски"],
    ["mt", "Malti"],
    ["sl", "Slovenščina"],
    ["cy", "Cymraeg"],
    ["eu", "Euskara"],
    ["gl", "Galego"],
    ["lb", "Lëtzebuergesch"],
    ["hy", "Հայերեն"],
    ["az", "Azərbaycan"],
    ["ka", "ქართული"],
    ["fo", "Føroyskt"],
    ["fy", "Frysk"],
    ["gd", "Gàidhlig"],
    ["br", "Brezhoneg"],
    ["co", "Corsu"],
    ["oc", "Occitan"],
    ["se", "Davvisámegiella"],
    ["cnr", "Crnogorski"]
  ];

  var RTL_LANGS = ['ar', 'he'];
  var I18N = {
    en: {
      payTitle: 'Pay with Ethereum',
      paySubtitle: 'Scan, pay ETH, receive your tokens directly. No middleman, no exchange, no account.',
      amountLabel: 'Amount',
      youReceive: 'You receive',
      youPay: 'You pay',
      payButton: 'Pay with Ethereum',
      scanToPay: 'Scan with your wallet to pay',
      openInWallet: 'Open in wallet',
      copyLink: 'Copy payment link',
      copied: 'Copied!',
      iHavePaid: 'I have paid',
      paymentSent: 'Payment sent!',
      paymentNote: 'The seller will send your tokens to your wallet. Check your wallet — if nothing arrives, contact the seller about your payment.',
      ethereumOnly: 'Ethereum only',
      noMiddleman: 'No middleman. No exchange. No account.',
      enterValidAmount: 'Enter an amount greater than 0.',
      wrongChain: 'CryptoPay Button works on Ethereum Mainnet only (chainId 1).',
      invalidAddress: 'The payment address is not a valid Ethereum address.',
      notFinancialAdvice: 'This is not financial advice. Never pay money you cannot afford to lose. Prices go up and down.',
      back: 'Change amount'
    },
    fr: {
      payTitle: 'Payer avec Ethereum',
      paySubtitle: 'Scannez, payez en ETH, recevez vos jetons directement. Sans intermédiaire, sans plateforme d\u2019échange, sans compte.',
      amountLabel: 'Montant',
      youReceive: 'Vous recevez',
      youPay: 'Vous payez',
      payButton: 'Payer avec Ethereum',
      scanToPay: 'Scannez avec votre portefeuille pour payer',
      openInWallet: 'Ouvrir dans le portefeuille',
      copyLink: 'Copier le lien de paiement',
      copied: 'Copié !',
      iHavePaid: 'J\u2019ai payé',
      paymentSent: 'Paiement envoyé !',
      paymentNote: 'Le vendeur enverra vos jetons à votre portefeuille. Vérifiez votre portefeuille — si rien n\u2019arrive, contactez le vendeur au sujet de votre paiement.',
      ethereumOnly: 'Ethereum uniquement',
      noMiddleman: 'Sans intermédiaire. Sans plateforme d\u2019échange. Sans compte.',
      enterValidAmount: 'Entrez un montant supérieur à 0.',
      wrongChain: 'CryptoPay Button fonctionne uniquement sur Ethereum Mainnet (chainId 1).',
      invalidAddress: 'L\u2019adresse de paiement n\u2019est pas une adresse Ethereum valide.',
      notFinancialAdvice: 'Ceci n\u2019est pas un conseil financier. Ne payez jamais de l\u2019argent que vous ne pouvez pas vous permettre de perdre. Les prix montent et descendent.',
      back: 'Changer le montant'
    },
    es: {
      payTitle: 'Pagar con Ethereum',
      paySubtitle: 'Escanea, paga en ETH y recibe tus tokens directamente. Sin intermediarios, sin intercambio, sin cuenta.',
      amountLabel: 'Cantidad',
      youReceive: 'Recibes',
      youPay: 'Pagas',
      payButton: 'Pagar con Ethereum',
      scanToPay: 'Escanea con tu billetera para pagar',
      openInWallet: 'Abrir en la billetera',
      copyLink: 'Copiar enlace de pago',
      copied: '¡Copiado!',
      iHavePaid: 'Ya pagué',
      paymentSent: '¡Pago enviado!',
      paymentNote: 'El vendedor enviará tus tokens a tu billetera. Revisa tu billetera — si no llega nada, contacta al vendedor con tu pago.',
      ethereumOnly: 'Solo Ethereum',
      noMiddleman: 'Sin intermediarios. Sin intercambio. Sin cuenta.',
      enterValidAmount: 'Ingresa una cantidad mayor que 0.',
      wrongChain: 'CryptoPay Button funciona solo en Ethereum Mainnet (chainId 1).',
      invalidAddress: 'La dirección de pago no es una dirección Ethereum válida.',
      notFinancialAdvice: 'Esto no es asesoramiento financiero. Nunca pagues dinero que no puedas permitirte perder. Los precios suben y bajan.',
      back: 'Cambiar cantidad'
    },
    de: {
      payTitle: 'Mit Ethereum bezahlen',
      paySubtitle: 'Scannen, ETH bezahlen, Token direkt erhalten. Kein Mittelsmann, keine Börse, kein Konto.',
      amountLabel: 'Betrag',
      youReceive: 'Sie erhalten',
      youPay: 'Sie bezahlen',
      payButton: 'Mit Ethereum bezahlen',
      scanToPay: 'Mit Ihrer Wallet scannen und bezahlen',
      openInWallet: 'In der Wallet öffnen',
      copyLink: 'Zahlungslink kopieren',
      copied: 'Kopiert!',
      iHavePaid: 'Ich habe bezahlt',
      paymentSent: 'Zahlung gesendet!',
      paymentNote: 'Der Verkäufer sendet Ihre Token an Ihre Wallet. Prüfen Sie Ihre Wallet — wenn nichts ankommt, wenden Sie sich mit Ihrer Zahlung an den Verkäufer.',
      ethereumOnly: 'Nur Ethereum',
      noMiddleman: 'Kein Mittelsmann. Keine Börse. Kein Konto.',
      enterValidAmount: 'Geben Sie einen Betrag größer als 0 ein.',
      wrongChain: 'CryptoPay Button funktioniert nur im Ethereum Mainnet (chainId 1).',
      invalidAddress: 'Die Zahlungsadresse ist keine gültige Ethereum-Adresse.',
      notFinancialAdvice: 'Dies ist keine Finanzberatung. Bezahlen Sie niemals Geld, das Sie sich nicht leisten können zu verlieren. Preise steigen und fallen.',
      back: 'Betrag ändern'
    },
    pt: {
      payTitle: 'Pagar com Ethereum',
      paySubtitle: 'Escaneie, pague em ETH e receba seus tokens diretamente. Sem intermediários, sem corretora, sem conta.',
      amountLabel: 'Quantidade',
      youReceive: 'Você recebe',
      youPay: 'Você paga',
      payButton: 'Pagar com Ethereum',
      scanToPay: 'Escaneie com sua carteira para pagar',
      openInWallet: 'Abrir na carteira',
      copyLink: 'Copiar link de pagamento',
      copied: 'Copiado!',
      iHavePaid: 'Já paguei',
      paymentSent: 'Pagamento enviado!',
      paymentNote: 'O vendedor enviará seus tokens para sua carteira. Verifique sua carteira — se nada chegar, entre em contato com o vendedor com seu pagamento.',
      ethereumOnly: 'Somente Ethereum',
      noMiddleman: 'Sem intermediários. Sem corretora. Sem conta.',
      enterValidAmount: 'Digite um valor maior que 0.',
      wrongChain: 'O CryptoPay Button funciona somente na Ethereum Mainnet (chainId 1).',
      invalidAddress: 'O endereço de pagamento não é um endereço Ethereum válido.',
      notFinancialAdvice: 'Isto não é aconselhamento financeiro. Nunca pague dinheiro que você não pode perder. Os preços sobem e descem.',
      back: 'Alterar valor'
    },
    it: {
      payTitle: 'Paga con Ethereum',
      paySubtitle: 'Scansiona, paga in ETH e ricevi i tuoi token direttamente. Nessun intermediario, nessuno scambio, nessun account.',
      amountLabel: 'Importo',
      youReceive: 'Ricevi',
      youPay: 'Paghi',
      payButton: 'Paga con Ethereum',
      scanToPay: 'Scansiona con il tuo portafoglio per pagare',
      openInWallet: 'Apri nel portafoglio',
      copyLink: 'Copia il link di pagamento',
      copied: 'Copiato!',
      iHavePaid: 'Ho pagato',
      paymentSent: 'Pagamento inviato!',
      paymentNote: 'Il venditore invierà i tuoi token al tuo portafoglio. Controlla il tuo portafoglio — se non arriva nulla, contatta il venditore con il tuo pagamento.',
      ethereumOnly: 'Solo Ethereum',
      noMiddleman: 'Nessun intermediario. Nessuno scambio. Nessun account.',
      enterValidAmount: 'Inserisci un importo maggiore di 0.',
      wrongChain: 'CryptoPay Button funziona solo su Ethereum Mainnet (chainId 1).',
      invalidAddress: 'L\u2019indirizzo di pagamento non è un indirizzo Ethereum valido.',
      notFinancialAdvice: 'Questo non è un consiglio finanziario. Non pagare mai soldi che non puoi permetterti di perdere. I prezzi salgono e scendono.',
      back: 'Cambia importo'
    },
    nl: {
      payTitle: 'Betaal met Ethereum',
      paySubtitle: 'Scan, betaal ETH en ontvang je tokens direct. Geen tussenpersoon, geen beurs, geen account.',
      amountLabel: 'Bedrag',
      youReceive: 'Je ontvangt',
      youPay: 'Je betaalt',
      payButton: 'Betaal met Ethereum',
      scanToPay: 'Scan met je wallet om te betalen',
      openInWallet: 'Open in wallet',
      copyLink: 'Kopieer betaallink',
      copied: 'Gekopieerd!',
      iHavePaid: 'Ik heb betaald',
      paymentSent: 'Betaling verzonden!',
      paymentNote: 'De verkoper stuurt je tokens naar je wallet. Controleer je wallet — als er niets aankomt, neem contact op met de verkoper met je betaling.',
      ethereumOnly: 'Alleen Ethereum',
      noMiddleman: 'Geen tussenpersoon. Geen beurs. Geen account.',
      enterValidAmount: 'Voer een bedrag groter dan 0 in.',
      wrongChain: 'CryptoPay Button werkt alleen op Ethereum Mainnet (chainId 1).',
      invalidAddress: 'Het betaaladres is geen geldig Ethereum-adres.',
      notFinancialAdvice: 'Dit is geen financieel advies. Betaal nooit geld dat je niet kunt missen. Prijzen stijgen en dalen.',
      back: 'Bedrag wijzigen'
    },
    ar: {
      payTitle: 'ادفع بالإيثريوم',
      paySubtitle: 'امسح، وادفع بالإيثريوم، واستلم عملاتك مباشرة. بدون وسيط، بدون منصة تداول، بدون حساب.',
      amountLabel: 'المبلغ',
      youReceive: 'ستستلم',
      youPay: 'ستدفع',
      payButton: 'ادفع بالإيثريوم',
      scanToPay: 'امسح بمحفظتك للدفع',
      openInWallet: 'افتح في المحفظة',
      copyLink: 'انسخ رابط الدفع',
      copied: 'تم النسخ!',
      iHavePaid: 'لقد دفعت',
      paymentSent: 'تم إرسال الدفع!',
      paymentNote: 'سيرسل البائع عملاتك إلى محفظتك. تحقق من محفظتك — إذا لم يصل شيء، اتصل بالبائع بخصوص دفعتك.',
      ethereumOnly: 'إيثريوم فقط',
      noMiddleman: 'بدون وسيط. بدون منصة تداول. بدون حساب.',
      enterValidAmount: 'أدخل مبلغًا أكبر من 0.',
      wrongChain: 'يعمل زر CryptoPay على شبكة إيثريوم الرئيسية فقط (chainId 1).',
      invalidAddress: 'عنوان الدفع ليس عنوان إيثريوم صالحًا.',
      notFinancialAdvice: 'هذه ليست نصيحة مالية. لا تدفع أبدًا مالًا لا تستطيع تحمل خسارته. الأسعار ترتفع وتنخفض.',
      back: 'تغيير المبلغ'
    },
    zh: {
      payTitle: '使用以太坊支付',
      paySubtitle: '扫码，用 ETH 支付，直接收到您的代币。没有中间人，没有交易所，不需要账户。',
      amountLabel: '数量',
      youReceive: '您将收到',
      youPay: '您支付',
      payButton: '使用以太坊支付',
      scanToPay: '用您的钱包扫码支付',
      openInWallet: '在钱包中打开',
      copyLink: '复制支付链接',
      copied: '已复制！',
      iHavePaid: '我已付款',
      paymentSent: '付款已发送！',
      paymentNote: '卖家会将代币发送到您的钱包。请检查您的钱包——如果没有收到，请凭付款联系卖家。',
      ethereumOnly: '仅限以太坊',
      noMiddleman: '没有中间人。没有交易所。不需要账户。',
      enterValidAmount: '请输入大于 0 的数量。',
      wrongChain: 'CryptoPay Button 仅支持以太坊主网（chainId 1）。',
      invalidAddress: '支付地址不是有效的以太坊地址。',
      notFinancialAdvice: '这不是财务建议。请勿支付您无法承受损失的资金。价格有涨有跌。',
      back: '更改数量'
    },
    hi: {
      payTitle: 'Ethereum से भुगतान करें',
      paySubtitle: 'स्कैन करें, ETH से भुगतान करें, और अपने टोकन सीधे प्राप्त करें। कोई बिचौलिया नहीं, कोई एक्सचेंज नहीं, कोई खाता नहीं।',
      amountLabel: 'राशि',
      youReceive: 'आपको मिलेगा',
      youPay: 'आप भुगतान करेंगे',
      payButton: 'Ethereum से भुगतान करें',
      scanToPay: 'भुगतान के लिए अपने वॉलेट से स्कैन करें',
      openInWallet: 'वॉलेट में खोलें',
      copyLink: 'भुगतान लिंक कॉपी करें',
      copied: 'कॉपी हो गया!',
      iHavePaid: 'मैंने भुगतान कर दिया है',
      paymentSent: 'भुगतान भेज दिया गया!',
      paymentNote: 'विक्रेता आपके टोकन आपके वॉलेट में भेजेगा। अपना वॉलेट देखें — यदि कुछ न आए, तो अपने भुगतान के साथ विक्रेता से संपर्क करें।',
      ethereumOnly: 'केवल Ethereum',
      noMiddleman: 'कोई बिचौलिया नहीं। कोई एक्सचेंज नहीं। कोई खाता नहीं।',
      enterValidAmount: '0 से बड़ी राशि दर्ज करें।',
      wrongChain: 'CryptoPay Button केवल Ethereum Mainnet (chainId 1) पर काम करता है।',
      invalidAddress: 'भुगतान पता मान्य Ethereum पता नहीं है।',
      notFinancialAdvice: 'यह वित्तीय सलाह नहीं है। कभी भी वह पैसा न दें जिसे खोना आप बर्दाश्त नहीं कर सकते। कीमतें ऊपर-नीचे होती हैं।',
      back: 'राशि बदलें'
    }
  };

  /* ============================================================
   * Decimal helpers (BigInt — no floating-point money math).
   * ============================================================ */
  var WEI = 1000000000000000000n;

  function parseDecimal(str) {
    // Returns { value: BigInt scaled by 1e18, ok: boolean }.
    if (typeof str !== 'string') str = String(str);
    str = str.trim();
    if (!/^\d+(\.\d+)?$/.test(str)) return { value: 0n, ok: false };
    var parts = str.split('.');
    var whole = BigInt(parts[0] || '0');
    var frac = (parts[1] || '').padEnd(18, '0').slice(0, 18);
    return { value: whole * WEI + BigInt(frac || '0'), ok: true };
  }

  function formatEth(wei) {
    var whole = wei / WEI;
    var frac = wei % WEI;
    if (frac === 0n) return whole.toString();
    var fracStr = frac.toString().padStart(18, '0').replace(/0+$/, '').slice(0, 6);
    return whole.toString() + '.' + fracStr;
  }

  function isAddress(a) {
    return typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
  }

  /* ============================================================
   * CryptoPayButton
   * ============================================================ */
  function CryptoPayButton(container, config) {
    if (typeof container === 'string') container = document.querySelector(container);
    if (!container) throw new Error('CryptoPay Button: container not found');
    config = config || {};

    // --- Ethereum Mainnet ONLY. Any other chain is refused. ---
    if (config.chainId !== undefined && config.chainId !== 1)
      throw new Error('CryptoPay Button: Ethereum Mainnet (chainId 1) only. chainId ' +
        config.chainId + ' is refused.');
    if (!isAddress(config.tokenAddress))
      throw new Error('CryptoPay Button: tokenAddress must be a valid Ethereum address (0x + 40 hex characters).');
    if (!isAddress(config.recipientAddress))
      throw new Error('CryptoPay Button: recipientAddress must be a valid Ethereum address (0x + 40 hex characters).');

    var price = parseDecimal(config.ethPerToken);
    if (!price.ok || price.value <= 0n)
      throw new Error('CryptoPay Button: ethPerToken must be a positive number, e.g. "0.001".');

    this.container = container;
    this.config = {
      tokenAddress: config.tokenAddress,
      tokenSymbol: config.tokenSymbol || 'TOKEN',
      tokenName: config.tokenName || config.tokenSymbol || 'Token',
      tokenDecimals: config.tokenDecimals === undefined ? 18 : config.tokenDecimals,
      recipientAddress: config.recipientAddress,
      ethPerToken: config.ethPerToken,
      defaultAmount: config.defaultAmount || '10',
      language: config.language || 'en',
      onPaid: typeof config.onPaid === 'function' ? config.onPaid : null
    };
    this.state = 'idle'; // idle | qr | paid
    this.amount = this.config.defaultAmount;
    this.render();
  }

  CryptoPayButton.SUPPORTED_CHAIN_ID = 1;
  CryptoPayButton.VERSION = '1.0.0';
  CryptoPayButton.LANGUAGES = LANGUAGES;
  CryptoPayButton.I18N = I18N;
  CryptoPayButton.encodeQR = encodeQR;
  CryptoPayButton.drawQR = drawQR;

  CryptoPayButton.prototype.t = function (key) {
    var lang = I18N[this.config.language] || I18N.en;
    return lang[key] || I18N.en[key] || key;
  };

  CryptoPayButton.prototype.setLanguage = function (code) {
    this.config.language = code;
    this.render();
  };

  // ETH cost (in wei) for a token amount, using the merchant's price.
  CryptoPayButton.prototype.ethCostWei = function (tokenAmountStr) {
    var amount = parseDecimal(tokenAmountStr);
    var price = parseDecimal(this.config.ethPerToken);
    if (!amount.ok || amount.value <= 0n) return null;
    return (amount.value * price.value) / WEI;
  };

  // EIP-681 payment link: pay ETH straight to the seller's address.
  // No exchange, no middleman — the seller sends the tokens.
  CryptoPayButton.prototype.paymentLink = function (tokenAmountStr) {
    var wei = this.ethCostWei(tokenAmountStr);
    if (wei === null) return null;
    return 'ethereum:' + this.config.recipientAddress + '?value=' + wei.toString();
  };

  CryptoPayButton.prototype.render = function () {
    var self = this;
    var t = function (k) { return self.t(k); };
    var root = this.container;
    root.classList.add('cpb');
    root.setAttribute('dir', RTL_LANGS.indexOf(this.config.language) >= 0 ? 'rtl' : 'ltr');

    if (this.state === 'paid') {
      root.innerHTML =
        '<div class="cpb-card">' +
        '<div class="cpb-check">✓</div>' +
        '<h3 class="cpb-title">' + escapeHtml(t('paymentSent')) + '</h3>' +
        '<p class="cpb-text">' + escapeHtml(t('paymentNote')) + '</p>' +
        '<p class="cpb-text cpb-small">' + escapeHtml(t('notFinancialAdvice')) + '</p>' +
        '<button type="button" class="cpb-btn cpb-btn-ghost" data-act="back">' + escapeHtml(t('back')) + '</button>' +
        '</div>';
    } else if (this.state === 'qr') {
      var link = this.paymentLink(this.amount);
      var wei = this.ethCostWei(this.amount);
      root.innerHTML =
        '<div class="cpb-card">' +
        '<div class="cpb-badge">' + escapeHtml(t('ethereumOnly')) + '</div>' +
        '<h3 class="cpb-title">' + escapeHtml(t('scanToPay')) + '</h3>' +
        '<canvas class="cpb-qr" width="220" height="220"></canvas>' +
        '<p class="cpb-amount">' + escapeHtml(this.amount) + ' ' + escapeHtml(this.config.tokenSymbol) +
        ' = ' + escapeHtml(formatEth(wei)) + ' ETH</p>' +
        '<p class="cpb-link" title="' + escapeHtml(link) + '">' + escapeHtml(link) + '</p>' +
        '<a class="cpb-btn" href="' + escapeHtml(link) + '">' + escapeHtml(t('openInWallet')) + '</a> ' +
        '<button type="button" class="cpb-btn cpb-btn-gold" data-act="copy">' + escapeHtml(t('copyLink')) + '</button>' +
        '<button type="button" class="cpb-btn cpb-btn-gold" data-act="paid">' + escapeHtml(t('iHavePaid')) + '</button>' +
        '<button type="button" class="cpb-btn cpb-btn-ghost" data-act="back">' + escapeHtml(t('back')) + '</button>' +
        '<p class="cpb-text cpb-small">' + escapeHtml(t('noMiddleman')) + '</p>' +
        '</div>';
      var canvas = root.querySelector('.cpb-qr');
      drawQR(canvas, link);
    } else {
      var cost = this.ethCostWei(this.amount);
      var warn = '';
      if (typeof window !== 'undefined' && window.ethereum && window.ethereum.chainId) {
        try {
          if (parseInt(window.ethereum.chainId, 16) !== 1)
            warn = '<p class="cpb-warn">' + escapeHtml(t('wrongChain')) + '</p>';
        } catch (e) { /* ignore */ }
      }
      root.innerHTML =
        '<div class="cpb-card">' +
        '<div class="cpb-coin" aria-hidden="true">C</div>' +
        '<h3 class="cpb-title">' + escapeHtml(t('payTitle')) + ' — ' + escapeHtml(this.config.tokenName) + '</h3>' +
        '<p class="cpb-text">' + escapeHtml(t('paySubtitle')) + '</p>' +
        '<div class="cpb-badge">' + escapeHtml(t('ethereumOnly')) + '</div>' +
        '<label class="cpb-label">' + escapeHtml(t('amountLabel')) + ' (' + escapeHtml(this.config.tokenSymbol) + ')' +
        '<input type="text" inputmode="decimal" class="cpb-input" value="' + escapeHtml(this.amount) + '" />' +
        '</label>' +
        '<p class="cpb-amount">' + escapeHtml(t('youReceive')) + ': <strong>' + escapeHtml(this.amount) + ' ' + escapeHtml(this.config.tokenSymbol) + '</strong><br>' +
        escapeHtml(t('youPay')) + ': <strong>' + (cost === null ? '—' : escapeHtml(formatEth(cost)) + ' ETH') + '</strong></p>' +
        warn +
        '<p class="cpb-error" hidden></p>' +
        '<button type="button" class="cpb-btn" data-act="pay">' + escapeHtml(t('payButton')) + '</button>' +
        '<p class="cpb-text cpb-small">' + escapeHtml(t('noMiddleman')) + '<br>' + escapeHtml(t('notFinancialAdvice')) + '</p>' +
        '</div>';
      var input = root.querySelector('.cpb-input');
      input.addEventListener('input', function () {
        self.amount = input.value;
        var c = self.ethCostWei(self.amount);
        var el = root.querySelector('.cpb-amount');
        if (el) el.innerHTML =
          escapeHtml(t('youReceive')) + ': <strong>' + escapeHtml(self.amount) + ' ' + escapeHtml(self.config.tokenSymbol) + '</strong><br>' +
          escapeHtml(t('youPay')) + ': <strong>' + (c === null ? '—' : escapeHtml(formatEth(c)) + ' ETH') + '</strong>';
      });
    }

    root.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var act = btn.getAttribute('data-act');
        if (act === 'pay') {
          var cost = self.ethCostWei(self.amount);
          if (cost === null || cost <= 0n) {
            var err = root.querySelector('.cpb-error');
            if (err) { err.hidden = false; err.textContent = t('enterValidAmount'); }
            return;
          }
          self.state = 'qr';
          self.render();
        } else if (act === 'copy') {
          var link = self.paymentLink(self.amount);
          var done = function () { btn.textContent = t('copied'); };
          if (navigator.clipboard && navigator.clipboard.writeText)
            navigator.clipboard.writeText(link).then(done, done);
          else {
            var ta = document.createElement('textarea');
            ta.value = link; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch (e) { /* ignore */ }
            document.body.removeChild(ta); done();
          }
        } else if (act === 'paid') {
          self.state = 'paid';
          self.render();
          if (self.config.onPaid) self.config.onPaid(self.amount, self.paymentLink(self.amount));
        } else if (act === 'back') {
          self.state = 'idle';
          self.render();
        }
      });
    });
  };

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  CryptoPayButton.mount = function (selector, config) {
    return new CryptoPayButton(selector, config);
  };

  // Export: browser global, CommonJS, or ES module.
  if (typeof module !== 'undefined' && module.exports) module.exports = CryptoPayButton;
  global.CryptoPayButton = CryptoPayButton;
})(typeof window !== 'undefined' ? window : this);
