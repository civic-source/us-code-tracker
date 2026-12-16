import {defineConfig} from 'astro/config';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({
  site:'https://candidate.invalid',base:'/private-reader/pl-119-154/',trailingSlash:'always',output:'static',
  build:{format:'directory'},integrations:[svelte()],vite:{plugins:[tailwindcss()]},
});
