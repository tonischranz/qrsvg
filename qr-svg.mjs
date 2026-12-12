/**
 * Leichtgewichtige QR-Code SVG Bibliothek in Vanilla JS
 * Unterstützt Byte-Modus, Fehlerkorrektur (L, M, Q, H) und SVG-Output.
 */
class QRCodeSVG {
  constructor(text, options = {}) {
    this.text = text;
    this.eccLevel = (options.ecc || 'M').toUpperCase(); // L, M, Q, H
    this.padding = options.padding !== undefined ? options.padding : 4;
    this.size = options.size || 256;
    this.fillColor = options.fillColor || '#000000';
    this.bgColor = options.bgColor || '#ffffff';

    this.version = this._getMinVersion(text, this.eccLevel);
    this.modulesCount = this.version * 4 + 17;
    this.matrix = Array.from({ length: this.modulesCount }, () =>
      new Array(this.modulesCount).fill(null)
    );
    this.isReserved = Array.from({ length: this.modulesCount }, () =>
      new Array(this.modulesCount).fill(false)
    );

    this._generate();
  }

  // RS-Polynom Tabellen & Galois-Feld GF(256)
  static GF256_EXP = new Uint8Array(512);
  static GF256_LOG = new Uint8Array(256);

  static _initGF() {
    if (QRCodeSVG.GF256_EXP[0] !== 0) return;
    let x = 1;
    for (let i = 0; i < 255; i++) {
      QRCodeSVG.GF256_EXP[i] = x;
      QRCodeSVG.GF256_LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 285;
    }
    for (let i = 255; i < 512; i++) {
      QRCodeSVG.GF256_EXP[i] = QRCodeSVG.GF256_EXP[i - 255];
    }
  }

  // Versions-Kapazitäten (Byte-Modus) & ECC Codewörter
  static CAPACITY_TABLE = {
    // [Total Codewords, EC Codewords L, M, Q, H]
    1: [26, 7, 10, 13, 17],
    2: [44, 10, 16, 22, 28],
    3: [70, 15, 26, 36, 44],
    4: [100, 20, 36, 52, 64],
    5: [134, 26, 48, 72, 88]
  };

  _getMinVersion(text, ecc) {
    const bytes = new TextEncoder().encode(text);
    const len = bytes.length;
    const eccIdx = { L: 1, M: 2, Q: 3, H: 4 }[ecc] || 2;

    for (let v = 1; v <= 5; v++) {
      const cap = QRCodeSVG.CAPACITY_TABLE[v];
      const dataCap = cap[0] - cap[eccIdx];
      // 4 Bit Mode + 8 Bit Length + Data
      if (len <= dataCap - 2) return v;
    }
    throw new Error('Text ist zu lang für diese Basis-Bibliothek (Max: Ver 5)');
  }

  _generate() {
    QRCodeSVG._initGF();
    this._addFinderPatterns();
    this._addAlignmentPatterns();
    this._addTimingPatterns();
    this._addDarkModule();
    this._reserveFormatInfo();

    const dataBits = this._encodeData();
    this._placeBits(dataBits);
    this._applyBestMask();
  }

  _addFinderPatterns() {
    const pos = [
      [0, 0],
      [this.modulesCount - 7, 0],
      [0, this.modulesCount - 7]
    ];
    for (const [r, c] of pos) {
      for (let row = -1; row <= 7; row++) {
        for (let col = -1; col <= 7; col++) {
          const mr = r + row;
          const mc = c + col;
          if (mr >= 0 && mr < this.modulesCount && mc >= 0 && mc < this.modulesCount) {
            const isDark =
              row >= 0 && row <= 6 && col >= 0 && col <= 6
                ? row === 0 || row === 6 || col === 0 || col === 6 || (row >= 2 && row <= 4 && col >= 2 && col <= 4)
                : false;
            this.matrix[mr][mc] = isDark;
            this.isReserved[mr][mc] = true;
          }
        }
      }
    }
  }

  _addAlignmentPatterns() {
    if (this.version < 2) return;
    const pos = [18, 22, 26, 30, 34][this.version - 2];
    const centerPairs = [[pos, pos]];

    for (const [r, c] of centerPairs) {
      if (this.isReserved[r][c]) continue;
      for (let row = -2; row <= 2; row++) {
        for (let col = -2; col <= 2; col++) {
          const isDark = Math.max(Math.abs(row), Math.abs(col)) !== 1;
          this.matrix[r + row][c + col] = isDark;
          this.isReserved[r + row][c + col] = true;
        }
      }
    }
  }

  _addTimingPatterns() {
    for (let i = 8; i < this.modulesCount - 8; i++) {
      if (!this.isReserved[6][i]) {
        this.matrix[6][i] = i % 2 === 0;
        this.isReserved[6][i] = true;
      }
      if (!this.isReserved[i][6]) {
        this.matrix[i][6] = i % 2 === 0;
        this.isReserved[i][6] = true;
      }
    }
  }

  _addDarkModule() {
    this.matrix[4 * this.version + 9][8] = true;
    this.isReserved[4 * this.version + 9][8] = true;
  }

