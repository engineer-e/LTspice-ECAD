import { ComplexNumber } from '../core/types';

/**
 * Dense/Flat Float64Array Real Linear System Solver using LU Decomposition with Partial Pivoting.
 * Optimized for typical MNA circuit sizes (2 to 500 unknowns) with zero GC churn inside NR loops.
 */
export class RealMatrix {
  public readonly n: number;
  public readonly data: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.data = new Float64Array(n * n);
  }

  clear(): void {
    this.data.fill(0);
  }

  add(row: number, col: number, val: number): void {
    if (row < 0 || col < 0 || row >= this.n || col >= this.n) return;
    this.data[row * this.n + col] += val;
  }

  get(row: number, col: number): number {
    return this.data[row * this.n + col];
  }

  /**
   * Solves A * x = b in-place using LU with partial pivoting.
   * Returns { ok, x, singularIndex }.
   */
  solve(b: Float64Array): { ok: boolean; x: Float64Array; singularIndex: number } {
    const n = this.n;
    if (n === 0) return { ok: true, x: new Float64Array(0), singularIndex: -1 };

    // Copy A and b so caller's arrays can be inspected if needed
    const a = new Float64Array(this.data);
    const x = new Float64Array(b);

    for (let k = 0; k < n; k++) {
      // Find pivot row
      let maxVal = Math.abs(a[k * n + k]);
      let pivotRow = k;
      for (let i = k + 1; i < n; i++) {
        const v = Math.abs(a[i * n + k]);
        if (v > maxVal) {
          maxVal = v;
          pivotRow = i;
        }
      }

      if (maxVal < 1e-18) {
        return { ok: false, x, singularIndex: k };
      }

      // Swap rows k and pivotRow
      if (pivotRow !== k) {
        const rowK = k * n;
        const rowP = pivotRow * n;
        for (let j = k; j < n; j++) {
          const tmp = a[rowK + j];
          a[rowK + j] = a[rowP + j];
          a[rowP + j] = tmp;
        }
        const tmpB = x[k];
        x[k] = x[pivotRow];
        x[pivotRow] = tmpB;
      }

      const diag = a[k * n + k];
      for (let i = k + 1; i < n; i++) {
        const factor = a[i * n + k] / diag;
        if (factor === 0) continue;
        const rowI = i * n;
        const rowK = k * n;
        for (let j = k + 1; j < n; j++) {
          a[rowI + j] -= factor * a[rowK + j];
        }
        x[i] -= factor * x[k];
      }
    }

    // Back substitution
    for (let i = n - 1; i >= 0; i--) {
      let sum = x[i];
      const rowI = i * n;
      for (let j = i + 1; j < n; j++) {
        sum -= a[rowI + j] * x[j];
      }
      x[i] = sum / a[rowI + i];
    }

    return { ok: true, x, singularIndex: -1 };
  }
}

/**
 * Complex Linear System Solver Y(w) * V(w) = I(w) for AC small-signal analysis.
 */
export class ComplexMatrix {
  public readonly n: number;
  public readonly re: Float64Array;
  public readonly im: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.re = new Float64Array(n * n);
    this.im = new Float64Array(n * n);
  }

  clear(): void {
    this.re.fill(0);
    this.im.fill(0);
  }

  add(row: number, col: number, rVal: number, iVal = 0): void {
    if (row < 0 || col < 0 || row >= this.n || col >= this.n) return;
    const idx = row * this.n + col;
    this.re[idx] += rVal;
    this.im[idx] += iVal;
  }

  solve(bRe: Float64Array, bIm: Float64Array): { ok: boolean; x: ComplexNumber[]; singularIndex: number } {
    const n = this.n;
    const ar = new Float64Array(this.re);
    const ai = new Float64Array(this.im);
    const xr = new Float64Array(bRe);
    const xi = new Float64Array(bIm);

    for (let k = 0; k < n; k++) {
      let maxMag = Math.hypot(ar[k * n + k], ai[k * n + k]);
      let pivotRow = k;
      for (let i = k + 1; i < n; i++) {
        const mag = Math.hypot(ar[i * n + k], ai[i * n + k]);
        if (mag > maxMag) {
          maxMag = mag;
          pivotRow = i;
        }
      }

      if (maxMag < 1e-18) {
        return { ok: false, x: [], singularIndex: k };
      }

      if (pivotRow !== k) {
        for (let j = k; j < n; j++) {
          const ik = k * n + j;
          const ip = pivotRow * n + j;
          let tmp = ar[ik];
          ar[ik] = ar[ip];
          ar[ip] = tmp;
          tmp = ai[ik];
          ai[ik] = ai[ip];
          ai[ip] = tmp;
        }
        let tmp = xr[k];
        xr[k] = xr[pivotRow];
        xr[pivotRow] = tmp;
        tmp = xi[k];
        xi[k] = xi[pivotRow];
        xi[pivotRow] = tmp;
      }

      const dr = ar[k * n + k];
      const di = ai[k * n + k];
      const denom = dr * dr + di * di;

      for (let i = k + 1; i < n; i++) {
        const ir = ar[i * n + k];
        const ii = ai[i * n + k];
        if (ir === 0 && ii === 0) continue;
        // factor = (ir + j*ii) / (dr + j*di)
        const fr = (ir * dr + ii * di) / denom;
        const fi = (ii * dr - ir * di) / denom;

        for (let j = k + 1; j < n; j++) {
          const kr = ar[k * n + j];
          const ki = ai[k * n + j];
          ar[i * n + j] -= fr * kr - fi * ki;
          ai[i * n + j] -= fr * ki + fi * kr;
        }
        const bkr = xr[k];
        const bki = xi[k];
        xr[i] -= fr * bkr - fi * bki;
        xi[i] -= fr * bki + fi * bkr;
      }
    }

    const x: ComplexNumber[] = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let sr = xr[i];
      let si = xi[i];
      for (let j = i + 1; j < n; j++) {
        const ar_ij = ar[i * n + j];
        const ai_ij = ai[i * n + j];
        sr -= ar_ij * x[j].re - ai_ij * x[j].im;
        si -= ar_ij * x[j].im + ai_ij * x[j].re;
      }
      const dr = ar[i * n + i];
      const di = ai[i * n + i];
      const denom = dr * dr + di * di;
      x[i] = {
        re: (sr * dr + si * di) / denom,
        im: (si * dr - sr * di) / denom,
      };
    }

    return { ok: true, x, singularIndex: -1 };
  }
}
