// Image review tool: click through the screenshots in a folder under
// design/, write notes, and drop numbered markers on them. Everything is
// saved to a review.json beside the images, so it can be read back and
// actioned.
//
//   node design/review-tool/server.js        → http://localhost:3310
//
// No dependencies. Local only.

const http = require('http');
const fs = require('fs');
const path = require('path');

const DESIGN = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3310;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
// _archive holds earlier, already-actioned sets: kept on disk, out of the menu
const SKIP = new Set(['review-tool', 'node_modules', '_archive']);

// A folder named by its path under design/ ('.' is design/ itself), or null
function folderPath(name) {
  const p = path.resolve(DESIGN, name || '.');
  if (p !== DESIGN && !p.startsWith(DESIGN + path.sep)) return null;
  try {
    return fs.statSync(p).isDirectory() ? p : null;
  } catch {
    return null;
  }
}

const imagesIn = (p) => fs.readdirSync(p)
  .filter(f => IMAGE.test(f) && !f.startsWith('.'))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

function readReview(p) {
  try {
    const review = JSON.parse(fs.readFileSync(path.join(p, 'review.json'), 'utf8'));
    return review && typeof review.images === 'object' ? review : { images: {} };
  } catch {
    return { images: {} };
  }
}

// Every folder under design/ that holds images, newest first
function folders(p = DESIGN, rel = '.', out = []) {
  const files = imagesIn(p);
  const count = files.length;
  if (count > 0) {
    const review = readReview(p);
    const reviewed = Object.values(review.images).filter(i => (i.note || '').trim() || (i.markers || []).length).length;
    // Newest by its newest image, so the latest batch of screenshots opens first
    const mtime = Math.max(...files.map(f => fs.statSync(path.join(p, f)).mtimeMs));
    out.push({ name: rel, count, reviewed, mtime });
  }
  for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
    folders(path.join(p, entry.name), rel === '.' ? entry.name : `${rel}/${entry.name}`, out);
  }
  return out;
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 5e6) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (url.pathname === '/api/folders') {
      return json(res, 200, folders().sort((a, b) => b.mtime - a.mtime));
    }

    const dir = folderPath(url.searchParams.get('dir'));
    if (url.pathname === '/api/review') {
      if (!dir) return json(res, 404, { error: 'No such folder' });
      if (req.method === 'GET') {
        return json(res, 200, { images: imagesIn(dir), review: readReview(dir) });
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const review = JSON.parse(await readBody(req));
        if (!review || typeof review.images !== 'object') return json(res, 400, { error: 'Not a review' });
        review.updated = new Date().toISOString();
        const file = path.join(dir, 'review.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify(review, null, 2) + '\n');
        fs.renameSync(file + '.tmp', file);
        return json(res, 200, { ok: true, updated: review.updated });
      }
    }
    if (url.pathname === '/img') {
      const file = url.searchParams.get('file') || '';
      if (!dir || file !== path.basename(file) || !IMAGE.test(file)) return json(res, 404, { error: 'No such image' });
      const p = path.join(dir, file);
      if (!fs.existsSync(p)) return json(res, 404, { error: 'No such image' });
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()], 'Cache-Control': 'no-store' });
      return fs.createReadStream(p).pipe(res);
    }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    json(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Image review: http://localhost:${PORT}`);
});
