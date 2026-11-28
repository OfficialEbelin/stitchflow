// Printable measurement sheet for the tailor (A4, jsPDF).
import { MEASURES, fmtIn, fmtCm, garmentValue, GIRTH_KEYS, fitLabel } from "./garments.js";

const CONF_RGB = { high: [46, 125, 79], medium: [201, 140, 18], low: [196, 64, 47] };
const CONF_TXT = { high: "High", medium: "Check", low: "Verify" };

export function buildPdf({ jsPDF, profile, garment, fit, rows, flags, images, engine, quality }) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210, M = 14;
  let y = 0;

  // header band
  doc.setFillColor(28, 33, 44);
  doc.rect(0, 0, W, 30, "F");
  doc.setTextColor(242, 194, 48);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("Stitchflow", M, 13);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("Body measurement sheet  ·  measured by phone scan, no tape", M, 20);
  doc.text(new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }), W - M, 13, { align: "right" });
  doc.text("Engine " + engine, W - M, 20, { align: "right" });
  y = 38;

  // customer block
  doc.setTextColor(28, 33, 44);
  const info = [
    ["Customer", profile.name || "—"],
    ["Garment", garment.name],
    ["Fit chosen", `${fitLabel(fit)} (${Math.round(fit * 100)}%)`],
    ["Height", `${fmtIn(profile.heightCm)}  /  ${fmtCm(profile.heightCm)}`],
    ["Body", `${profile.sex === "female" ? "Female" : profile.sex === "male" ? "Male" : "—"}${profile.weightKg ? "  ·  " + profile.weightKg + " kg" : ""}  ·  clothing: ${profile.clothing}`],
  ];
  doc.setFontSize(9.5);
  info.forEach(([k, v], i) => {
    const col = i < 3 ? 0 : 1, row = i < 3 ? i : i - 3;
    const x = M + col * 92;
    doc.setFont("helvetica", "bold"); doc.text(k, x, y + row * 6);
    doc.setFont("helvetica", "normal"); doc.text(String(v), x + 24, y + row * 6);
  });
  y += 20;
  if (quality && quality !== "good") {
    const poor = quality === "poor";
    doc.setFillColor(...(poor ? [196, 64, 47] : [201, 140, 18]));
    doc.rect(M, y - 4.5, W - 2 * M, 7, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    doc.text(poor ? "SCAN QUALITY: POOR. Do not cut from these values; ask the customer to rescan." : "SCAN QUALITY: FAIR. Check the values marked Check or Verify before cutting.", M + 2, y);
    doc.setTextColor(28, 33, 44); doc.setFont("helvetica", "normal");
    y += 8;
  }
  y += 2;

  // images: each fits a 56 x 64 mm box
  const boxW = 56, imgH = 64;
  images.forEach((im, i) => {
    if (!im) return;
    const k = Math.min(boxW / im.w, imgH / im.h);
    const w = im.w * k, h = im.h * k;
    doc.addImage(im.url, "JPEG", M + i * (boxW + 4) + (boxW - w) / 2, y + (imgH - h) / 2, w, h);
  });
  // legend beside images
  const lx = M + 2 * (boxW + 4) + 4;
  doc.setFontSize(9);
  doc.setFont("helvetica", "bold"); doc.text("How to read this sheet", lx, y + 4);
  doc.setFont("helvetica", "normal");
  const legend = [
    "Body = measured on the body.",
    "Garment = body + ease for the chosen fit.",
    "Lengths have no ease added.",
    "Confidence:",
  ];
  legend.forEach((t, i) => doc.text(t, lx, y + 10 + i * 5));
  [["high", "High (about ±1 cm)"], ["medium", "Check (about ±2 cm)"], ["low", "Verify (±3 cm or more)"]].forEach(([c, t], i) => {
    doc.setFillColor(...CONF_RGB[c]);
    doc.circle(lx + 2, y + 29 + i * 5 - 1, 1.3, "F");
    doc.text(t, lx + 6, y + 29 + i * 5);
  });
  y += imgH + 8;

  // table
  const cols = [M, M + 70, M + 98, M + 130, M + 154];
  const header = () => {
    doc.setFillColor(242, 194, 48);
    doc.rect(M, y - 4.5, W - 2 * M, 7, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.text("Measurement", cols[0] + 2, y);
    doc.text("Body", cols[1], y);
    doc.text("Garment (cut)", cols[2], y);
    doc.text("cm (body)", cols[3], y);
    doc.text("Confidence", cols[4], y);
    y += 6;
  };
  header();
  doc.setFont("helvetica", "normal");
  rows.forEach((r, i) => {
    if (y > 280) { doc.addPage(); y = 18; header(); doc.setFont("helvetica", "normal"); }
    if (i % 2) { doc.setFillColor(244, 245, 247); doc.rect(M, y - 4.2, W - 2 * M, 6, "F"); }
    const meta = MEASURES[r.key];
    doc.setFontSize(9);
    doc.setTextColor(28, 33, 44);
    doc.text(meta.label + (r.edited ? " *" : ""), cols[0] + 2, y);
    if (meta.alias && meta.alias !== meta.label) {
      const lw = doc.getTextWidth(meta.label + (r.edited ? " *" : ""));
      doc.setTextColor(110, 116, 128); doc.setFontSize(7);
      const alias = doc.splitTextToSize(meta.alias, cols[1] - cols[0] - lw - 6)[0] || "";
      doc.text(alias, cols[0] + 4 + lw, y);
      doc.setFontSize(9); doc.setTextColor(28, 33, 44);
    }
    doc.text(fmtIn(r.cm), cols[1], y);
    const g = GIRTH_KEYS.has(r.key) && garment.ease[r.key] ? fmtIn(garmentValue(garment, r.key, r.cm, fit)) : "—";
    doc.text(g, cols[2], y);
    doc.text(fmtCm(r.cm).replace(" cm", ""), cols[3], y);
    doc.setFillColor(...CONF_RGB[r.edited ? "high" : r.conf]);
    doc.circle(cols[4] + 1.5, y - 1.1, 1.3, "F");
    doc.text(r.edited ? "Edited" : CONF_TXT[r.conf], cols[4] + 5, y);
    y += 6;
  });

  // notes
  y += 4;
  if (y > 255) { doc.addPage(); y = 18; }
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
  doc.text("Notes for the tailor", M, y); y += 5;
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
  const notes = [
    garment.note,
    ...flags.map((f) => f.text),
    "Values marked * were edited by hand by the customer.",
    "Before cutting fitted garments, confirm amber and red values against a garment that fits the customer well.",
  ].filter(Boolean);
  for (const n of notes) {
    const lines = doc.splitTextToSize("• " + n, W - 2 * M);
    if (y + lines.length * 4 > 290) { doc.addPage(); y = 18; }
    doc.text(lines, M, y);
    y += lines.length * 4 + 1;
  }
  return doc;
}

export function textSummary({ profile, garment, fit, rows }) {
  const out = [`Stitchflow measurements: ${garment.name}`, `Customer: ${profile.name || "-"}  |  Height ${fmtIn(profile.heightCm)} (${fmtCm(profile.heightCm)})  |  Fit: ${fitLabel(fit)}`, ""];
  for (const r of rows) {
    const meta = MEASURES[r.key];
    const g = GIRTH_KEYS.has(r.key) && garment.ease[r.key] ? `  →  cut ${fmtIn(garmentValue(garment, r.key, r.cm, fit))}` : "";
    const flag = r.edited ? "" : r.conf === "low" ? "  (verify)" : r.conf === "medium" ? "  (check)" : "";
    out.push(`${meta.alias || meta.label}: ${fmtIn(r.cm)} (${fmtCm(r.cm)})${g}${flag}`);
  }
  return out.join("\n");
}
