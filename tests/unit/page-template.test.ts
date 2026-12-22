import { describe, it, expect, vi, afterEach } from 'vitest';
import { pageTemplate } from '../../apps/web/src/lib/page-template';
import { compactHtml } from '../../apps/web/page-includes';
import { pageTemplateModule } from '../../apps/web/vite.config';

function response(body: string, status = 200, type = 'text/plain; charset=utf-8'): Response {
  return new Response(body, { status, headers: { 'Content-Type': type } });
}

afterEach(() => vi.unstubAllGlobals());

describe('page-template : gabarits de pages en fichiers statiques', () => {
  it('télécharge le gabarit une seule fois', async () => {
    const fetchMock = vi.fn(async () => response('<div x-data="dashboard"></div>'));
    vi.stubGlobal('fetch', fetchMock);
    const load = pageTemplate('/static/assets/dashboard-abc.txt');
    await expect(load()).resolves.toBe('<div x-data="dashboard"></div>');
    await expect(load()).resolves.toBe('<div x-data="dashboard"></div>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/static/assets/dashboard-abc.txt');
  });

  it('refuse la page HTML de repli (fichier disparu après un déploiement)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response('<!doctype html>', 200, 'text/html')),
    );
    await expect(pageTemplate('/static/assets/x.txt')()).rejects.toThrow(/text\/html/);
  });

  it('échoue sur une erreur HTTP puis réessaie au prochain appel', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response('introuvable', 404))
      .mockResolvedValueOnce(response('<p>ok</p>'));
    vi.stubGlobal('fetch', fetchMock);
    const load = pageTemplate('/static/assets/http-404.txt');
    await expect(load()).rejects.toThrow(/404/);
    await expect(load()).resolves.toBe('<p>ok</p>');
  });

  it('échec réseau (« Failed to fetch ») : un second essai automatique, pas plus', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(response('<p>ok</p>'));
      vi.stubGlobal('fetch', fetchMock);
      const done = pageTemplate('/static/assets/reseau.txt')();
      await vi.advanceTimersByTimeAsync(300);
      await expect(done).resolves.toBe('<p>ok</p>');
      expect(fetchMock).toHaveBeenCalledTimes(2);

      const down = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
      vi.stubGlobal('fetch', down);
      const failed = pageTemplate('/static/assets/y.txt')();
      const check = expect(failed).rejects.toThrow('Failed to fetch');
      await vi.advanceTimersByTimeAsync(300);
      await check;
      expect(down).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('le module généré au build exporte le chargeur du fichier émis', () => {
    const code = pageTemplateModule('import.meta.ROLLUP_FILE_URL_ref1');
    expect(code).toMatch(/import \{ pageTemplate \} from ".*page-template\.ts";/);
    expect(code).toContain('export default pageTemplate(import.meta.ROLLUP_FILE_URL_ref1, 0);');
  });
});

describe('compactHtml', () => {
  it('commentaires retirés, retraits supprimés, sauts de ligne en espaces', () => {
    const src = '<div\n  class="a b"\n  x-show="on"\n>\n  <!-- note -->\n  <p>Repos</p>\n</div>\n';
    expect(compactHtml(src)).toBe('<div class="a b" x-show="on"> <p>Repos</p> </div> ');
  });

  it('expression Alpine sur plusieurs lignes, <pre> et <textarea> : sauts de ligne gardés', () => {
    const attr = "<p :class=\"on\n? 'k-on'\n: 'k-off'\">x</p>";
    expect(compactHtml(attr)).toBe(attr);
    const pre = '<pre class="whitespace-pre-wrap">a\nb</pre>\n<textarea>l1\nl2</textarea>';
    expect(compactHtml(pre)).toBe(
      '<pre class="whitespace-pre-wrap">a\nb</pre> <textarea>l1\nl2</textarea>',
    );
  });

  it('commentaire imbriqué : ne survit pas', () => {
    expect(compactHtml('<!<!---->-- x -->ok')).toBe('ok');
  });
});
