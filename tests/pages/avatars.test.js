import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { avatarKey, AVATARS, THEME_COLOR } from '../../api/_lib/space-look.js';

// The pages (js/ui.js) and the emails (api/_lib/space-look.js) each pick a
// teacher's picture and colour. They have to pick the same one.
const ui = fs.readFileSync('js/ui.js', 'utf8');
const cut = (from, to) => ui.slice(ui.indexOf(from), ui.indexOf(to, ui.indexOf(from)));
const page = vm.runInNewContext(`${cut('const AVATAR_ART', 'function avatarSvg')}
${cut('const BRAND_THEMES', '];')}];
({ avatarKey, keys: Object.keys(AVATAR_ART), themes: BRAND_THEMES.map(t => [t.key, t.color]) })`);

describe('a teacher\'s picture', () => {
  it('is the same on the pages and in the emails', () => {
    expect([...page.keys].sort()).toEqual([...AVATARS].sort());
    expect(Object.fromEntries(page.themes.map(t => [...t]))).toEqual(THEME_COLOR);
    for (const x of [{ name: 'Selim Physics' }, { name: 'Dr. Hala', subject: 'Mathematics' }, { name: 'أ. منى', subject: 'كيمياء' },
      { name: 'Miss Noura' }, { name: 'Mr. Omar Hany' }, { name: '' }, { avatar: 'kite', name: 'Biology' }, { avatar: 'toString', name: 'Biology' }]) {
      expect(page.avatarKey(x), JSON.stringify(x)).toBe(avatarKey(x));
    }
  });

  it('has a file for every email', () => {
    for (const k of AVATARS) expect(fs.existsSync(`assets/email/avatars/${k}.png`), k).toBe(true);
  });

  it('leaves Lumen off the pages a student sees', () => {
    for (const f of fs.readdirSync('portal').filter(f => f.endsWith('.html'))) {
      const html = fs.readFileSync(`portal/${f}`, 'utf8');
      expect(html.match(/<title>.*<\/title>/)?.[0] || '', f).not.toMatch(/lumen/i);
      expect(html, f).not.toMatch(/lumen-logo/);
    }
  });
});
