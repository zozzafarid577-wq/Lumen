import { describe, it, expect } from 'vitest';
import { extras } from '../../cloudflare/meetings/src/extras.js';

const { linkCode, readCode } = extras({});
const ID = '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b';
const env = { TELEGRAM_BOT_TOKEN: '123:abc' };

describe('a parent’s Telegram link (worker)', () => {
  it('fits Telegram’s start code and reads back as the student', async () => {
    const code = await linkCode(env, ID);
    expect(code).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(await readCode(env, code)).toBe(ID);
  });
  it('refuses a code for another child or a changed signature', async () => {
    const code = await linkCode(env, ID);
    expect(await readCode(env, 'aaaaaaaa' + code.slice(8))).toBeNull();
    expect(await readCode(env, code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(await readCode(env, 'nonsense')).toBeNull();
  });
  it('stops working when the bot token changes', async () => {
    const code = await linkCode(env, ID);
    expect(await readCode({ TELEGRAM_BOT_TOKEN: '999:other' }, code)).toBeNull();
  });
});
