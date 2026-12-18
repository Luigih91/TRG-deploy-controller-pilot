import {defineConfig} from 'astro/config';
// Static only. No adapter, remote site URL, integration, or deployment target.
export default defineConfig({output:'static',build:{format:'directory'},trailingSlash:'always',compressHTML:true,devToolbar:{enabled:false}});
