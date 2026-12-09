import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The version comparison the release workflows do, on versions written as the tags have them: semantic versions,
 * `0.36.0` or `0.36.0-rc.1`, ordered by semver precedence, so that a prerelease comes before its release. (`sort -V`
 * puts `0.36.0-rc.1` after `0.36.0`, and orders `rc.alpha` and `rc.1` the wrong way round.)
 *
 *     git tag -l | node scripts/release-version.mjs newest     # prints the newest vX.Y.Z tag, or nothing
 *     node scripts/release-version.mjs greater 0.36.0 0.35.2   # exits 0 when the first is the greater, 1 when not
 *     node scripts/release-version.mjs bump 0.36.1 minor       # prints 0.37.0 (from 0.37.0-rc.1, 0.37.0)
 *
 * It needs Node alone, so it runs before `npm ci`.
 */
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z.-]+))?$/;
const TAG = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/;

export function parse(text) {
    const match = SEMVER.exec(text);
    const prerelease = match?.[4] === undefined ? [] : match[4].split('.');
    if (!match || prerelease.includes('')) {
        throw new Error(`${text} isn't a version X.Y.Z or X.Y.Z-suffix`);
    }
    return { release: [1, 2, 3].map((n) => BigInt(match[n])), prerelease };
}

// Below zero when a comes first, above when b does. A release sorts after all of its prereleases. Within a
// prerelease, a numeric identifier sorts before an alphanumeric one, numbers by value and words by ASCII, and a
// shorter list before a longer one it begins.
export function compare(a, b) {
    for (let n = 0; n < 3; n++) {
        if (a.release[n] !== b.release[n]) return a.release[n] < b.release[n] ? -1 : 1;
    }
    if (!a.prerelease.length || !b.prerelease.length) return b.prerelease.length - a.prerelease.length;
    for (let n = 0; n < Math.min(a.prerelease.length, b.prerelease.length); n++) {
        const [x, y] = [a.prerelease[n], b.prerelease[n]];
        const [xNumber, yNumber] = [/^[0-9]+$/.test(x), /^[0-9]+$/.test(y)];
        if (xNumber && yNumber) {
            if (BigInt(x) !== BigInt(y)) return BigInt(x) < BigInt(y) ? -1 : 1;
        } else if (xNumber !== yNumber) {
            return xNumber ? -1 : 1;
        } else if (x !== y) {
            return x < y ? -1 : 1;
        }
    }
    return a.prerelease.length - b.prerelease.length;
}

function newest(tags) {
    let best;
    for (const tag of tags) {
        if (!TAG.test(tag)) continue;
        let version;
        try {
            version = parse(tag.slice(1));
        } catch {
            continue; // v01.2.3 or v1.2.3-rc..1: a tag, but not a semantic version, so no release's.
        }
        if (!best || compare(version, best.version) > 0) best = { tag, version };
    }
    return best?.tag;
}

function main(args) {
    try {
        if (args.length === 1 && args[0] === 'newest') {
            const found = newest(readFileSync(0, 'utf8').split(/\s+/));
            if (found) console.log(found);
            return 0;
        }
        if (args.length === 3 && args[0] === 'greater') {
            return compare(parse(args[1]), parse(args[2])) > 0 ? 0 : 1;
        }
        if (args.length === 3 && args[0] === 'bump' && ['major', 'minor', 'patch'].includes(args[2])) {
            // From a prerelease, as npm's semver does: the release it leads to, when that is at least the bump.
            // 0.37.0-rc.1 by minor is 0.37.0, by patch 0.37.0, by major 1.0.0.
            const { release: [major, minor, patch], prerelease } = parse(args[1]);
            const pre = prerelease.length > 0;
            const next = {
                major: pre && minor === 0n && patch === 0n ? [major, 0n, 0n] : [major + 1n, 0n, 0n],
                minor: pre && patch === 0n ? [major, minor, 0n] : [major, minor + 1n, 0n],
                patch: pre ? [major, minor, patch] : [major, minor, patch + 1n],
            }[args[2]];
            console.log(next.join('.'));
            return 0;
        }
        console.error('Usage: node scripts/release-version.mjs newest | greater <version> <version> | bump <version> major|minor|patch');
        return 2;
    } catch (error) {
        console.error(error.message);
        return 2;
    }
}

// Run, not imported (scripts/bump-downstream.mjs compares versions with it). The real path, so a run through a symlink
// still runs: a run that did nothing would exit 0, which `greater` means as yes.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
