import { describe, it, expect } from 'vitest';
import { checkPasswordPolicy, generateTemporaryPassword, hashPassword, verifyPassword } from './password.js';

describe('密码规则（FR-016、AC-103）', () => {
  it('不足 8 位、没有数字、没有字母都不合要求', () => {
    expect(checkPasswordPolicy('abc12')).toBe(false);
    expect(checkPasswordPolicy('abcdefgh')).toBe(false);
    expect(checkPasswordPolicy('12345678')).toBe(false);
    expect(checkPasswordPolicy('abcd1234')).toBe(true);
  });
  it('临时密码 10 位、合规、不含易混字符、各不相同', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(10);
      expect(checkPasswordPolicy(p)).toBe(true);
      expect(p).not.toMatch(/[0O1lI]/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });
  it('哈希可校验，错误密码不通过', async () => {
    const h = await hashPassword('abcd1234');
    expect(h.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('abcd1234', h)).toBe(true);
    expect(await verifyPassword('abcd1235', h)).toBe(false);
  });
});
