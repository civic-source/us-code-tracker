import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { statuteMarkdown } from './src/lib/anchored-entry.ts';

export default defineConfig({
  // Retain both Markdown and rendered HTML without serializing the entire Code into one V8 string.
  experimental: { collectionStorage: { type: 'chunked', chunkSize: 1024 * 1024 } },
  build: {
    concurrency: 4,
    inlineStylesheets: 'auto',
  },
  compressHTML: true,
  integrations: [svelte()],
  vite: { plugins: [tailwindcss()] },
  site: 'https://civic-source.github.io',
  base: '/us-code-tracker/',
  // Sanitize the rendered statute Markdown (#200). Statute content derives
  // from external OLRC XML; the default (GitHub) schema strips raw HTML
  // (e.g. <img onerror>, <script>) and disallows non-http(s) link protocols
  // (e.g. [x](javascript:...)), closing the stored-XSS surface at render time.
  markdown: {
    unified: statuteMarkdown,
  },
});
