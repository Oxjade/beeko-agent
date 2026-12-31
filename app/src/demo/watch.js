// The made-up server: the first screen.
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

function known(demo) {
  const { world } = demo, at = demo.at();
  return world.watch ??= { sites: [
    { id: 'shop', name: 'shop.example.org', address: 'https://shop.example.org/', up: true, since: at - 12 * DAY, ms: 240, ends: at + 61 * DAY },
    { id: 'blog', name: 'blog.example.org', address: 'https://blog.example.org/', up: false, since: at - 14 * MIN, why: 'It answers with error 502' },
  ] };
}
function tell(demo) {
  const { atlas } = demo.world, { sites } = known(demo), at = demo.at(), free = atlas.size - atlas.images - atlas.backups - atlas.log - atlas.other;
  const problems = [
    ...sites.filter(({ up }) => up === false).map(({ id, name, why }) => ({ id: `site:${id}`, bad: true, site: id, title: `${name} is down`, note: `${why}.` })),
    !atlas.backup && { id: 'service:backup.service', bad: true, title: 'backup stopped working', note: 'backup.service has failed since 02:10. It ended with an error.', fix: 'Restart it' },
    atlas.immich === 'restarting' && { id: 'container:immich-ml', bad: true, title: 'immich-ml keeps crashing', note: 'Its container keeps restarting, 14 times so far.', fix: 'Restart it' },
    atlas.updates && { id: 'updates', bad: false, title: `${atlas.updates} updates wait, ${atlas.security} for security`, how: 'sudo apt update && sudo apt upgrade' },
  ].filter(Boolean);
  demo.tell({ type: 'now', at, facts: [`${free} GB free`, atlas.backup && 'all services run', '6 containers'].filter(Boolean), problems, sites });
}

export const hears = {
  getNow: tell,
  addSite(demo, { address }) {
    const url = URL.parse(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}`);
    demo.soon(900, () => {
      if (!url?.hostname.includes('.')) return demo.tell({ type: 'settingsError', about: 'site', error: 'That is not a web address. It looks like example.com' });
      const now = known(demo);
      now.sites = [...now.sites, { id: `site${now.sites.length}`, name: url.host.replace(/^www\./, ''), address: url.href, up: true, since: demo.at(), ms: 310, ends: demo.at() + 70 * DAY }];
      tell(demo);
    });
  },
  removeSite(demo, { id }) { const now = known(demo); now.sites = now.sites.filter((one) => one.id !== id); tell(demo); },
  fixNow(demo, { id }) {
    const [, kind, name] = /^(\w+):(.+)$/.exec(id) ?? [], short = name.replace(/\.service$/, ''), { atlas } = demo.world;
    demo.ask({ about: 'command', serious: true, title: `Restart ${short}?`, warning: 'It is away for a moment. Nothing is deleted.', exact: kind === 'service' ? `systemctl restart ${name}` : `docker restart ${name}` }, (outcome) => {
      if (outcome !== 'once' && outcome !== 'always') return demo.tell({ type: 'fixed', id, ok: false, text: 'Nothing was changed.' });
      demo.soon(1800, () => { if (kind === 'service') atlas.backup = true; else atlas.immich = 'running'; demo.tell({ type: 'fixed', id, ok: true, text: `${short} is fine again.` }); tell(demo); });
    });
  },
  whatIsBig(demo, { id }) { demo.soon(1200, () => demo.tell({ type: 'big', id, list: [{ path: '/srv/backup', size: 52e9 }, { path: '/var/lib/docker', size: 24e9 }, { path: '/var/log', size: 4e9 }] })); },
};
