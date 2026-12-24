import { splitLinks } from '../logic/links';

/** Text whose web links can be tapped. */
export function Linked({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) => (p.url ? <a key={i} href={p.url} target="_blank" rel="noopener">{p.text}</a> : p.text))}
    </>
  );
}
