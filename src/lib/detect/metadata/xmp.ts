const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X'))
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number(entity.slice(1)));
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

const IGNORED_PREFIXES = ['rdf:', 'x:', 'xmlns'];

const ATTRIBUTE = /\s([A-Za-z0-9]+:[A-Za-z0-9_]+)="([^"]*)"/g;
const SIMPLE_ELEMENT = /<([A-Za-z0-9]+:[A-Za-z0-9_]+)(?:\s[^>]*)?>([^<]+)<\/\1>/g;
const LIST_ELEMENT = /<([A-Za-z0-9]+:[A-Za-z0-9_]+)>\s*<rdf:(?:Alt|Seq|Bag)>([\s\S]*?)<\/rdf:(?:Alt|Seq|Bag)>/g;
const LIST_ITEM = /<rdf:li[^>]*>([^<]*)<\/rdf:li>/g;
const RESOURCE = /<([A-Za-z0-9]+:[A-Za-z0-9_]+)\s+rdf:resource="([^"]+)"/g;

/**
 * Small, forgiving XMP property extractor. It covers the shapes writers use in
 * practice (attributes, simple elements, rdf:Alt/Seq/Bag lists and
 * rdf:resource references) without needing a DOM, so it runs in workers and Bun.
 * Repeated properties are joined with "; ".
 */
export function extractXmpProps(xmp: string): Record<string, string> {
  const props: Record<string, string> = {};
  const add = (key: string, raw: string) => {
    if (IGNORED_PREFIXES.some((p) => key.startsWith(p))) return;
    const value = decodeXmlEntities(raw).replace(/\s+/g, ' ').trim();
    if (!value) return;
    const existing = props[key];
    props[key] = existing && existing !== value ? `${existing}; ${value}` : value;
  };

  for (const [, key, value] of xmp.matchAll(ATTRIBUTE)) add(key!, value!);
  for (const [, key, value] of xmp.matchAll(SIMPLE_ELEMENT)) add(key!, value!);
  for (const [, key, body] of xmp.matchAll(LIST_ELEMENT)) {
    const items = [...body!.matchAll(LIST_ITEM)].map((m) => m[1]!).filter(Boolean);
    if (items.length) add(key!, items.join(', '));
  }
  for (const [, key, value] of xmp.matchAll(RESOURCE)) add(key!, value!);
  return props;
}
