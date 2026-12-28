// Whose page or email this is: a teacher's name, subject, colour and
// picture. Students and parents know their teacher, not Lumen, so what
// they are sent carries this instead of Lumen's logo.
//
// The colours and the avatar rule are the ones the pages use (js/ui.js:
// BRAND_THEMES, avatarKey). tests/pages/avatars.test.js holds the two
// copies to each other.

export const THEME_COLOR = {
  lumen: '#7C5CD6', plum: '#A2509F', ocean: '#1F6FB2', emerald: '#138A63', sunset: '#D9622B', navy: '#2D3A8C',
  rose: '#C93F72', teal: '#0E8388', graphite: '#3D4451', mind: '#5F6B88',
};

export const AVATAR_WORDS = [
  ['atom', /physic|فيزي/i], ['flask', /chem|كيمي/i], ['leaf', /biolog|أحياء|احياء/i],
  ['bulb', /psych|نفس/i], ['shapes', /math|calculus|algebra|geometr|statist|رياض/i],
  ['code', /comput|program|coding|برمج|حاسب/i], ['globe', /geograph|social|جغراف/i], ['column', /histor|تاريخ/i],
  ['book', /english|literat|reading|french|german|spanish|انجليز|إنجليز/i], ['pen', /arabic|writing|عربي/i],
];
export const AVATAR_ANY = ['star', 'planet', 'sun', 'mountain', 'kite', 'compass'];
export const AVATARS = [...AVATAR_WORDS.map(w => w[0]), ...AVATAR_ANY, 'dna'];

export function avatarKey({ avatar, subject, name } = {}) {
  if (AVATARS.includes(avatar)) return avatar;
  // The name first: a space called "ACT/EST Biology" is Biology, whatever
  // else its subject line lists.
  const word = (text) => AVATAR_WORDS.find(([, re]) => re.test(String(text || '')));
  const hit = word(name) || word(subject);
  if (hit) return hit[0];
  let h = 7;
  for (const c of String(name || '')) h = (h * 31 + c.codePointAt(0)) % 100003;
  return AVATAR_ANY[h % AVATAR_ANY.length];
}

export const LOOK_COLS = 'display_name, subject, group_id, branding, logo_url';

// `space` is a teachers row; `main` the teacher's main space when this is
// one subject of several. A subject with no look of its own wears the
// main one's.
export function spaceLook(space, main = null) {
  if (!space) return null;
  const from = main && !Object.keys(space.branding || {}).length && !space.logo_url ? main : space;
  const b = from.branding || {};
  const color = b.theme === 'custom' && /^#[0-9a-f]{6}$/i.test(b.primary || '') ? b.primary : THEME_COLOR[b.theme] || THEME_COLOR.lumen;
  const name = main?.display_name || space.display_name || 'Your class';
  return {
    name, color,
    subject: main ? space.display_name : null,
    logo: b.logo_url || from.logo_url || null,
    avatar: avatarKey({ avatar: b.avatar, subject: space.subject, name: space.display_name }),
  };
}

// The same, for a row whose main space still has to be read.
export async function lookOf(admin, space) {
  if (!space) return null;
  let main = null;
  if (space.group_id) {
    const { data } = await admin.from('teachers').select(LOOK_COLS).eq('id', space.group_id).maybeSingle();
    main = data || null;
  }
  return spaceLook(space, main);
}
