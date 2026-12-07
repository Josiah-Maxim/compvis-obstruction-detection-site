// Renders JSON-LD in the static HTML. Escapes "<" so data can never close the
// script element.

type JsonLdProps = {
  data: Record<string, unknown> | Array<Record<string, unknown> | null> | null;
};

export function JsonLd({ data }: JsonLdProps) {
  const items = (Array.isArray(data) ? data : [data]).filter(Boolean);
  if (items.length === 0) return null;
  return (
    <>
      {items.map((item, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item).replace(/</g, "\\u003c") }}
        />
      ))}
    </>
  );
}
