// An R2 bucket in memory, with the few methods backups use.
export function bucket() {
  const files = new Map();
  return {
    files,
    async put(key, body, { customMetadata } = {}) {
      files.set(key, { body: new Uint8Array(body), customMetadata, uploaded: new Date() });
    },
    async head(key) {
      return files.get(key) || null;
    },
    async get(key) {
      const file = files.get(key);
      return file ? { body: new Blob([file.body]).stream() } : null;
    },
    // Two at a time, as R2 pages a long list.
    async list({ prefix, cursor }) {
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix)).sort(),
        start = Number(cursor || 0),
        page = keys.slice(start, start + 2);
      return {
        objects: page.map((key) => {
          const { body, customMetadata, uploaded } = files.get(key);
          return { key, size: body.length, customMetadata, uploaded };
        }),
        truncated: start + 2 < keys.length,
        cursor: String(start + 2),
      };
    },
    async delete(keys) {
      for (const key of [keys].flat()) files.delete(key);
    },
  };
}
