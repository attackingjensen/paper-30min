export function registerHighlights(groups: Record<string, Range[]>) {
  const entries = Object.entries(groups);
  for (const [name, ranges] of entries) {
    if (!ranges.length) continue;
    let highlight = CSS.highlights.get(name);
    if (!highlight) {
      highlight = new Highlight();
      CSS.highlights.set(name, highlight);
    }
    for (const range of ranges) highlight.add(range);
  }
  return () => {
    for (const [name, ranges] of entries) {
      const highlight = CSS.highlights.get(name);
      if (!highlight) continue;
      for (const range of ranges) highlight.delete(range);
      if (!highlight.size) CSS.highlights.delete(name);
    }
  };
}
