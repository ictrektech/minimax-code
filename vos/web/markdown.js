/**
 * A small Markdown renderer for the answer body.
 *
 * The desktop client renders its answers with marked. This page cannot load
 * marked: the web client is plain static ESM with no build step and no
 * package manager, and the runtime image keeps its dependencies out of the
 * browser. So the subset an assistant answer actually uses is rendered here
 * instead: headings, lists, tables, quotes, code, emphasis and links.
 *
 * Every character is HTML-escaped before a single Markdown rule runs, so an
 * answer can never inject markup into the page. The only tags in the result
 * are the ones this file emits, and a link or an image is dropped unless its
 * target is an ordinary web address.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/* Placeholders keep a code block or a code span out of the inline rules. */
const CODE_TOKEN = '\u0000mc-code-';
const SPAN_TOKEN = '\u0000mc-span-';

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/**
 * Keep only the targets that cannot execute script. The value arrives
 * already escaped, so the protocol check decodes the ampersands first.
 */
function safeTarget(url) {
  const probe = url.replace(/&amp;/g, '&');
  if (/^(https?:|mailto:|#|\.{0,2}\/)/i.test(probe)) return url;
  return '';
}

/** Split a Markdown table row into its cells. */
function splitRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

/** A table separator is a row whose every cell is a dash. */
function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

function codeBlockHtml(block) {
  const lang = block.lang ? ' data-lang="' + escapeHtml(block.lang) + '"' : '';
  const code = escapeHtml(block.code.replace(/\n$/, ''));
  return '<pre class="md-code"' + lang + '><code>' + code + '</code></pre>';
}

/**
 * The inline rules. The text is escaped first, so nothing a model writes can
 * become markup, and the code spans are lifted out before the emphasis rules
 * run so that a star inside a span stays a star.
 */
function renderInline(text, codeBlocks) {
  let out = escapeHtml(text);

  const spans = [];
  out = out.replace(/`([^`\n]+)`/g, (_, code) => {
    spans.push(code);
    return SPAN_TOKEN + (spans.length - 1) + '\u0000';
  });

  out = out.replace(/!\[([^\]]*)\]\(([^()\s]+)(\s+&quot;[^&quot;]*&quot;)?\)/g, (match, alt, src) => {
    const target = safeTarget(src);
    if (!target) return match;
    return '<img class="md-img" src="' + target + '" alt="' + alt + '" loading="lazy" />';
  });

  out = out.replace(/\[([^\]]+)\]\(([^()\s]+)(\s+&quot;[^&quot;]*&quot;)?\)/g, (match, label, href) => {
    const target = safeTarget(href);
    if (!target) return match;
    return '<a href="' + target + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  });

  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  out = out.replace(
    new RegExp(SPAN_TOKEN + '(\\d+)\u0000', 'g'),
    (_, index) => '<code class="md-inline-code">' + spans[Number(index)] + '</code>',
  );
  out = out.replace(
    new RegExp(CODE_TOKEN + '(\\d+)\u0000', 'g'),
    (_, index) => codeBlockHtml(codeBlocks[Number(index)]),
  );

  /* A soft break stays a break: the answer read as one long line before. */
  return out.replace(/\n/g, '<br />\n');
}

/** Render a list, nesting the items that are indented under another one. */
function renderList(items, codeBlocks) {
  const html = [];
  let index = 0;
  while (index < items.length) {
    const ordered = /\d/.test(items[index].marker);
    const tag = ordered ? 'ol' : 'ul';
    html.push('<' + tag + '>');
    while (
      index < items.length &&
      items[index].indent === items[index].indent &&
      /\d/.test(items[index].marker) === ordered
    ) {
      html.push('<li>' + renderInline(items[index].text, codeBlocks));
      index += 1;
      if (index < items.length && items[index].indent > items[index - 1].indent) {
        const nested = [];
        while (index < items.length && items[index].indent > items[index - 1].indent) {
          nested.push(items[index]);
          index += 1;
        }
        html.push(renderList(nested, codeBlocks));
      }
      html.push('</li>');
    }
    html.push('</' + tag + '>');
  }
  return html.join('');
}

/**
 * Render a Markdown answer as HTML.
 *
 * @param {string} source the answer text, possibly still incomplete
 * @returns {string} the HTML for the answer body
 */
export function renderMarkdown(source) {
  const text = String(source ?? '');
  if (!text.trim()) return '';

  const codeBlocks = [];
  const body = text.replace(/```([^\n`]*)\n([\s\S]*?)(?:```[^\n`]*\n?|$)/g, (_, lang, code) => {
    codeBlocks.push({ lang: String(lang).trim(), code: String(code) });
    return '\n' + CODE_TOKEN + (codeBlocks.length - 1) + '\u0000\n';
  });

  const lines = body.split('\n');
  const html = [];
  let paragraph = [];
  let index = 0;

  const flush = () => {
    if (!paragraph.length) return;
    html.push('<p>' + renderInline(paragraph.join('\n'), codeBlocks) + '</p>');
    paragraph = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      flush();
      index += 1;
      continue;
    }

    const codeMatch = trimmed.match(new RegExp('^' + CODE_TOKEN + '(\\d+)\u0000$'));
    if (codeMatch) {
      flush();
      html.push(codeBlockHtml(codeBlocks[Number(codeMatch[1])]));
      index += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      html.push('<h' + level + '>' + renderInline(heading[2], codeBlocks) + '</h' + level + '>');
      index += 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) {
      flush();
      html.push('<hr />');
      index += 1;
      continue;
    }

    if (/^>/.test(trimmed)) {
      flush();
      const quoted = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) {
        quoted.push(lines[index].replace(/^\s*>\s?/, ''));
        index += 1;
      }
      html.push('<blockquote>' + renderMarkdown(quoted.join('\n')) + '</blockquote>');
      continue;
    }

    if (trimmed.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      flush();
      const header = splitRow(trimmed);
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      const head = header.map((cell) => '<th>' + renderInline(cell, codeBlocks) + '</th>').join('');
      const bodyRows = rows
        .map((row) => '<tr>' + row.map((cell) => '<td>' + renderInline(cell, codeBlocks) + '</td>').join('') + '</tr>')
        .join('');
      html.push(
        '<div class="md-table-wrap"><table class="md-table"><thead><tr>' +
          head +
          '</tr></thead><tbody>' +
          bodyRows +
          '</tbody></table></div>',
      );
      continue;
    }

    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      const items = [];
      while (index < lines.length) {
        const item = lines[index].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (item) {
          items.push({
            indent: item[1].replace(/\t/g, '    ').length,
            marker: item[2],
            text: item[3],
          });
          index += 1;
          continue;
        }
        /* A continuation line belongs to the item above it. */
        if (items.length && /^\s+\S/.test(lines[index])) {
          items[items.length - 1].text += '\n' + lines[index].trim();
          index += 1;
          continue;
        }
        break;
      }
      html.push(renderList(items, codeBlocks));
      continue;
    }

    paragraph.push(line);
    index += 1;
  }

  flush();
  return html.join('');
}
