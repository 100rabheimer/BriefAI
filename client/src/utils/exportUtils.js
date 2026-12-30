import { jsPDF } from 'jspdf';

function sanitizeFileName(name) {
  return String(name || 'document-summary')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'document-summary';
}

function stripMarkdownForPlainText(md) {
  return String(md || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildMarkdownReport(result) {
  const { title, tldr, summary, keyTakeaways = [], keywords = [], meta = {} } = result;
  const dateStr = meta.generatedAt ? new Date(meta.generatedAt).toLocaleString() : new Date().toLocaleString();

  const lines = [
    `# ${title || meta.fileName || 'Document Summary'}`,
    '',
    `> **Source:** ${meta.fileName || 'Document'}  `,
    `> **Style:** ${(meta.style || 'executive').toUpperCase()} | **Length:** ${(meta.length || 'medium').toUpperCase()} | **Generated:** ${dateStr}`,
    meta.originalWords
      ? `> **Stats:** ${meta.originalWords.toLocaleString()} words → ${meta.summaryWords?.toLocaleString() || 0} words (${meta.compressionPercent ?? 0}% shorter)`
      : '',
    '',
    '## TL;DR',
    tldr || '',
    '',
    '## Summary',
    summary || '',
    '',
    '## Key Takeaways',
    ...keyTakeaways.map((item) => `- ${item}`),
    '',
    '## Keywords & Topics',
    keywords.join(', '),
    '',
  ];

  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

export function buildPlainTextReport(result) {
  const { title, tldr, summary, keyTakeaways = [], keywords = [], meta = {} } = result;
  const dateStr = meta.generatedAt ? new Date(meta.generatedAt).toLocaleString() : new Date().toLocaleString();

  const divider = '='.repeat(60);
  const lines = [
    (title || meta.fileName || 'DOCUMENT SUMMARY').toUpperCase(),
    divider,
    `Source: ${meta.fileName || 'Document'}`,
    `Style: ${meta.style || 'executive'} | Length: ${meta.length || 'medium'} | Generated: ${dateStr}`,
  ];

  if (meta.originalWords) {
    lines.push(
      `Stats: ${meta.originalWords.toLocaleString()} words -> ${meta.summaryWords?.toLocaleString() || 0} words (${meta.compressionPercent ?? 0}% shorter)`
    );
  }

  lines.push(
    '',
    'TL;DR',
    '-'.repeat(20),
    tldr || '',
    '',
    'SUMMARY',
    '-'.repeat(20),
    stripMarkdownForPlainText(summary),
    '',
    'KEY TAKEAWAYS',
    '-'.repeat(20),
    ...keyTakeaways.map((item, idx) => `${idx + 1}. ${item}`),
    '',
    'KEYWORDS & TOPICS',
    '-'.repeat(20),
    keywords.join(', '),
    ''
  );

  return lines.join('\n');
}

export function exportAsMarkdown(result) {
  const content = buildMarkdownReport(result);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const base = sanitizeFileName(result?.meta?.fileName || result?.title);
  triggerDownload(blob, `${base}-summary.md`);
}

export function exportAsText(result) {
  const content = buildPlainTextReport(result);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const base = sanitizeFileName(result?.meta?.fileName || result?.title);
  triggerDownload(blob, `${base}-summary.txt`);
}

export function exportAsPdf(result) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed = 24) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const writeWrapped = (text, { size = 10.5, style = 'normal', color = [30, 41, 59], lineHeight = 15.5, gapAfter = 6 } = {}) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(String(text || ''), maxWidth);
    for (const line of lines) {
      ensureSpace(lineHeight);
      doc.text(line, margin, y);
      y += lineHeight;
    }
    y += gapAfter;
  };

  const { title, tldr, summary, keyTakeaways = [], keywords = [], meta = {} } = result;
  const dateStr = meta.generatedAt ? new Date(meta.generatedAt).toLocaleString() : new Date().toLocaleString();

  // Accent bar
  doc.setFillColor(79, 70, 229);
  doc.rect(0, 0, pageWidth, 8, 'F');

  // Title
  writeWrapped(title || meta.fileName || 'Document Summary', {
    size: 19,
    style: 'bold',
    color: [15, 23, 42],
    lineHeight: 24,
    gapAfter: 4,
  });

  // Meta line
  const stats = meta.originalWords
    ? ` • ${meta.originalWords.toLocaleString()} words -> ${meta.summaryWords?.toLocaleString() || 0} words (${meta.compressionPercent ?? 0}% reduced)`
    : '';
  writeWrapped(
    `Source: ${meta.fileName || 'Document'} • Style: ${meta.style || 'executive'} • ${dateStr}${stats}`,
    { size: 8.8, style: 'normal', color: [100, 116, 139], lineHeight: 13, gapAfter: 12 }
  );

  // Subtle divider
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 16;

  // TL;DR box
  if (tldr) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const tldrLines = doc.splitTextToSize(tldr, maxWidth - 24);
    const boxHeight = tldrLines.length * 14 + 28;
    ensureSpace(boxHeight + 10);

    doc.setFillColor(238, 242, 255);
    doc.roundedRect(margin, y, maxWidth, boxHeight, 6, 6, 'F');
    doc.setTextColor(67, 56, 202);
    doc.text('TL;DR', margin + 12, y + 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    let innerY = y + 32;
    for (const line of tldrLines) {
      doc.text(line, margin + 12, innerY);
      innerY += 14;
    }
    y += boxHeight + 18;
  }

  // Main Summary
  writeWrapped('Summary', {
    size: 13,
    style: 'bold',
    color: [15, 23, 42],
    lineHeight: 18,
    gapAfter: 6,
  });

  const cleanSummary = stripMarkdownForPlainText(summary);
  const paragraphs = cleanSummary.split(/\n{2,}/);
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    writeWrapped(trimmed, { size: 10, lineHeight: 14.5, gapAfter: 8 });
  }

  // Key Takeaways
  if (keyTakeaways.length > 0) {
    y += 4;
    ensureSpace(32);
    writeWrapped('Key Takeaways', {
      size: 13,
      style: 'bold',
      color: [15, 23, 42],
      lineHeight: 18,
      gapAfter: 6,
    });
    for (const item of keyTakeaways) {
      writeWrapped(`•  ${item}`, { size: 10, lineHeight: 14.5, gapAfter: 5 });
    }
  }

  // Keywords
  if (keywords.length > 0) {
    y += 6;
    ensureSpace(32);
    writeWrapped('Keywords & Topics', {
      size: 13,
      style: 'bold',
      color: [15, 23, 42],
      lineHeight: 18,
      gapAfter: 6,
    });
    writeWrapped(keywords.join('   •   '), {
      size: 9.5,
      color: [67, 56, 202],
      lineHeight: 14,
      gapAfter: 6,
    });
  }

  // Page footers
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Generated by BriefAI Document Summarizer  •  Page ${i} of ${pageCount}`,
      pageWidth / 2,
      pageHeight - 24,
      { align: 'center' }
    );
  }

  const base = sanitizeFileName(result?.meta?.fileName || result?.title);
  doc.save(`${base}-summary.pdf`);
}
