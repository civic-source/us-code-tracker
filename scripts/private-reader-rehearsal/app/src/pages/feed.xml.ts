import rss from '@astrojs/rss';
import { loadContext } from '../lib/context.mjs';
export function GET() {
 const frozen=loadContext();
 return rss({ title:'Private proposed PL119-154 fixture', description:'Nonpublishable five-route verification sample.',
 site:'https://candidate.invalid/private-reader/pl-119-154/',
 items:frozen.pages.filter(p=>p.kind!=='navigation').map(p=>({title:p.title,link:p.route+'/',description:p.owner,pubDate:new Date('2026-12-02T00:00:00Z')})) });
}
