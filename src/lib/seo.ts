const OG_LOCALE_MAP: Record<string, string> = {
  ar: 'ar_AR',
  en: 'en_US',
  zh: 'zh_CN',
  hi: 'hi_IN',
  es: 'es_ES',
  fr: 'fr_FR',
  bn: 'bn_BD',
  pt: 'pt_BR',
  ru: 'ru_RU',
  ur: 'ur_PK',
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string) {
  if (typeof document === 'undefined') return;
  let link = document.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function applyPageSeo(options: {
  title: string;
  description: string;
  lang: string;
  path?: string;
  robots?: string;
  toolSchema?: {
    name: string;
    description: string;
    category: string;
    steps: string[];
  };
  faqs?: { q: string; a: string }[];
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const { title, description, lang, path, robots, toolSchema, faqs } = options;
  const origin = window.location.origin;
  const currentPath = path ?? window.location.pathname;
  const fullUrl = `${origin}${currentPath}`;
  const ogImageUrl = `${origin}/pwa-512x512.png`;

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('name', 'robots', robots || 'index, follow, max-image-preview:large, max-snippet:-1');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', fullUrl);
  upsertMeta('property', 'og:image', ogImageUrl);
  upsertMeta('property', 'og:locale', OG_LOCALE_MAP[lang] || 'ar_AR');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', ogImageUrl);
  upsertCanonical(fullUrl);

  const schemaId = 'nova-dynamic-jsonld';
  const existing = document.getElementById(schemaId);
  const graph: Record<string, unknown>[] = [];

  if (toolSchema) {
    graph.push({
      '@type': 'SoftwareApplication',
      name: `${toolSchema.name} — Nova PDF`,
      applicationCategory: 'UtilitiesApplication',
      applicationSubCategory: toolSchema.category,
      operatingSystem: 'Any (Web Browser)',
      inLanguage: lang,
      url: fullUrl,
      image: ogImageUrl,
      description: toolSchema.description,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      featureList: toolSchema.steps,
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Nova PDF',
          item: `${origin}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: toolSchema.category,
          item: `${origin}/?cat=${encodeURIComponent(toolSchema.category)}`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: toolSchema.name,
          item: fullUrl,
        },
      ],
    });

    if (toolSchema.steps.length > 0) {
      graph.push({
        '@type': 'HowTo',
        name: toolSchema.name,
        description: toolSchema.description,
        inLanguage: lang,
        step: toolSchema.steps.map((stepText, idx) => ({
          '@type': 'HowToStep',
          position: idx + 1,
          text: stepText,
        })),
      });
    }

    if (faqs && faqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: faqs.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      });
    }
  } else if (currentPath === '/') {
    graph.push({
      '@type': 'WebSite',
      name: 'Nova PDF',
      url: `${origin}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${origin}/?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    });
  }

  if (graph.length > 0) {
    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': graph,
    };
    const script = existing || document.createElement('script');
    script.id = schemaId;
    script.setAttribute('type', 'application/ld+json');
    script.textContent = JSON.stringify(jsonLd)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026');
    if (!existing) document.head.appendChild(script);
  } else if (existing) {
    existing.remove();
  }
}
