/** Un SVG passé par `x-svg` sans navigateur : ce qui en reste, réécrit comme il l'était. */
import {
  rebuildSafeSvg,
  type SourceNode,
  type TargetDocument,
} from '../../apps/web/src/lib/svg-directive';

type Tag = SourceNode & { childNodes: SourceNode[] };
function parse(svg: string): Tag {
  const root: Tag = { nodeType: 1, localName: '#', textContent: null, childNodes: [] };
  const open = [root];
  for (const [, close, localName, attributes, alone] of svg.matchAll(
    /<(\/?)(\w+)((?: [\w-]+="[^"]*")*)(\/?)>/g,
  )) {
    if (close) {
      open.pop();
      continue;
    }
    const tag: Tag = {
      nodeType: 1,
      localName: localName!,
      textContent: null,
      attributes: [...attributes!.matchAll(/ ([\w-]+)="([^"]*)"/g)].map(([, name, value]) => ({
        name: name!,
        value: value!,
      })),
      childNodes: [],
    };
    open.at(-1)!.childNodes.push(tag);
    if (!alone) open.push(tag);
  }
  return root.childNodes[0] as Tag;
}

/** Écrit l'élément reconstruit ; un élément vide s'y ferme comme un chemin, « <path …/> ». */
const doc = {
  createElementNS: (_ns: string, name: string) => ({
    out: `<${name}`,
    children: '',
    setAttribute(n: string, v: string) {
      this.out += ` ${n}="${v}"`;
    },
    appendChild(child: { toString(): string }) {
      this.children += child.toString();
    },
    toString() {
      return name === 'path' ? `${this.out}/>` : `${this.out}>${this.children}</${name}>`;
    },
  }),
  createTextNode: (text: string) => text,
} as unknown as TargetDocument;

export const rebuilt = (svg: string): string => String(rebuildSafeSvg(parse(svg), doc));
