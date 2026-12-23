// Prepare an uploaded image the way unlimited_svg.prepare_image does:
//   EXIF transpose -> flatten alpha on white -> proportional BICUBIC resize
//   -> center on a 2048x2048 canvas filled with rgb(127, 127, 127).
//
// The mmproj position table is fixed for 2048x2048. A plain canvas drawImage
// uses a browser-defined resampling kernel and visibly changes thin lines, so
// the resize below is a separable cubic convolution with Pillow's parameters
// (a = -0.5, support 2, support scaled by max(1, in/out) when downscaling).

import { t } from '../shared/i18n'

const TARGET = 2048
const PAD_COLOR = 127
// Pillow's 8bpc resampler quantizes the normalized weights to 22-bit fixed
// point and rounds the accumulator with a 1 << 21 bias before shifting.
const PRECISION_BITS = 22
const PRECISION_SCALE = 1 << PRECISION_BITS
const ROUND_BIAS = 1 << (PRECISION_BITS - 1)

function clip8(value: number): number {
  const v = Math.floor(value / PRECISION_SCALE)
  return v < 0 ? 0 : v > 255 ? 255 : v
}

function bicubic(x: number): number {
  const a = Math.abs(x)
  if (a < 1.0) return 1.5 * a * a * a - 2.5 * a * a + 1.0
  if (a < 2.0) return -0.5 * a * a * a + 2.5 * a * a - 4.0 * a + 2.0
  return 0.0
}

function buildWeights(inSize: number, outSize: number): Array<{ idx: Int32Array; w: Int32Array }> {
  const scale = inSize / outSize
  const filterScale = Math.max(1.0, scale)
  const support = 2.0 * filterScale
  const out = new Array(outSize)
  for (let o = 0; o < outSize; o++) {
    const center = (o + 0.5) * scale
    let xmin = Math.floor(center - support + 0.5)
    let xmax = Math.floor(center + support + 0.5)
    if (xmin < 0) xmin = 0
    if (xmax > inSize) xmax = inSize
    const idx = []
    const weights = []
    let total = 0
    for (let x = xmin; x < xmax; x++) {
      const w = bicubic((x - center + 0.5) / filterScale)
      if (w !== 0) {
        idx.push(x)
        weights.push(w)
        total += w
      }
    }
    if (total !== 0) {
      for (let k = 0; k < weights.length; k++) weights[k] /= total
    }
    // normalize_coeffs_8bpc: positive and negative weights round with the
    // opposite half-step, then truncate to a signed integer.
    const fixed = weights.map((w) => (
      w < 0
        ? Math.trunc(-0.5 + w * PRECISION_SCALE)
        : Math.trunc(0.5 + w * PRECISION_SCALE)
    ))
    out[o] = { idx: Int32Array.from(idx), w: Int32Array.from(fixed) }
  }
  return out
}

function bicubicResize(src: Uint8ClampedArray, sw: number, sh: number, tw: number, th: number): Uint8ClampedArray {
  const xWeights = buildWeights(sw, tw)
  // Pillow's 8bpc path writes each pass to an 8-bit image, so the horizontal
  // result is rounded to bytes before the vertical pass reads it.
  const tmp = new Uint8ClampedArray(tw * sh * 4)

  // Horizontal pass: source rows -> tw-wide 8-bit buffer.
  for (let y = 0; y < sh; y++) {
    const rowBase = y * sw * 4
    for (let ox = 0; ox < tw; ox++) {
      const { idx, w } = xWeights[ox]
      let r = ROUND_BIAS
      let g = ROUND_BIAS
      let b = ROUND_BIAS
      let a = ROUND_BIAS
      for (let k = 0; k < idx.length; k++) {
        const p = rowBase + idx[k] * 4
        const ww = w[k]
        r += src[p] * ww
        g += src[p + 1] * ww
        b += src[p + 2] * ww
        a += src[p + 3] * ww
      }
      const o = (y * tw + ox) * 4
      tmp[o] = clip8(r)
      tmp[o + 1] = clip8(g)
      tmp[o + 2] = clip8(b)
      tmp[o + 3] = clip8(a)
    }
  }

  const yWeights = buildWeights(sh, th)
  const out = new Uint8ClampedArray(tw * th * 4)

  // Vertical pass: 8-bit buffer -> tw x th RGBA bytes.
  for (let oy = 0; oy < th; oy++) {
    const { idx, w } = yWeights[oy]
    const outRow = oy * tw * 4
    for (let ox = 0; ox < tw; ox++) {
      let r = ROUND_BIAS
      let g = ROUND_BIAS
      let b = ROUND_BIAS
      let a = ROUND_BIAS
      for (let k = 0; k < idx.length; k++) {
        const p = (idx[k] * tw + ox) * 4
        const ww = w[k]
        r += tmp[p] * ww
        g += tmp[p + 1] * ww
        b += tmp[p + 2] * ww
        a += tmp[p + 3] * ww
      }
      const o = outRow + ox * 4
      out[o] = clip8(r)
      out[o + 1] = clip8(g)
      out[o + 2] = clip8(b)
      out[o + 3] = clip8(a)
    }
  }
  return out
}

/**
 * @param {File} file
 * @param {number} size
 * @returns {Promise<{dataUrl: string, width: number, height: number,
 *   sourceWidth: number, sourceHeight: number}>}
 */
export async function prepareImage(file: File, size = TARGET): Promise<{ dataUrl: string; width: number; height: number; sourceWidth: number; sourceHeight: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const sw = bitmap.width
    const sh = bitmap.height
    if (!sw || !sh) throw new Error(t('图片没有有效像素', 'Image has no valid pixels'))

    // White canvas first: drawing an image with alpha over it is the same as
    // PIL's flatten_alpha (transparent pixels become white).
    const sourceCanvas = document.createElement('canvas')
    sourceCanvas.width = sw
    sourceCanvas.height = sh
    const sctx = sourceCanvas.getContext('2d', { willReadFrequently: true })!
    if (!sctx) throw new Error(t('浏览器不支持 2D canvas', 'Browser does not support 2D canvas'))
    sctx.fillStyle = '#ffffff'
    sctx.fillRect(0, 0, sw, sh)
    sctx.drawImage(bitmap, 0, 0)
    const source = sctx.getImageData(0, 0, sw, sh)

    const scale = Math.min(size / sw, size / sh)
    const tw = Math.max(1, Math.min(size, Math.round(sw * scale)))
    const th = Math.max(1, Math.min(size, Math.round(sh * scale)))

    const pixels = tw === sw && th === sh
      ? new Uint8ClampedArray(source.data)
      : bicubicResize(source.data, sw, sh, tw, th)

    const outCanvas = document.createElement('canvas')
    outCanvas.width = size
    outCanvas.height = size
    const octx = outCanvas.getContext('2d')!
    if (!octx) throw new Error(t('浏览器不支持 2D canvas', 'Browser does not support 2D canvas'))
    octx.fillStyle = `rgb(${PAD_COLOR}, ${PAD_COLOR}, ${PAD_COLOR})`
    octx.fillRect(0, 0, size, size)
    // createImageData avoids TS 7's stricter ArrayBufferLike vs ImageDataArray
    // overload; the pixel values are identical to `new ImageData(pixels, tw, th)`.
    const resized = octx.createImageData(tw, th)
    resized.data.set(pixels)
    octx.putImageData(resized, Math.floor((size - tw) / 2), Math.floor((size - th) / 2))

    return {
      dataUrl: outCanvas.toDataURL('image/png'),
      width: tw,
      height: th,
      sourceWidth: sw,
      sourceHeight: sh,
    }
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close()
  }
}
