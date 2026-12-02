// Collects everything the user attached in the chosen branch:
// pasted text and text documents (kept as text), images and PDFs (downloaded as files).
var CF = (globalThis.CF = globalThis.CF || {});

CF.uploads = (() => {
  function fileUrls(f) {
    return [
      f.document_asset && f.document_asset.url,
      f.preview_asset && f.preview_asset.url,
      f.preview_url,
      f.thumbnail_asset && f.thumbnail_asset.url,
      f.thumbnail_url,
    ].filter(Boolean);
  }

  async function collect(chain, fetchBlob) {
    const items = [];
    const failed = [];
    const seen = new Set();
    const used = new Set();
    const unique = (name) => {
      let n = CF.artifacts.safeName(name);
      const dot = n.lastIndexOf(".");
      const base = dot > 0 ? n.slice(0, dot) : n;
      const ext = dot > 0 ? n.slice(dot) : "";
      for (let k = 2; used.has(n); k++) n = `${base} (${k})${ext}`;
      used.add(n);
      return n;
    };

    for (const m of chain) {
      for (const a of m.attachments || []) {
        const key = a.id || `${a.file_name}:${a.file_size}:${(a.extracted_content || "").length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let name = a.file_name || "pasted text.txt";
        if (!/\.(txt|md|csv|json|py|js|ts|tex|html|xml|yml|yaml)$/i.test(name)) name += ".txt";
        items.push({ name: unique(name), kind: "text", text: a.extracted_content || "", mime: a.file_type || "text/plain" });
      }
      for (const f of [...(m.files_v2 || []), ...(m.files || [])]) {
        const key = f.file_uuid || f.uuid || f.file_name;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        let blob = null;
        for (const url of fileUrls(f)) {
          try {
            blob = await fetchBlob(url);
            if (blob && blob.size) break;
          } catch (_) {
            blob = null;
          }
        }
        if (blob && blob.size) items.push({ name: unique(f.file_name || "file"), kind: "binary", blob, mime: blob.type });
        else failed.push(f.file_name || key);
      }
    }
    return { items, failed };
  }

  return { collect };
})();
