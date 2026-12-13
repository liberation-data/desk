# Agents working on Desk, or on anything built on it

## The HIG is the house style

[HIG.md](HIG.md) is how everything built on Desk looks, reads and behaves: Desk itself, its apps, and
the apps it hosts. Check every UI change against it before you open a pull request.

## Run the hig-review skill before any UI pull request

[`.claude/skills/hig-review`](.claude/skills/hig-review/SKILL.md) walks a change against the HIG
section by section, fixes what breaks it, and reports what it fixed, left and saw. Put its result in the
pull request's description.

- **In this repo** it's available already: Claude Code loads skills from `.claude/skills/`.
- **In a repo built on Desk**, install it once for your user:

  ```
  mkdir -p ~/.claude/skills/hig-review
  gh api repos/liberation-data/desk/contents/.claude/skills/hig-review/SKILL.md \
    -H 'Accept: application/vnd.github.raw' > ~/.claude/skills/hig-review/SKILL.md
  ```

  Run the same command again to update it. The skill reads the current HIG.md from this repo each time,
  so the HIG itself never goes stale.

Other agents can follow SKILL.md as a plain checklist.
