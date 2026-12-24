// A blog post's body is stored as sections ({ heading, paragraphs }) but written
// as plain text: a line starting "## " is a heading, and a blank line starts a new
// paragraph.

export function bodyToText(body = []) {
  return body
    .flatMap((s) => [s.heading && `## ${s.heading}`, ...(s.paragraphs || [])])
    .filter(Boolean)
    .join("\n\n");
}

export function textToBody(text) {
  const sections = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    if (!sections.length) sections.push({ heading: "", paragraphs: [] });
    sections.at(-1).paragraphs.push(para.join(" "));
    para = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s*([^#\s].*)$/.exec(line);
    if (heading) {
      flush();
      sections.push({ heading: heading[1], paragraphs: [] });
    } else if (line) para.push(line);
    else flush();
  }
  flush();
  return sections;
}

// The post's web address: "Can you repair café curtains?" -> can-you-repair-cafe-curtains
export function slugify(title) {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");
}

export function readTime(text) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.round(words / 200))} min read`;
}
