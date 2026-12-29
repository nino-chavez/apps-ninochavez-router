/**
 * apps.ninochavez.co router.
 *
 * Each app keeps its own Pages project as the single source of its page. This
 * Worker maps a path prefix onto that project and rewrites root-absolute links
 * in the HTML so the app's own assets resolve under the prefix.
 *
 * The alternative was copying each app's build into one project, which works
 * until an app redeploys and its copy silently goes stale — on a download page
 * that means a wrong version number and a wrong checksum.
 *
 * Adding an app is one line in ROUTES.
 */

const ROUTES = {
  '/lightpost': 'https://lightpost-studio.pages.dev',
  '/cutting-board': 'https://private-beta-kit.film-room-portal.pages.dev',
  '/yawn': 'https://yawn-site.pages.dev',
};

const INDEX = 'https://apps-ninochavez-git.pages.dev';

/** Prefixes a root-absolute URL, leaving protocol-relative, external, anchor, and data URLs alone. */
function prefixAttr(value, prefix) {
  if (!value) return value;
  if (!value.startsWith('/') || value.startsWith('//')) return value;
  if (value.startsWith(prefix + '/') || value === prefix) return value;
  return prefix + value;
}

class AttrRewriter {
  constructor(attr, prefix) {
    this.attr = attr;
    this.prefix = prefix;
  }
  element(el) {
    const v = el.getAttribute(this.attr);
    const next = prefixAttr(v, this.prefix);
    if (next !== v) el.setAttribute(this.attr, next);
  }
}

/** srcset carries several comma-separated candidates, each "url descriptor". */
class SrcSetRewriter {
  constructor(prefix) { this.prefix = prefix; }
  element(el) {
    const v = el.getAttribute('srcset');
    if (!v) return;
    const next = v.split(',').map(part => {
      const seg = part.trim().split(/\s+/);
      seg[0] = prefixAttr(seg[0], this.prefix);
      return seg.join(' ');
    }).join(', ');
    if (next !== v) el.setAttribute('srcset', next);
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    for (const [prefix, origin] of Object.entries(ROUTES)) {
      const onRoute = url.pathname === prefix || url.pathname.startsWith(prefix + '/');
      if (!onRoute) continue;

      // Keep the trailing slash so relative links inside the app page behave.
      if (url.pathname === prefix) {
        return Response.redirect(url.origin + prefix + '/', 301);
      }

      const rest = url.pathname.slice(prefix.length) || '/';
      const upstream = new URL(rest + url.search, origin);
      const archive = prefix === '/cutting-board' && rest === '/';
      const headers = new Headers(request.headers);
      // The archive changes independently of the original page's validators.
      if (archive) {
        headers.delete('If-None-Match');
        headers.delete('If-Modified-Since');
      }
      const res = await fetch(upstream, {
        method: request.method,
        headers,
        redirect: 'manual',
      });

      const type = res.headers.get('content-type') || '';
      if (!type.includes('text/html')) return res;

      const out = new Response(res.body, res);
      const html = new HTMLRewriter();
      // Preserve the original artifact facts, source, checksums and download links.
      if (archive && res.ok) {
        out.headers.delete('ETag');
        out.headers.delete('Last-Modified');
        out.headers.set('Cache-Control', 'no-store');
        html.on('title', { element(el) { el.setInnerContent('Older downloads | Cutting Board and Film Room'); } })
          .on('header.site-header, main > section:not(#install), meta[property^="og:"], meta[name="description"], meta[name^="twitter:"]', {
            element(el) { el.remove(); },
          })
          .on('head', { element(el) { el.append('<meta name="robots" content="noindex">', { html: true }); } })
          .on('#install-heading', { element(el) { el.setInnerContent('Older downloads'); el.tagName = 'h1'; } })
          .on('#install .artifact-panel a.button-primary', { element(el) {
            el.setAttribute('class', 'button button-secondary');
          } })
          .on('#install header > p', { element(el) {
            el.setInnerContent('Cutting Board and Film Room are archived alpha builds under AGPL-3.0. <br><a class="button button-primary" href="https://apps.ninochavez.co/lightpost/">Get Lightpost Studio for Mac</a>', { html: true });
          } });
      }
      return html
        .on('a', new AttrRewriter('href', prefix))
        .on('link', new AttrRewriter('href', prefix))
        .on('area', new AttrRewriter('href', prefix))
        .on('form', new AttrRewriter('action', prefix))
        .on('img', new AttrRewriter('src', prefix))
        .on('script', new AttrRewriter('src', prefix))
        .on('source', new AttrRewriter('src', prefix))
        .on('video', new AttrRewriter('poster', prefix))
        .on('img', new SrcSetRewriter(prefix))
        .on('source', new SrcSetRewriter(prefix))
        .transform(out);
    }

    // Everything else is the apps index.
    return fetch(new URL(url.pathname + url.search, INDEX), request);
  },
};