  _reserveFormatInfo() {
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        this.isReserved[8][i] = true;
        this.isReserved[i][8] = true;
      }
    }
    for (let i = 0; i < 8; i++) {
      this.isReserved[8][this.modulesCount - 1 - i] = true;
      this.isReserved[this.modulesCount - 1 - i][8] = true;
    }
  }

  _encodeData() {
    const bytes = new TextEncoder().encode(this.text);
    const eccIdx = { L: 1, M: 2, Q: 3, H: 4 }[this.eccLevel];
    const [totalCapacity, eccCount] = [
      QRCodeSVG.CAPACITY_TABLE[this.version][0],
      QRCodeSVG.CAPACITY_TABLE[this.version][eccIdx]
    ];
    const dataCapacity = totalCapacity - eccCount;

    let bits = '';
    bits += '0100'; // Byte mode indicator
    bits += bytes.length.toString(2).padStart(8, '0'); // Count indicator

    for (const byte of bytes) {
      bits += byte.toString(2).padStart(8, '0');
    }

    // Terminator & Padding Bits
    const totalDataBits = dataCapacity * 8;
    if (bits.length + 4 <= totalDataBits) bits += '0000';
    else bits += '0'.repeat(totalDataBits - bits.length);

    while (bits.length % 8 !== 0) bits += '0';

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < totalDataBits) {
      bits += padBytes[padIdx].toString(2).padStart(8, '0');
      padIdx = (padIdx + 1) % 2;
    }

    // Wandle Bits in Codewörter um
    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      dataCodewords.push(parseInt(bits.substr(i, 8), 2));
    }

    // Reed-Solomon Fehlerkorrektur berechnen
    const ecCodewords = this._generateEC(dataCodewords, eccCount);
    return [...dataCodewords, ...ecCodewords]
      .map(b => b.toString(2).padStart(8, '0'))
      .join('');
  }

  _generateEC(data, ecCount) {
    // Generatorpolynom berechnen
    let gen = [1];
    for (let i = 0; i < ecCount; i++) {
      const next = [1, QRCodeSVG.GF256_EXP[i]];
      const res = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        for (let k = 0; k < next.length; k++) {
          res[j + k] ^= this._gfMul(gen[j], next[k]);
        }
      }
      gen = res;
    }

    const res = new Array(ecCount).fill(0);
    const msg = [...data, ...res];

    for (let i = 0; i < data.length; i++) {
      const coef = msg[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          msg[i + j] ^= this._gfMul(gen[j], coef);
        }
      }
    }
    return msg.slice(data.length);
  }

  _gfMul(x, y) {
    if (x === 0 || y === 0) return 0;
    return QRCodeSVG.GF256_EXP[(QRCodeSVG.GF256_LOG[x] + QRCodeSVG.GF256_LOG[y]) % 255];
  }

  _placeBits(bits) {
    let bitIdx = 0;
    let dir = -1; // -1 = hoch, 1 = runter
    let col = this.modulesCount - 1;

    while (col > 0) {
      if (col === 6) col--; // Spalte für Timing-Pattern überspringen

      const rows = dir === -1
        ? Array.from({ length: this.modulesCount }, (_, i) => this.modulesCount - 1 - i)
        : Array.from({ length: this.modulesCount }, (_, i) => i);

      for (const row of rows) {
        for (const c of [col, col - 1]) {
          if (!this.isReserved[row][c]) {
            const val = bitIdx < bits.length ? bits[bitIdx++] === '1' : false;
            this.matrix[row][c] = val;
          }
        }
      }
      dir = -dir;
      col -= 2;
    }
  }

  _applyBestMask() {
    // Standard Mask 0 ( (row + col) % 2 === 0 )
    const maskPattern = (r, c) => (r + c) % 2 === 0;

    for (let r = 0; r < this.modulesCount; r++) {
      for (let c = 0; c < this.modulesCount; c++) {
        if (!this.isReserved[r][c]) {
          if (maskPattern(r, c)) {
            this.matrix[r][c] = !this.matrix[r][c];
          }
        }
      }
    }

    // Format-Informationen zeichnen (Mask 0 + ECC Level)
    const eccBits = { L: 1, M: 0, Q: 3, H: 2 }[this.eccLevel];
    const formatData = (eccBits << 3) | 0; // Mask 0
    let formatRem = formatData;
    for (let i = 0; i < 10; i++) {
      if (formatRem & (1 << (14 - i))) {
        formatRem ^= 0x537 << (4 - i);
      }
    }
    const formatVal = ((formatData << 10) | formatRem) ^ 0x5412;

    const bits = formatVal.toString(2).padStart(15, '0');
    
    // Top-Left Format Info
    const topPositions = [
      [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
      [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]
    ];
    topPositions.forEach(([r, c], i) => this.matrix[r][c] = bits[i] === '1');

    // Right / Bottom Format Info
    for (let i = 0; i < 7; i++) {
      this.matrix[8][this.modulesCount - 1 - i] = bits[i] === '1';
    }
    for (let i = 0; i < 8; i++) {
      this.matrix[this.modulesCount - 8 + i][8] = bits[7 + i] === '1';
    }
  }

  /**
   * Rendert den generierten QR-Code als SVG-String
   */
  toSVG() {
    const totalModules = this.modulesCount + this.padding * 2;
    let pathData = '';

    for (let r = 0; r < this.modulesCount; r++) {
      for (let c = 0; c < this.modulesCount; c++) {
        if (this.matrix[r][c]) {
          const x = c + this.padding;
          const y = r + this.padding;
          pathData += `M${x},${y}h1v1h-1z `;
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="${this.size}" height="${this.size}">
  <rect width="100%" height="100%" fill="${this.bgColor}"/>
  <path d="${pathData.trim()}" fill="${this.fillColor}"/>
</svg>`;
  }
}

function qrSVG(url, o) {
  return new QRCodeSVG(url,o).toSVG()
}

export default QRCodeSVG;
export { qrSVG };
