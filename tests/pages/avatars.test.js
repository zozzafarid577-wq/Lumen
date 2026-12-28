import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { avatarKey, AVATARS, THEME_COLOR } from '../../api/_lib/space-look.js';
import { avatarPng } from '../../api/_lib/avatar-png.js';

// The pages (js/ui.js) and the emails (api/_lib/space-look.js) each pick a
// teacher's picture and colour. They have to pick the same one.
const ui = fs.readFileSync('js/ui.js', 'utf8');
const cut = (from, to) => ui.slice(ui.indexOf(from), ui.indexOf(to, ui.indexOf(from)));
const page = vm.runInNewContext(`${cut('const AVATARS = ', '// A doodle in pencil')}
${cut('const BRAND_THEMES', '];')}];
({ avatarKey, keys: AVATARS, themes: BRAND_THEMES.map(t => [t.key, t.color]) })`);

describe('a teacher\'s picture', () => {
  it('is the same on the pages and in the emails', () => {
    expect([...page.keys].sort()).toEqual([...AVATARS].sort());
    expect(Object.fromEntries(page.themes.map(t => [...t]))).toEqual(THEME_COLOR);
    for (const x of [{ name: 'Selim Physics' }, { name: 'Dr. Hala', subject: 'Mathematics' }, { name: 'أ. منى', subject: 'كيمياء' },
      { name: 'Miss Noura' }, { name: 'ACT/EST Biology', subject: 'Physics, Biology' }, { name: 'Mr. Omar Hany' }, { name: '' }, { avatar: 'kite', name: 'Biology' }, { avatar: 'toString', name: 'Biology' }]) {
      expect(page.avatarKey(x), JSON.stringify(x)).toBe(avatarKey(x));
    }
  });

  it('goes by the name before the subject line', () => {
    expect(avatarKey({ name: 'ACT/EST Biology', subject: 'Biology, Chemistry, Physics' })).toBe('leaf');
  });

  it('is drawn for every name, on the pages and as a PNG in any colour', () => {
    for (const k of AVATARS) {
      for (const part of ['patch', 'line']) expect(fs.existsSync(`assets/avatars/${k}-${part}.webp`), k).toBe(true);
      const png = avatarPng(`${k}-138a63.png`);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(png.equals(avatarPng(`${k}-C93F72.png`))).toBe(false);
    }
    for (const bad of ['leaf', 'leaf-12.png', 'constructor-138a63.png', '../leaf-138a63.png', 'dragon-138a63.png', null]) expect(avatarPng(bad)).toBe(null);
  });

  it('leaves Lumen off the pages a student sees', () => {
    for (const f of fs.readdirSync('portal').filter(f => f.endsWith('.html'))) {
      const html = fs.readFileSync(`portal/${f}`, 'utf8');
      expect(html.match(/<title>.*<\/title>/)?.[0] || '', f).not.toMatch(/lumen/i);
      expect(html, f).not.toMatch(/lumen-logo/);
    }
  });
});
