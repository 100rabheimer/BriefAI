import React from 'react';

/**
 * Replace common private-use / square-box PDF bullet glyphs with clean bullets.
 */
export function normalizePdfBullets(text) {
  return String(text || '')
    .replace(/[\uF0B7\uF0A7\uF0D8\uF0FC\uF076\u25A0\u25A1\u25AA\u25AB\u25CF\u25CB\u25E6\u2023\u2043\uFFFD]/g, '•')
    .replace(/^([ \t]*)•[ \t]*/gm, '$1• ');
}

/**
 * Render inline backtick spans (`code`) as styled <code> elements.
 */
export function renderInlineCode(text) {
  const cleaned = normalizePdfBullets(text);
  const parts = cleaned.split(/(`[^`\n]+`)/g);
  return parts.map((part, idx) => {
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="ui-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Render document text with PDF bullet cleanup, inline code, and optional
 * highlight ONLY when the backend provides numeric start/end character positions.
 */
export function renderDocumentText(text, activeSpan = null) {
  const cleaned = normalizePdfBullets(text);
  if (
    activeSpan &&
    typeof activeSpan.start === 'number' &&
    typeof activeSpan.end === 'number' &&
    activeSpan.start >= 0 &&
    activeSpan.end > activeSpan.start &&
    activeSpan.end <= cleaned.length
  ) {
    const before = cleaned.slice(0, activeSpan.start);
    const match = cleaned.slice(activeSpan.start, activeSpan.end);
    const after = cleaned.slice(activeSpan.end);
    return (
      <>
        {renderInlineCode(before)}
        <mark className="ui-highlight">{renderInlineCode(match)}</mark>
        {renderInlineCode(after)}
      </>
    );
  }
  return renderInlineCode(cleaned);
}
