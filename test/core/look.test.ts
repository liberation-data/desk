import { afterEach, describe, expect, it, vi } from 'vitest'
import { deviceLook, lookFor, resolveLook } from '../../src/core/index.js'

describe('lookFor', () => {
  it.each([
    ['MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)', 'mac'],
    ['macOS', '', 'mac'],
    ['iPad', 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'mac'],
    ['Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Windows', '', 'windows'],
    ['Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64)', 'gnome'],
    ['Linux', '', 'gnome'],
    ['Chrome OS', '', 'gnome'],
    ['FreeBSD amd64', 'Mozilla/5.0 (X11; FreeBSD amd64)', 'gnome'],
  ] as const)('reads %s as %s → %s', (platform, userAgent, look) => {
    expect(lookFor(platform, userAgent)).toBe(look)
  })

  it('does not take a platform named darwin, as Node names a Mac, for Windows', () => {
    expect(lookFor('darwin', '')).toBe('mac')
    expect(lookFor('win32', '')).toBe('windows')
  })

  it('does not take an Android phone for a Linux desktop', () => {
    // Android reports a Linux platform string; its user agent says what it actually is.
    expect(lookFor('Linux armv8l', 'Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('mac')
  })

  it('reads the platform before the user agent, which carries an installed app’s own name', () => {
    // An Electron app puts its name in the user agent: one called Macaw on Linux is still a Linux desktop.
    expect(lookFor('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Macaw/1.0 Chrome/120.0 Electron/28.0')).toBe('gnome')
    expect(lookFor('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Macaw/1.0 Chrome/120.0 Electron/28.0')).toBe('windows')
    expect(lookFor('MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 Winch/1.0 Chrome/120.0')).toBe('mac')
    expect(lookFor('Linux x86_64', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Windup/1.0 Chrome/120.0')).toBe('gnome')
    // A platform it does not know still leaves the user agent to say.
    expect(lookFor('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
  })

  it('keeps today’s look for a device it does not recognise', () => {
    expect(lookFor('', '')).toBe('mac')
  })
})

describe('deviceLook and resolveLook', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('read the device, preferring its client hint to the platform string', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: '', userAgentData: { platform: 'Windows' } })
    expect(deviceLook()).toBe('windows')
    vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: '' })
    expect(deviceLook()).toBe('gnome')
    expect(resolveLook('auto')).toBe('gnome')
  })

  it('keep a look chosen outright, and give mac with no navigator to ask', () => {
    vi.stubGlobal('navigator', undefined)
    expect(deviceLook()).toBe('mac')
    expect(resolveLook('windows')).toBe('windows')
  })
})
