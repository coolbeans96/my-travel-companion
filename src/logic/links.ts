export interface TextPart {
  text: string;
  /** Set when this part is a web link. */
  url?: string;
}

/** Splits text into plain parts and web links (https://…, http://… or www.…). */
export function splitLinks(text: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(/(?<![A-Za-z0-9_@/.])(?:https?:\/\/|www\.)[^\s<>"“”「」、。（）]+/gi)) {
    let link = m[0];
    // Punctuation after a link belongs to the sentence, as does a bracket that was opened before it.
    for (;;) {
      const cut = link.replace(/[.,;:!?'’*\]]+$/, '');
      const next = cut.endsWith(')') && cut.split(')').length > cut.split('(').length ? cut.slice(0, -1) : cut;
      if (next === link) break;
      link = next;
    }
    const url = /^www\./i.test(link) ? 'https://' + link : link;
    if (!/^https?:\/\/[^/?#]+\.[^/?#.]+/i.test(url)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: link, url });
    at = m.index + link.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
