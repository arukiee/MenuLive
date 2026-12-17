import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { invalid } from './accounts.js';

const types = {
  png: data => data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
  jpeg: data => data.subarray(0, 3).toString('hex') === 'ffd8ff',
  webp: data => data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
};
const prefix = '/api/images/';

// Check the bytes, decode only raster images, strip metadata and bound the size.
async function decode(value, width) {
  const message = 'Choose a PNG, JPEG or WebP up to 2 MB and 16 megapixels.';
  const match = typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) invalid(message);
  const [, type, encoded] = match;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > 2 * 1024 * 1024 || !types[type](bytes) || bytes.toString('base64') !== encoded) invalid(message);
  try {
    return await sharp(bytes, { limitInputPixels: 16_777_216 })
      .rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 }).toBuffer();
  } catch {
    invalid(message);
  }
}

// New files are staged until validation passes. Drop replaced files only after
// a successful menu write so a failed save cannot break the public menu.
export function pendingImages(collection) {
  const uploads = [], obsolete = [];
  async function replace(value, previous = '', width = 1000) {
    if (value === undefined || value === previous) return previous;
    if (previous.startsWith(prefix)) obsolete.push(previous.slice(prefix.length));
    if (value === '') return '';
    const image = { _id: randomBytes(16).toString('hex'), data: await decode(value, width) };
    uploads.push(image);
    return prefix + image._id;
  }
  async function store() {
    if (uploads.length) await collection.insertMany(uploads);
  }
  async function clean(saved) {
    const ids = saved ? obsolete : uploads.map(item => item._id);
    if (ids.length) await collection.deleteMany({ _id: { $in: ids } });
  }
  return { replace, store, clean };
}
