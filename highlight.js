// Runs only after an explicit selection action. Register in the page world so
// Chromium paints the Highlight's DOM ranges as well as exposing the registry.
export function selectionHighlight(op, id, expectedText) {
  const key = '__mesmReaderSelectionHighlightV1';
  const old = globalThis[key];
  if (op === 'capture') {
    old?.clear();
    if (!globalThis.CSS?.highlights || !globalThis.Highlight) return false;
    const selection = getSelection();
    const normalize = text => text.replace(/\s+/g, ' ').trim();
    if (!selection?.rangeCount || normalize(selection.toString()) !== normalize(expectedText)) return false;
    const ranges = Array.from({length: selection.rangeCount}, (_, i) => selection.getRangeAt(i).cloneRange());
    if (ranges.every(range => range.collapsed)) return false;
    // Match character positions, not word searches: repeated words and ranges
    // crossing links/bold text must point to the exact selected occurrence.
    const characters = [];
    for (const range of ranges) {
      const root = range.commonAncestorContainer;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = root.nodeType === Node.TEXT_NODE ? [root] : [];
      if (!nodes.length) for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
      for (const node of nodes) {
        if (!range.intersectsNode(node) || node.parentElement?.closest('script,style,noscript,template')) continue;
        let visible = true;
        for (let element = node.parentElement; element; element = element.parentElement) {
          const css = getComputedStyle(element);
          if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse') {visible = false; break;}
        }
        if (!visible) continue;
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.length;
        for (let offset = start; offset < end; offset++) if (!/\s/.test(node.data[offset])) characters.push({node, offset, char: node.data[offset]});
      }
    }
    if (characters.map(c => c.char).join('') !== expectedText.replace(/\s/g, '')) return false;
    const words = []; let cursor = 0;
    for (const match of expectedText.matchAll(/\S+/g)) {
      const first = characters[cursor], last = characters[cursor + match[0].length - 1];
      const range = document.createRange(); range.setStart(first.node, first.offset); range.setEnd(last.node, last.offset + 1);
      words.push(range); cursor += match[0].length;
    }
    const name = 'mesm-reader-' + id;
    let shown = false;
    globalThis[key] = {
      id,
      show() {
        if (shown) return;
        if (!ranges.some(range => range.startContainer.isConnected && range.endContainer.isConnected)) return;
        CSS.highlights.set(name, new Highlight());
        shown = true;
        // Replace the opaque native selection only if the user has not selected something else.
        const current = getSelection();
        if (current?.rangeCount === ranges.length && ranges.every((r, i) => {
          const s = current.getRangeAt(i);
          return r.startContainer === s.startContainer && r.startOffset === s.startOffset &&
            r.endContainer === s.endContainer && r.endOffset === s.endOffset;
        })) current.removeAllRanges();
      },
      word(index) {
        this.show();
        const range = words[index];
        if (range && !range.collapsed && range.startContainer.isConnected && range.endContainer.isConnected) CSS.highlights.set(name, new Highlight(range));
      },
      clear() {
        CSS.highlights.delete(name);
        if (globalThis[key]?.id === id) delete globalThis[key];
      }
    };
    return true;
  }
  if (old?.id !== id) return false;
  if (op === 'show') old.show();
  else if (op === 'word') old.word(expectedText);
  else if (op === 'clear') old.clear();
  return true;
}
