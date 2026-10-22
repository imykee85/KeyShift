// A tiny text-only PDF writer (Helvetica, A4, automatic pages). No dependency: the export runs on our server and must stay small and auditable.
const esc = (s: string) => s.replace(/[\\()]/g, (c) => "\\" + c).replace(/[^\x20-\x7e]/g, "?");

export interface PdfLine { text: string; size?: number; bold?: boolean; gap?: number }

export function pdf(lines: PdfLine[], footer: string): Uint8Array {
  const W = 595, H = 842, M = 50, pages: string[] = [];
  let ops: string[] = [], y = H - M;
  const flush = () => { ops.push(`BT /F1 8 Tf ${M} 30 Td (${esc(footer)}) Tj ET`); pages.push(ops.join("\n")); ops = []; y = H - M; };
  const wrap = (t: string, size: number) => {
    const max = Math.floor((W - 2 * M) / (size * 0.5)), out: string[] = [];
    for (const para of t.split("\n")) { let cur = ""; for (const w of para.split(" ")) { if ((cur + " " + w).trim().length > max) { if (cur) out.push(cur); cur = w; } else cur = (cur + " " + w).trim(); } out.push(cur); }
    return out;
  };
  for (const l of lines) {
    const size = l.size ?? 10;
    y -= l.gap ?? 0;
    for (const row of wrap(l.text, size)) {
      if (y < M + 20) flush();
      ops.push(`BT /${l.bold ? "F2" : "F1"} ${size} Tf ${M} ${y} Td (${esc(row)}) Tj ET`);
      y -= size * 1.45;
    }
  }
  flush();
  const objs: string[] = [];
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  pages.forEach((content, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  });
  let out = "%PDF-1.4\n"; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
