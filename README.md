# qrsvg
Leichtgewichtige QR-Code SVG Bibliothek in Vanilla JS


```js
import { qrSVG } from './qr-svg.mjs';

// 3. Im Browser rendern
document.getElementById('qr-container').innerHTML = qrSVG('https://example.com');
```

```js
import QRCodeSVG from './qr-svg.mjs';

// 1. Erstellen einer Instanz
const qr = new QRCodeSVG('https://example.com', {
  ecc: 'M',           // Fehlerkorrektur: L, M, Q, H
  size: 300,          // Breite/Höhe in Pixeln
  padding: 4,         // Ruhezone (in Modulen)
  fillColor: '#1A365D', // Farbe der QR-Punkte
  bgColor: '#F7FAFC'   // Hintergrundfarbe
});

// 2. SVG-String generieren
const svgString = qr.toSVG();

// 3. Im Browser rendern
document.getElementById('qr-container').innerHTML = svgString;
```