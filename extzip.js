// Builds the extension download with this site's address inside, so it connects by itself.
import { readFileSync, readdirSync } from "node:fs";
import { crc32 } from "node:zlib";

export function extensionZip(siteUrl, dir = "extension") {
  const site = new URL(siteUrl);
  const files = readdirSync(dir).map((name) => {
    let data = readFileSync(`${dir}/${name}`);
    if (name === "manifest.json") {
      const manifest = JSON.parse(data);
      manifest.content_scripts.push({ matches: [`${site.protocol}//${site.hostname}/*`], js: ["source.js"], run_at: "document_idle" });
      data = Buffer.from(JSON.stringify(manifest, null, 2));
    }
    return { name: Buffer.from(name), data };
  });
  // A plain, uncompressed zip: these are a few small text files.
  const local = [], central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const head = Buffer.alloc(30), entry = Buffer.alloc(46), sum = crc32(data);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(33, 12);
    head.writeUInt32LE(sum, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(33, 14);
    entry.writeUInt32LE(sum, 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    local.push(head, name, data);
    central.push(entry, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}
